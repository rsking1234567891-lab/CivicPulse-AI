import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import {
  ConfigurationError,
  ExternalServiceError,
  ValidationError,
} from "@/lib/errors";
import { createModuleLogger } from "@/lib/logger";
import { buildComplaintTriagePrompts } from "./prompts";
import {
  aiTriageInputSchema,
  buildGeminiResponseJsonSchema,
  createGeminiTriageResponseSchema,
} from "./schemas";
import { loadActiveCivicTaxonomy, validateTaxonomyGrounding } from "./taxonomy";
import type {
  AiTriageInput,
  AiTriageProvider,
  AiTriageResult,
  CivicTaxonomy,
} from "./types";

const geminiLogger = createModuleLogger("services.ai.gemini");

const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

const geminiApiEnvelopeSchema = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.string().optional(),
        content: z
          .object({
            parts: z
              .array(
                z.object({
                  text: z.string().optional(),
                })
              )
              .optional(),
          })
          .optional(),
      })
    )
    .optional(),
});

export interface GeminiAiProviderOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  taxonomyLoader?: () => Promise<CivicTaxonomy>;
}

/**
 * Native-fetch Gemini provider implementing structured, taxonomy-grounded civic complaint triage.
 * Server-only: refuses execution in browser runtimes and keeps GEMINI_API_KEY out of URLs and logs.
 */
export class GeminiAiProvider implements AiTriageProvider {
  public readonly providerName = "gemini";
  private readonly explicitApiKey?: string;
  private readonly explicitModel?: string;
  private readonly explicitTimeoutMs?: number;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly taxonomyLoader: () => Promise<CivicTaxonomy>;

  constructor(options: GeminiAiProviderOptions = {}) {
    this.explicitApiKey = options.apiKey;
    this.explicitModel = options.model;
    this.explicitTimeoutMs = options.timeoutMs;
    this.baseUrl = (options.baseUrl ?? DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.taxonomyLoader = options.taxonomyLoader ?? (() => loadActiveCivicTaxonomy());
  }

  async triageComplaint(input: AiTriageInput): Promise<AiTriageResult> {
    if (typeof window !== "undefined" && typeof process?.versions?.node !== "string") {
      throw new ConfigurationError(
        "GeminiAiProvider can only execute in a server-side runtime."
      );
    }

    const validatedInput = aiTriageInputSchema.safeParse(input);
    if (!validatedInput.success) {
      throw new ValidationError(
        "Invalid complaint input for AI triage.",
        validatedInput.error.issues.map((issue) => ({
          field: issue.path.join(".") || undefined,
          message: issue.message,
        }))
      );
    }

    const env = getServerEnv();
    const apiKey = (this.explicitApiKey ?? env.GEMINI_API_KEY)?.trim();
    const model = (this.explicitModel ?? env.AI_MODEL).trim();
    const timeoutMs = this.explicitTimeoutMs ?? env.AI_REQUEST_TIMEOUT_MS;

    if (!apiKey) {
      geminiLogger.warn("Gemini triage skipped because GEMINI_API_KEY is missing", {
        model,
      });
      throw new ConfigurationError(
        "GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in your server environment."
      );
    }

    if (!model) {
      throw new ConfigurationError("AI_MODEL must be configured for Gemini triage.");
    }

    const taxonomy = input.taxonomy ?? (await this.taxonomyLoader());
    validateTaxonomyGrounding(taxonomy);

    const prompts = buildComplaintTriagePrompts(input, taxonomy);
    const endpoint = `${this.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;

    const requestBody = {
      systemInstruction: {
        parts: [{ text: prompts.systemInstruction }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: prompts.userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: buildGeminiResponseJsonSchema(taxonomy),
      },
    };

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => {
      controller.abort(new Error(`Gemini API request timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
    } catch (error) {
      const timedOut =
        controller.signal.aborted ||
        (error instanceof Error &&
          (error.name === "AbortError" || error.name === "TimeoutError"));

      geminiLogger.warn(
        timedOut
          ? "Gemini API request timed out"
          : "Gemini API network request failed",
        {
          model,
          timeoutMs,
          timedOut,
        }
      );

      throw new ExternalServiceError("gemini", error);
    } finally {
      clearTimeout(timeoutHandle);
    }

    if (!response.ok) {
      const errorText = await safeReadResponseText(response);
      geminiLogger.warn("Gemini API returned non-OK status", {
        status: response.status,
        model,
        responsePreview: errorText.slice(0, 300),
      });
      throw new ExternalServiceError("gemini");
    }

    let envelopeJson: unknown;
    try {
      envelopeJson = await response.json();
    } catch (error) {
      geminiLogger.warn("Gemini API returned malformed HTTP JSON body", { model });
      throw new ExternalServiceError("gemini", error);
    }

    const parsedEnvelope = geminiApiEnvelopeSchema.safeParse(envelopeJson);
    if (!parsedEnvelope.success || !parsedEnvelope.data.candidates?.length) {
      geminiLogger.warn("Gemini API response missing valid candidates", { model });
      throw new ExternalServiceError("gemini");
    }

    const primaryCandidate = parsedEnvelope.data.candidates[0];
    if (
      primaryCandidate.finishReason &&
      primaryCandidate.finishReason !== "STOP" &&
      primaryCandidate.finishReason !== "MAX_TOKENS"
    ) {
      geminiLogger.warn("Gemini API generation stopped with non-success finishReason", {
        model,
        finishReason: primaryCandidate.finishReason,
      });
      throw new ExternalServiceError("gemini");
    }

    const rawJsonText = (primaryCandidate.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join("")
      .trim();

    if (!rawJsonText) {
      geminiLogger.warn("Gemini API returned empty structured text payload", { model });
      throw new ExternalServiceError("gemini");
    }

    let decodedPayload: unknown;
    try {
      decodedPayload = JSON.parse(rawJsonText);
    } catch (error) {
      geminiLogger.warn("Gemini structured output was not valid JSON", { model });
      throw new ExternalServiceError("gemini", error);
    }

    const categoryCodes = taxonomy.categories.map((c) => c.code);
    const departmentCodes = taxonomy.departments.map((d) => d.code);
    const triageSchema = createGeminiTriageResponseSchema(
      categoryCodes,
      departmentCodes
    );

    const validatedTriage = triageSchema.safeParse(decodedPayload);
    if (!validatedTriage.success) {
      geminiLogger.warn("Gemini JSON failed strict Zod or taxonomy validation", {
        model,
        issues: validatedTriage.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
      throw new ExternalServiceError("gemini", validatedTriage.error);
    }

    return {
      suggestedCategoryCode: validatedTriage.data.suggestedCategoryCode,
      suggestedDepartmentCode: validatedTriage.data.suggestedDepartmentCode,
      suggestedPriority: validatedTriage.data.suggestedPriority,
      confidenceScore: validatedTriage.data.confidenceScore,
      sentimentScore: validatedTriage.data.sentimentScore,
      summary: validatedTriage.data.summary,
      keywords: validatedTriage.data.keywords,
      suggestedAction: validatedTriage.data.suggestedAction,
      potentialDuplicateIds: [],
      provider: this.providerName,
      modelName: model,
      rawResponse: validatedTriage.data,
    };
  }
}

async function safeReadResponseText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

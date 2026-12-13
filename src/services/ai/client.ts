import {
  AppError,
  ConfigurationError,
  getServerEnv,
  createModuleLogger,
} from "@/lib";
import { GeminiAiProvider, type GeminiAiProviderOptions } from "./gemini.provider";
import type { AiTriageInput, AiTriageProvider, AiTriageResult } from "./types";

const aiLogger = createModuleLogger("services.ai");

export interface AiRuntimeStatus {
  enabled: boolean;
  configured: boolean;
  provider: "gemini" | "openai" | "none";
  model: string;
  timeoutMs: number;
}

export type SafeAiTriageOutcome =
  | { status: "ok"; result: AiTriageResult }
  | { status: "disabled"; reason: string }
  | {
      status: "unavailable";
      code: string;
      message: string;
    };

/**
 * Reports whether the AI service has valid runtime configuration without leaking secrets.
 */
export function getAiRuntimeStatus(): AiRuntimeStatus {
  const env = getServerEnv();
  const enabled = env.AI_PROVIDER !== "none";
  const configured =
    env.AI_PROVIDER === "gemini" ? Boolean(env.GEMINI_API_KEY) : false;

  return {
    enabled,
    configured,
    provider: env.AI_PROVIDER,
    model: env.AI_MODEL,
    timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
  };
}

/**
 * Ensures an AI provider is enabled and configured before executing live inference.
 * Fails explicitly instead of returning fabricated results.
 */
export function assertAiServiceConfigured(): AiRuntimeStatus {
  const status = getAiRuntimeStatus();
  if (!status.enabled) {
    throw new ConfigurationError(
      'AI triage is disabled because AI_PROVIDER is set to "none".'
    );
  }
  if (!status.configured) {
    aiLogger.warn("AI service requested without configured provider credentials", {
      provider: status.provider,
    });
    throw new ConfigurationError(
      "AI service is not configured. Set GEMINI_API_KEY and AI_PROVIDER in your environment."
    );
  }
  return status;
}

/**
 * Returns the configured AI triage provider, or null when AI_PROVIDER="none".
 * Throws ConfigurationError if an active provider lacks required credentials.
 */
export function getAiTriageProvider(
  options?: GeminiAiProviderOptions
): AiTriageProvider | null {
  const env = getServerEnv();

  if (env.AI_PROVIDER === "none") {
    aiLogger.debug("AI triage disabled via AI_PROVIDER=none");
    return null;
  }

  if (env.AI_PROVIDER === "gemini") {
    if (!options?.apiKey && !env.GEMINI_API_KEY) {
      assertAiServiceConfigured();
    }
    return new GeminiAiProvider(options);
  }

  throw new ConfigurationError(
    `AI provider "${env.AI_PROVIDER}" is not implemented. Use AI_PROVIDER="gemini" or "none".`
  );
}

/**
 * Executes complaint triage and degrades gracefully without ever returning fake AI predictions.
 */
export async function safeTriageComplaint(
  input: AiTriageInput,
  options?: GeminiAiProviderOptions
): Promise<SafeAiTriageOutcome> {
  const env = getServerEnv();
  if (env.AI_PROVIDER === "none") {
    return {
      status: "disabled",
      reason: 'AI triage is disabled (AI_PROVIDER="none").',
    };
  }

  try {
    const provider = getAiTriageProvider(options);
    if (!provider) {
      return {
        status: "disabled",
        reason: 'AI triage is disabled (AI_PROVIDER="none").',
      };
    }

    const result = await provider.triageComplaint(input);
    return { status: "ok", result };
  } catch (error) {
    if (error instanceof AppError) {
      return {
        status: "unavailable",
        code: error.code,
        message: error.message,
      };
    }

    aiLogger.error("Unexpected failure during AI triage execution", { error });
    return {
      status: "unavailable",
      code: "EXTERNAL_SERVICE_ERROR",
      message: "AI triage service could not process the complaint at this time.",
    };
  }
}

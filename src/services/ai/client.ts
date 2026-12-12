import { ConfigurationError } from "@/lib/errors";
import { getServerEnv } from "@/lib/env";
import { createModuleLogger } from "@/lib/logger";

const aiLogger = createModuleLogger("services.ai");

export interface AiRuntimeStatus {
  configured: boolean;
  provider: "gemini" | "openai" | "none";
  model: string;
  timeoutMs: number;
}

/**
 * Reports whether the AI service has valid runtime configuration without leaking secrets.
 */
export function getAiRuntimeStatus(): AiRuntimeStatus {
  const env = getServerEnv();
  const configured =
    env.AI_PROVIDER === "gemini"
      ? Boolean(env.GEMINI_API_KEY)
      : env.AI_PROVIDER !== "none";

  return {
    configured,
    provider: env.AI_PROVIDER,
    model: env.AI_MODEL,
    timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
  };
}

/**
 * Ensures an AI provider is configured before executing live inference.
 * Fails explicitly instead of returning fabricated results.
 */
export function assertAiServiceConfigured(): AiRuntimeStatus {
  const status = getAiRuntimeStatus();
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

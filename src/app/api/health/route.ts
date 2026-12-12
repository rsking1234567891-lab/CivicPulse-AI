import { NextResponse } from "next/server";
import { checkDatabaseConnection, getServerEnv } from "@/lib";
import { handleApiError } from "@/lib/errors";
import { createModuleLogger } from "@/lib/logger";
import { getAiRuntimeStatus } from "@/services/ai";
import type { ApiSuccessResponse } from "@/types";
import { createRequestId } from "@/utils";

const healthLogger = createModuleLogger("api.health");

export interface HealthCheckData {
  status: "ok";
  service: string;
  environment: string;
  subsystems: {
    databaseConfigured: boolean;
    databaseConnected: boolean;
    databaseLatencyMs?: number;
    authConfigured: boolean;
    ai: {
      configured: boolean;
      provider: string;
      model: string;
    };
  };
}

export async function GET(): Promise<NextResponse> {
  const requestId = createRequestId();

  try {
    const env = getServerEnv();
    const aiStatus = getAiRuntimeStatus();
    const dbStatus = await checkDatabaseConnection();

    const payload: ApiSuccessResponse<HealthCheckData> = {
      success: true,
      data: {
        status: "ok",
        service: env.NEXT_PUBLIC_APP_NAME,
        environment: env.NODE_ENV,
        subsystems: {
          databaseConfigured: Boolean(env.DATABASE_URL),
          databaseConnected: dbStatus.connected,
          ...(dbStatus.latencyMs !== undefined
            ? { databaseLatencyMs: dbStatus.latencyMs }
            : {}),
          authConfigured: Boolean(env.AUTH_SECRET),
          ai: {
            configured: aiStatus.configured,
            provider: aiStatus.provider,
            model: aiStatus.model,
          },
        },
      },
      meta: {
        requestId,
        timestamp: new Date().toISOString(),
      },
    };

    healthLogger.info("Health check executed", { requestId });

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        "X-Request-Id": requestId,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

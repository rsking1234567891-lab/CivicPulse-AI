export type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACTED_KEYS = new Set([
  "password",
  "pass",
  "token",
  "accessToken",
  "refreshToken",
  "secret",
  "authSecret",
  "apiKey",
  "authorization",
  "cookie",
  "smtpPassword",
  "secretKey",
]);

export interface LogContext {
  requestId?: string;
  userId?: string;
  module?: string;
  [key: string]: unknown;
}

function resolveConfiguredLogLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.toLowerCase();
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error") {
    return raw;
  }
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) {
    return "[Truncated]";
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: process.env.NODE_ENV === "production" ? undefined : value.stack,
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (value !== null && typeof value === "object") {
    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(key) || REDACTED_KEYS.has(key.toLowerCase())) {
        sanitized[key] = "[REDACTED]";
      } else {
        sanitized[key] = sanitizeValue(entry, depth + 1);
      }
    }
    return sanitized;
  }
  return value;
}

class AppLogger {
  private readonly baseContext: LogContext;

  constructor(baseContext: LogContext = {}) {
    this.baseContext = baseContext;
  }

  child(context: LogContext): AppLogger {
    return new AppLogger({ ...this.baseContext, ...context });
  }

  debug(message: string, context?: LogContext): void {
    this.emit("debug", message, context);
  }

  info(message: string, context?: LogContext): void {
    this.emit("info", message, context);
  }

  warn(message: string, context?: LogContext): void {
    this.emit("warn", message, context);
  }

  error(message: string, context?: LogContext): void {
    this.emit("error", message, context);
  }

  private emit(level: LogLevel, message: string, context?: LogContext): void {
    const threshold = resolveConfiguredLogLevel();
    if (LOG_LEVEL_PRIORITY[level] < LOG_LEVEL_PRIORITY[threshold]) {
      return;
    }

    const timestamp = new Date().toISOString();
    const mergedContext = sanitizeValue({
      ...this.baseContext,
      ...(context ?? {}),
    }) as Record<string, unknown>;

    const payload = {
      timestamp,
      level,
      service: "civicpulse-ai",
      message,
      ...mergedContext,
    };

    const consoleMethod =
      level === "error"
        ? console.error
        : level === "warn"
          ? console.warn
          : level === "debug"
            ? console.debug
            : console.info;

    if (process.env.NODE_ENV === "production") {
      consoleMethod(JSON.stringify(payload));
      return;
    }

    const contextString =
      Object.keys(mergedContext).length > 0
        ? ` ${JSON.stringify(mergedContext)}`
        : "";
    consoleMethod(`[${timestamp}] [${level.toUpperCase()}] ${message}${contextString}`);
  }
}

export const logger = new AppLogger();

export function createModuleLogger(moduleName: string, context?: LogContext): AppLogger {
  return logger.child({ module: moduleName, ...context });
}

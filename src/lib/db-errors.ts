import { Prisma } from "@/generated/prisma/client";
import {
  AppError,
  ConflictError,
  ExternalServiceError,
  NotFoundError,
  ValidationError,
} from "./errors";

/**
 * Translates Prisma ORM and PostgreSQL driver errors into standardized AppErrors
 * without leaking internal schema details or credentials.
 */
export function translateDatabaseError(error: unknown, entityName = "Record"): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002": {
        const target = Array.isArray(error.meta?.target)
          ? error.meta.target.join(", ")
          : typeof error.meta?.target === "string"
            ? error.meta.target
            : "unique field";
        return new ConflictError(`${entityName} already exists with duplicate ${target}.`);
      }
      case "P2003": {
        const field =
          typeof error.meta?.field_name === "string"
            ? error.meta.field_name
            : "referenced record";
        return new ValidationError(
          `Foreign key constraint failed for ${field}. Ensure the referenced record exists.`
        );
      }
      case "P2025": {
        return new NotFoundError(entityName);
      }
      case "P2024":
      case "P1001":
      case "P1002":
      case "P1017":
      case "ECONNREFUSED":
      case "EACCES":
      case "ETIMEDOUT":
      case "ENOTFOUND": {
        return new ExternalServiceError("PostgreSQL", error);
      }
      default: {
        return new AppError({
          message: `Database operation failed (${error.code}).`,
          code: "INTERNAL_SERVER_ERROR",
          statusCode: 500,
          isOperational: true,
          cause: error,
        });
      }
    }
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return new ValidationError("Database query validation failed.");
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return new ExternalServiceError("PostgreSQL", error);
  }

  if (
    error instanceof Error &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string" &&
    ["ECONNREFUSED", "EACCES", "ETIMEDOUT", "ENOTFOUND"].includes(
      (error as { code: string }).code
    )
  ) {
    return new ExternalServiceError("PostgreSQL", error);
  }

  return new AppError({
    message: "Unexpected database error occurred.",
    code: "INTERNAL_SERVER_ERROR",
    statusCode: 500,
    isOperational: false,
    cause: error,
  });
}

/**
 * Wraps a database call so Prisma errors are consistently mapped to AppErrors.
 */
export async function executeDbOperation<T>(
  operation: () => Promise<T>,
  entityName = "Record"
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw translateDatabaseError(error, entityName);
  }
}

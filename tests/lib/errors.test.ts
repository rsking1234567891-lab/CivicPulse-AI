import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AppError,
  buildErrorResponse,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";

describe("Error handling utilities", () => {
  it("preserves operational AppError metadata in API error response", () => {
    const err = new NotFoundError("Complaint");
    const response = buildErrorResponse(err, "req_test_123");

    expect(response.statusCode).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("NOT_FOUND");
    expect(response.body.error.message).toBe("Complaint was not found.");
    expect(response.body.error.requestId).toBe("req_test_123");
  });

  it("normalizes ZodError into ValidationError with field details", () => {
    const schema = z.object({
      pinCode: z.string().length(6),
    });

    const parsed = schema.safeParse({ pinCode: "123" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const response = buildErrorResponse(parsed.error, "req_zod");
      expect(response.statusCode).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(response.body.error.details?.[0]?.field).toBe("pinCode");
    }
  });

  it("supports custom AppError subclasses", () => {
    const err = new ValidationError("Bad input", [{ field: "title", message: "Too short" }]);
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
    expect(err.details).toHaveLength(1);
  });
});

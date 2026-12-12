import { afterEach, describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  checkDatabaseConnection,
  ConflictError,
  createPaginatedResult,
  ExternalServiceError,
  generateComplaintNumber,
  NotFoundError,
  resetServerEnvCache,
  resolvePaginationParams,
  translateDatabaseError,
  ValidationError,
} from "@/lib";

describe("Database error translation & utilities", () => {
  const originalDbUrl = process.env.DATABASE_URL;

  afterEach(() => {
    process.env.DATABASE_URL = originalDbUrl;
    resetServerEnvCache();
  });

  it("maps Prisma P2002 unique constraint violation to ConflictError", () => {
    const prismaError = new Prisma.PrismaClientKnownRequestError("Unique failed", {
      code: "P2002",
      clientVersion: "7.10.1",
      meta: { target: ["email"] },
    });

    const appError = translateDatabaseError(prismaError, "User");
    expect(appError).toBeInstanceOf(ConflictError);
    expect(appError.statusCode).toBe(409);
    expect(appError.message).toContain("email");
  });

  it("maps Prisma P2003 foreign key violation to ValidationError", () => {
    const prismaError = new Prisma.PrismaClientKnownRequestError("FK failed", {
      code: "P2003",
      clientVersion: "7.10.1",
      meta: { field_name: "Complaint_stateId_fkey" },
    });

    const appError = translateDatabaseError(prismaError, "Complaint");
    expect(appError).toBeInstanceOf(ValidationError);
    expect(appError.statusCode).toBe(400);
    expect(appError.message).toContain("Foreign key constraint failed");
  });

  it("maps Prisma P2025 missing record to NotFoundError and P1001 to ExternalServiceError", () => {
    const notFound = new Prisma.PrismaClientKnownRequestError("Missing", {
      code: "P2025",
      clientVersion: "7.10.1",
    });
    const unreachable = new Prisma.PrismaClientKnownRequestError("Unreachable", {
      code: "P1001",
      clientVersion: "7.10.1",
    });

    expect(translateDatabaseError(notFound, "Complaint")).toBeInstanceOf(NotFoundError);
    expect(translateDatabaseError(unreachable, "Complaint")).toBeInstanceOf(
      ExternalServiceError
    );

    const driverRefused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {
      code: "ECONNREFUSED",
    });
    expect(translateDatabaseError(driverRefused, "Complaint")).toBeInstanceOf(
      ExternalServiceError
    );
  });

  it("reports disconnected cleanly when DATABASE_URL is unset", async () => {
    delete process.env.DATABASE_URL;
    resetServerEnvCache();

    const status = await checkDatabaseConnection();
    expect(status.connected).toBe(false);
    expect(status.error).toContain("DATABASE_URL");
  });

  it("normalizes pagination params and generates ticket numbers", () => {
    expect(resolvePaginationParams({ page: 2, pageSize: 25 })).toEqual({
      page: 2,
      pageSize: 25,
      skip: 25,
      take: 25,
    });
    expect(resolvePaginationParams({ page: -1, pageSize: 500 })).toEqual({
      page: 1,
      pageSize: 100,
      skip: 0,
      take: 100,
    });

    const pageResult = createPaginatedResult(["a", "b"], 5, 1, 2);
    expect(pageResult.totalPages).toBe(3);
    expect(pageResult.hasNextPage).toBe(true);
    expect(pageResult.hasPreviousPage).toBe(false);

    const ticket = generateComplaintNumber(new Date("2026-12-12T10:00:00Z"));
    expect(ticket).toMatch(/^CP-20261212-[A-Z0-9]+$/);
  });
});

import crypto from "node:crypto";
import { promisify } from "node:util";
import { ValidationError } from "@/lib/errors";

const argon2Async = promisify(crypto.argon2);

const ARGON2_PARAMS = {
  memory: 65536, // 64 MiB
  passes: 3,
  parallelism: 1,
  tagLength: 32,
} as const;

export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  const errors: string[] = [];

  if (password.length < 8) {
    errors.push("Password must be at least 8 characters long.");
  }
  if (password.length > 128) {
    errors.push("Password must not exceed 128 characters.");
  }
  if (!/[A-Z]/.test(password)) {
    errors.push("Password must contain at least one uppercase letter.");
  }
  if (!/[a-z]/.test(password)) {
    errors.push("Password must contain at least one lowercase letter.");
  }
  if (!/[0-9]/.test(password)) {
    errors.push("Password must contain at least one number.");
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    errors.push("Password must contain at least one special character.");
  }
  if (/\s/.test(password)) {
    errors.push("Password must not contain spaces.");
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function assertStrongPassword(password: string): void {
  const result = validatePasswordStrength(password);
  if (!result.valid) {
    throw new ValidationError(
      "Password does not meet security requirements.",
      result.errors.map((message) => ({ field: "password", message }))
    );
  }
}

/**
 * Hashes a password using Argon2id (Node 26 native crypto.argon2) in PHC string format.
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  assertStrongPassword(plainPassword);
  const salt = crypto.randomBytes(16);
  const derivedKey = await argon2Async("argon2id", {
    message: plainPassword,
    nonce: salt,
    memory: ARGON2_PARAMS.memory,
    passes: ARGON2_PARAMS.passes,
    parallelism: ARGON2_PARAMS.parallelism,
    tagLength: ARGON2_PARAMS.tagLength,
  });

  return [
    "",
    "argon2id",
    "v=19",
    `m=${ARGON2_PARAMS.memory},t=${ARGON2_PARAMS.passes},p=${ARGON2_PARAMS.parallelism}`,
    salt.toString("base64"),
    derivedKey.toString("base64"),
  ].join("$");
}

/**
 * Verifies a plaintext password against a stored PHC Argon2id hash using constant-time comparison.
 */
export async function verifyPassword(
  plainPassword: string,
  storedHash: string
): Promise<boolean> {
  if (!plainPassword || !storedHash) {
    return false;
  }

  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[1] !== "argon2id" || parts[2] !== "v=19") {
    return false;
  }

  const paramEntries = new Map(
    parts[3].split(",").map((segment) => {
      const [key, value] = segment.split("=");
      return [key, Number(value)] as const;
    })
  );

  const memory = paramEntries.get("m");
  const passes = paramEntries.get("t");
  const parallelism = paramEntries.get("p");
  if (
    !memory ||
    !passes ||
    !parallelism ||
    !Number.isInteger(memory) ||
    !Number.isInteger(passes) ||
    !Number.isInteger(parallelism)
  ) {
    return false;
  }

  try {
    const salt = Buffer.from(parts[4], "base64");
    const expected = Buffer.from(parts[5], "base64");
    if (salt.length === 0 || expected.length === 0) {
      return false;
    }

    const derived = await argon2Async("argon2id", {
      message: plainPassword,
      nonce: salt,
      memory,
      passes,
      parallelism,
      tagLength: expected.length,
    });

    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

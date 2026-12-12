import crypto from "node:crypto";
import { ConfigurationError } from "@/lib/errors";
import { getServerEnv } from "@/lib/env";

export interface OpaqueTokenPair {
  rawToken: string;
  tokenHash: string;
}

/**
 * Generates a cryptographically random opaque token and its SHA-256 hash.
 * Only the hash is persisted in PostgreSQL; the raw token is sent to the user/cookie once.
 */
export function generateOpaqueToken(byteLength = 32): OpaqueTokenPair {
  const rawToken = crypto.randomBytes(byteLength).toString("base64url");
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
  };
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function getAuthSecret(): string {
  const env = getServerEnv();
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 16) {
    throw new ConfigurationError(
      "AUTH_SECRET is not configured. Set a strong random AUTH_SECRET (min 16 chars) in environment variables."
    );
  }
  return env.AUTH_SECRET;
}

function signPayload(rawToken: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(rawToken, "utf8")
    .digest("base64url");
}

/**
 * Wraps a raw session token with an HMAC-SHA256 signature bound to AUTH_SECRET.
 */
export function signSessionCookie(rawToken: string): string {
  const secret = getAuthSecret();
  const signature = signPayload(rawToken, secret);
  return `${rawToken}.${signature}`;
}

/**
 * Verifies the cookie's HMAC-SHA256 signature and returns the raw session token, or null if invalid.
 */
export function verifySessionCookie(cookieValue: string | undefined): string | null {
  if (!cookieValue) {
    return null;
  }

  const dotIndex = cookieValue.indexOf(".");
  if (dotIndex <= 0 || dotIndex === cookieValue.length - 1) {
    return null;
  }

  const rawToken = cookieValue.slice(0, dotIndex);
  const providedSig = cookieValue.slice(dotIndex + 1);
  if (!rawToken || !providedSig) {
    return null;
  }

  try {
    const secret = getAuthSecret();
    const expectedSig = signPayload(rawToken, secret);
    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");

    if (providedBuf.length !== expectedBuf.length) {
      return null;
    }

    return crypto.timingSafeEqual(providedBuf, expectedBuf) ? rawToken : null;
  } catch {
    return null;
  }
}

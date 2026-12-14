export { assertSameOrigin, extractRequestMeta } from "./csrf";
export type { RequestMeta } from "./csrf";
export {
  clearDevEmailOutbox,
  getDevEmailOutbox,
  isSmtpEmailConfigured,
  sanitizeEmailErrorCode,
  sendAuthEmail,
  sendSmtpEmail,
} from "./email";
export type {
  DevEmailPreview,
  EmailTransportSender,
  SendAuthEmailInput,
  SendAuthEmailResult,
  SendSmtpEmailInput,
  SendSmtpEmailOptions,
  SendSmtpEmailResult,
  SmtpTransportInfo,
} from "./email";
export {
  getDashboardPathForRole,
  requireApiAuth,
  requireApiPermission,
  requirePageAuth,
} from "./guards";
export {
  assertStrongPassword,
  hashPassword,
  validatePasswordStrength,
  verifyPassword,
} from "./password";
export type { PasswordValidationResult } from "./password";
export { consumeRateLimit, resetRateLimit } from "./rate-limit";
export type { RateLimitOptions } from "./rate-limit";
export {
  clearSessionCookie,
  getCurrentSession,
  getRawSessionCookie,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  validateSessionToken,
} from "./session";
export type { ActiveAuthSession, AuthenticatedUser } from "./session";
export {
  generateOpaqueToken,
  hashToken,
  signSessionCookie,
  verifySessionCookie,
} from "./tokens";
export type { OpaqueTokenPair } from "./tokens";

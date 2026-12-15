export {
  apiJsonSuccess,
  extractPaginationMeta,
  parseBooleanQueryParam,
  parsePositiveIntQueryParam,
  resolveOfficerProfileId,
} from "./api-helpers";
export {
  AI_RATE_LIMITS,
  enforceAiRateLimit,
  parseValidatedJsonBody,
  sanitizeAiAnalysisResponse,
  throwSafeAiUnavailableError,
} from "./ai-api";
export type { AiEndpointScope } from "./ai-api";
export {
  emptyMutationBodySchema,
  enforceNotificationMutationRateLimit,
  handleNotificationApiError,
  NOTIFICATION_RATE_LIMITS,
  notificationApiSuccess,
  parseListNotificationsQuery,
  parseNotificationJsonBody,
  toPublicNotificationDto,
  toPublicNotificationPreferenceDto,
  updateNotificationPreferenceBodySchema,
  validateNotificationIdParam,
} from "./notifications-api";
export type {
  NotificationMutationScope,
  PublicNotificationDto,
  PublicNotificationPreferenceDto,
} from "./notifications-api";
export {
  ADMIN_API_RATE_LIMITS,
  createAdminBodySchema,
  enforceAdminManagementRateLimit,
  handleSuperAdminApiError,
  parseListAdminsQuery,
  parseSuperAdminJsonBody,
  setAdminActiveStatusBodySchema,
  superAdminApiSuccess,
  toPublicAdminDto,
  updateAdminBodySchema,
  validateAdminIdParam,
} from "./super-admin-admins-api";
export type { AdminApiRateLimitScope, PublicAdminDto } from "./super-admin-admins-api";
export { clientEnv, getServerEnv, resetServerEnvCache } from "./env";
export type { ServerEnv } from "./env";
export {
  AppError,
  AuthenticationError,
  AuthorizationError,
  buildErrorResponse,
  ConfigurationError,
  ConflictError,
  ExternalServiceError,
  handleApiError,
  normalizeError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from "./errors";
export type { ErrorCode } from "./errors";
export { createModuleLogger, logger } from "./logger";
export type { LogContext, LogLevel } from "./logger";
export * from "./auth";
export {
  assertDatabaseReady,
  checkDatabaseConnection,
  disconnectPrisma,
  getPrismaClient,
  isDatabaseConfigured,
  registerPrismaClient,
} from "./prisma";
export { executeDbOperation, translateDatabaseError } from "./db-errors";
export {
  createPaginatedResult,
  formatSequentialComplaintNumber,
  generateComplaintNumber,
  resolvePaginationParams,
  withTransaction,
} from "./db";
export type { DbClient } from "./db";

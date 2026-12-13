/**
 * Core shared domain and platform types for CivicPulse AI.
 * Designed for India-wide multi-tier civic governance:
 * Nation -> State / UT -> District -> Urban Local Body / Panchayat -> Ward.
 */

export type UserRole =
  | "CITIZEN"
  | "OFFICER"
  | "ADMIN"
  | "SUPER_ADMIN";

export type ComplaintStatus =
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "UNDER_VERIFICATION"
  | "VERIFIED"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "RESOLVED"
  | "REOPENED"
  | "REJECTED";

export type ComplaintPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type LocalBodyType =
  | "MUNICIPAL_CORPORATION"
  | "MUNICIPAL_COUNCIL"
  | "NAGAR_PANCHAYAT"
  | "GRAM_PANCHAYAT"
  | "CANTONMENT_BOARD";

export interface GeoCoordinates {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
}

export interface IndiaAdministrativeLocation {
  stateCode: string;
  stateName: string;
  districtCode: string;
  districtName: string;
  localBodyId?: string;
  localBodyName?: string;
  localBodyType?: LocalBodyType;
  wardCode?: string;
  wardName?: string;
  pinCode?: string;
  addressLine?: string;
  coordinates?: GeoCoordinates;
}

export interface PaginationParams {
  page: number;
  pageSize: number;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: {
    requestId: string;
    timestamp: string;
    pagination?: Omit<PaginatedResult<unknown>, "items">;
  };
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
  code?: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    statusCode: number;
    requestId?: string;
    timestamp: string;
    details?: ApiErrorDetail[];
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

import type { PaginatedResult, UserRole } from "@/types";

export interface DepartmentSummary {
  id: string;
  code: string;
  name: string;
  description: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  officeAddress: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: {
    categories: number;
    officers: number;
    complaints: number;
  };
}

export interface DepartmentCategoryItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  defaultPriority: string;
  defaultSlaHours: number;
  isActive: boolean;
}

export interface DepartmentOfficerAssignment {
  id: string;
  departmentId: string;
  officerProfileId: string;
  isPrimary: boolean;
  isActive: boolean;
  assignedAt: string;
  unassignedAt?: string | null;
  notes: string | null;
  officerProfile: {
    id: string;
    userId?: string;
    employeeCode: string;
    designation: string;
    jurisdictionLevel: string;
    isAvailable: boolean;
    user: {
      id: string;
      fullName: string;
      isActive: boolean;
      email?: string | null;
      phone?: string | null;
    };
  };
}

export interface DepartmentDetail extends DepartmentSummary {
  categories: DepartmentCategoryItem[];
  officers: DepartmentOfficerAssignment[];
}

export interface DepartmentStats {
  department: {
    id: string;
    code: string;
    name: string;
    isActive: boolean;
  };
  totalComplaints: number;
  openComplaints: number;
  resolvedComplaints: number;
  rejectedComplaints: number;
  overdueCount: number;
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  activeOfficersCount: number;
  availableOfficersCount: number;
  activeCategoriesCount: number;
  pendingAiRecommendationsCount: number;
}

export interface DepartmentStatusWarnings {
  openComplaintsCount: number;
  activeCategoriesCount: number;
  activeOfficersCount: number;
}

export interface GeoOptionNode {
  id: string;
  code: string;
  name: string;
}

export interface LocationStateOption extends GeoOptionNode {
  districts: Array<
    GeoOptionNode & {
      cities: GeoOptionNode[];
      municipalities: Array<
        GeoOptionNode & {
          type: string;
          cityId: string | null;
          wards: Array<
            GeoOptionNode & {
              wardNumber: number | null;
            }
          >;
        }
      >;
    }
  >;
}

export interface OfficerDepartmentMembership {
  id: string;
  departmentId: string;
  officerProfileId: string;
  isPrimary: boolean;
  isActive: boolean;
  assignedAt: string;
  unassignedAt: string | null;
  notes: string | null;
  department: {
    id: string;
    code: string;
    name: string;
    isActive: boolean;
  };
  assignedBy?: {
    id: string;
    fullName: string;
    role: UserRole;
  } | null;
}

export interface OfficerProfileData {
  id: string;
  userId: string;
  employeeCode: string;
  designation: string;
  jurisdictionLevel: string;
  stateId: string | null;
  districtId: string | null;
  cityId: string | null;
  municipalityId: string | null;
  wardId: string | null;
  isAvailable: boolean;
  state?: GeoOptionNode | null;
  district?: GeoOptionNode | null;
  city?: GeoOptionNode | null;
  municipality?: GeoOptionNode | null;
  ward?: GeoOptionNode | null;
  departmentMemberships: OfficerDepartmentMembership[];
}

export interface OfficerListItem {
  id: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  preferredLanguage: string;
  createdAt: string;
  email?: string | null;
  phone?: string | null;
  lastLoginAt?: string | null;
  officerProfile: OfficerProfileData | null;
  _count?: {
    assignedComplaints: number;
  };
}

export interface OfficerDetail extends OfficerListItem {
  isEmailVerified: boolean;
  updatedAt: string;
}

export interface RegisterOfficerResult {
  user: {
    id: string;
    email: string;
    phone: string | null;
    fullName: string;
    role: UserRole;
    preferredLanguage: string;
    isActive: boolean;
    isEmailVerified: boolean;
    createdAt: string;
  };
  officerProfile: {
    id: string;
    userId: string;
    employeeCode: string;
    designation: string;
    jurisdictionLevel: string;
    isAvailable: boolean;
  };
  departmentAssignment: {
    id: string;
    departmentId: string;
    isPrimary: boolean;
    department: {
      id: string;
      code: string;
      name: string;
    };
  } | null;
  setupInvitationGenerated: boolean;
  setupInvitationExpiresAt: string | null;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  requestId: string | null;
  ipAddress: string | null;
  previousData: unknown;
  newData: unknown;
  createdAt: string;
  actor: {
    id: string;
    fullName: string;
    role: UserRole;
  } | null;
}

export type PaginationMeta = Omit<PaginatedResult<unknown>, "items">;

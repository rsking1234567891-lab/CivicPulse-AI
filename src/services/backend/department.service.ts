import { z } from "zod";
import type { ComplaintPriority, Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  ConflictError,
  createPaginatedResult,
  executeDbOperation,
  getPrismaClient,
  NotFoundError,
  resolvePaginationParams,
  ValidationError,
  withTransaction,
} from "@/lib";
import type { PaginationParams } from "@/types";
import { AuditService } from "./audit.service";

const optionalEmailSchema = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? null : val),
  z.string().trim().email("Enter a valid contact email").max(254).nullable().optional()
);

const optionalPhoneSchema = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? null : val),
  z
    .string()
    .trim()
    .regex(/^\+?[0-9\-\s]{6,20}$/, "Enter a valid contact phone or helpline number")
    .nullable()
    .optional()
);

const optionalAddressSchema = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? null : val),
  z.string().trim().max(300).nullable().optional()
);

const createDepartmentSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(48)
      .toUpperCase()
      .regex(/^[A-Z0-9_-]+$/, "Department code must contain only A-Z, 0-9, _ or -"),
    name: z.string().trim().min(2).max(160),
    description: z.string().trim().max(500).optional(),
    contactEmail: optionalEmailSchema,
    contactPhone: optionalPhoneSchema,
    officeAddress: optionalAddressSchema,
  })
  .strict();

const updateDepartmentSchema = z
  .object({
    departmentId: z.string().min(1),
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    contactEmail: optionalEmailSchema,
    contactPhone: optionalPhoneSchema,
    officeAddress: optionalAddressSchema,
  })
  .strict();

const createCategorySchema = z.object({
  code: z.string().trim().min(2).max(64).toUpperCase(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional(),
  departmentId: z.string().min(1),
  defaultPriority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  defaultSlaHours: z.number().int().min(1).max(720).default(72),
});

const assignDepartmentOfficerSchema = z.object({
  departmentId: z.string().min(1),
  officerProfileId: z.string().min(1),
  assignedById: z.string().min(1).optional(),
  isPrimary: z.boolean().default(false),
  notes: z.string().trim().max(500).optional(),
});

const unassignDepartmentOfficerSchema = z.object({
  departmentId: z.string().min(1),
  officerProfileId: z.string().min(1),
  unassignedById: z.string().min(1).optional(),
  notes: z.string().trim().max(500).optional(),
});

const setPrimaryDepartmentSchema = z.object({
  departmentId: z.string().min(1),
  officerProfileId: z.string().min(1),
  actorId: z.string().min(1).optional(),
});

export interface DepartmentFilterParams extends Partial<PaginationParams> {
  search?: string;
  isActive?: boolean;
  sortBy?: "name" | "code" | "createdAt";
  sortOrder?: "asc" | "desc";
}

export type CreateDepartmentInput = z.input<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.input<typeof updateDepartmentSchema>;
export type CreateCategoryInput = z.input<typeof createCategorySchema>;
export type AssignDepartmentOfficerInput = z.input<typeof assignDepartmentOfficerSchema>;
export type UnassignDepartmentOfficerInput = z.input<typeof unassignDepartmentOfficerSchema>;
export type SetPrimaryDepartmentInput = z.input<typeof setPrimaryDepartmentSchema>;

export class DepartmentService {
  private readonly auditService: AuditService;

  constructor(private readonly db: PrismaClient = getPrismaClient()) {
    this.auditService = new AuditService(db);
  }

  async createDepartment(input: CreateDepartmentInput, actorId?: string) {
    const parsed = createDepartmentSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const existing = await tx.department.findFirst({
          where: {
            OR: [
              { code: parsed.code },
              { name: { equals: parsed.name, mode: "insensitive" } },
            ],
          },
          select: { id: true, code: true, name: true },
        });

        if (existing) {
          throw new ConflictError(
            existing.code === parsed.code
              ? `Department code "${parsed.code}" already exists.`
              : `Department name "${parsed.name}" already exists.`
          );
        }

        const created = await tx.department.create({
          data: {
            code: parsed.code,
            name: parsed.name,
            description: parsed.description,
            contactEmail: parsed.contactEmail?.toLowerCase() ?? null,
            contactPhone: parsed.contactPhone ?? null,
            officeAddress: parsed.officeAddress ?? null,
          },
        });

        await this.auditService.record(
          {
            actorId,
            action: "DEPARTMENT_CREATED",
            entityType: "Department",
            entityId: created.id,
            newData: {
              code: created.code,
              name: created.name,
              isActive: created.isActive,
              contactEmail: created.contactEmail,
              contactPhone: created.contactPhone,
            },
          },
          tx
        );

        return created;
      },
      this.db,
      "Department"
    );
  }

  async updateDepartment(input: UpdateDepartmentInput, actorId?: string) {
    if ("code" in (input as Record<string, unknown>)) {
      throw new ValidationError("Department code is immutable and cannot be changed.");
    }

    const parsed = updateDepartmentSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const existing = await tx.department.findUnique({
          where: { id: parsed.departmentId },
        });
        if (!existing) {
          throw new NotFoundError("Department");
        }

        if (parsed.name && parsed.name.toLowerCase() !== existing.name.toLowerCase()) {
          const nameConflict = await tx.department.findFirst({
            where: {
              id: { not: existing.id },
              name: { equals: parsed.name, mode: "insensitive" },
            },
            select: { id: true },
          });
          if (nameConflict) {
            throw new ConflictError(`Department name "${parsed.name}" already exists.`);
          }
        }

        const updated = await tx.department.update({
          where: { id: existing.id },
          data: {
            ...(parsed.name !== undefined ? { name: parsed.name } : {}),
            ...(parsed.description !== undefined
              ? { description: parsed.description }
              : {}),
            ...(parsed.contactEmail !== undefined
              ? {
                  contactEmail: parsed.contactEmail
                    ? parsed.contactEmail.toLowerCase()
                    : null,
                }
              : {}),
            ...(parsed.contactPhone !== undefined
              ? { contactPhone: parsed.contactPhone }
              : {}),
            ...(parsed.officeAddress !== undefined
              ? { officeAddress: parsed.officeAddress }
              : {}),
          },
        });

        await this.auditService.record(
          {
            actorId,
            action: "DEPARTMENT_UPDATED",
            entityType: "Department",
            entityId: existing.id,
            previousData: {
              name: existing.name,
              description: existing.description,
              contactEmail: existing.contactEmail,
              contactPhone: existing.contactPhone,
              officeAddress: existing.officeAddress,
            },
            newData: {
              name: updated.name,
              description: updated.description,
              contactEmail: updated.contactEmail,
              contactPhone: updated.contactPhone,
              officeAddress: updated.officeAddress,
            },
          },
          tx
        );

        return updated;
      },
      this.db,
      "Department"
    );
  }

  /**
   * Soft-activates or deactivates a department without deleting records,
   * categories, complaints, or historical officer assignments.
   */
  async setDepartmentStatus(
    departmentId: string,
    isActive: boolean,
    actorId?: string,
    reason?: string
  ) {
    if (!departmentId || !departmentId.trim()) {
      throw new ValidationError("Department ID is required.");
    }

    return withTransaction(
      async (tx) => {
        const existing = await tx.department.findUnique({
          where: { id: departmentId },
        });
        if (!existing) {
          throw new NotFoundError("Department");
        }

        const [openComplaintsCount, activeCategoriesCount, activeOfficersCount] =
          await Promise.all([
            tx.complaint.count({
              where: {
                departmentId: existing.id,
                status: { notIn: ["RESOLVED", "REJECTED"] },
              },
            }),
            tx.complaintCategory.count({
              where: { departmentId: existing.id, isActive: true },
            }),
            tx.departmentOfficer.count({
              where: { departmentId: existing.id, isActive: true },
            }),
          ]);

        if (existing.isActive === isActive) {
          return {
            department: existing,
            warnings: {
              openComplaintsCount,
              activeCategoriesCount,
              activeOfficersCount,
            },
          };
        }

        const updated = await tx.department.update({
          where: { id: existing.id },
          data: { isActive },
        });

        await this.auditService.record(
          {
            actorId,
            action: isActive ? "DEPARTMENT_ACTIVATED" : "DEPARTMENT_DEACTIVATED",
            entityType: "Department",
            entityId: existing.id,
            previousData: { isActive: existing.isActive },
            newData: {
              isActive,
              reason: reason?.trim() || undefined,
              openComplaintsCount,
              activeCategoriesCount,
              activeOfficersCount,
            },
          },
          tx
        );

        return {
          department: updated,
          warnings: {
            openComplaintsCount,
            activeCategoriesCount,
            activeOfficersCount,
          },
        };
      },
      this.db,
      "Department"
    );
  }

  /**
   * Hard deletion of departments is strictly prohibited to preserve audit,
   * complaint, category, AI analysis, and officer assignment history.
   */
  async deleteDepartment(): Promise<never> {
    throw new ValidationError(
      "Departments cannot be hard-deleted. Use soft deactivation instead."
    );
  }

  async listDepartments(includeInactive = false) {
    return executeDbOperation(
      () =>
        this.db.department.findMany({
          where: includeInactive ? undefined : { isActive: true },
          orderBy: { name: "asc" },
          include: {
            _count: {
              select: {
                categories: { where: { isActive: true } },
                officers: { where: { isActive: true } },
                complaints: true,
              },
            },
          },
        }),
      "Department"
    );
  }

  async searchDepartments(filters: DepartmentFilterParams = {}) {
    const { page, pageSize, skip, take } = resolvePaginationParams(filters);
    const trimmedSearch = filters.search?.trim();
    const sortBy = filters.sortBy ?? "name";
    const sortOrder = filters.sortOrder ?? "asc";

    const where: Prisma.DepartmentWhereInput = {
      ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { code: { contains: trimmedSearch, mode: "insensitive" } },
              { name: { contains: trimmedSearch, mode: "insensitive" } },
              { description: { contains: trimmedSearch, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [items, totalItems] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.department.findMany({
            where,
            orderBy: { [sortBy]: sortOrder },
            skip,
            take,
            include: {
              _count: {
                select: {
                  categories: { where: { isActive: true } },
                  officers: { where: { isActive: true } },
                  complaints: true,
                },
              },
            },
          }),
          this.db.department.count({ where }),
        ]),
      "Department"
    );

    return createPaginatedResult(items, totalItems, page, pageSize);
  }

  async getDepartmentById(
    departmentId: string,
    options: { includeSensitiveOfficerContact?: boolean } = {}
  ) {
    const department = await executeDbOperation(
      () =>
        this.db.department.findUnique({
          where: { id: departmentId },
          include: {
            categories: { where: { isActive: true }, orderBy: { name: "asc" } },
            officers: {
              where: { isActive: true },
              orderBy: [{ isPrimary: "desc" }, { assignedAt: "desc" }],
              include: {
                officerProfile: {
                  select: {
                    id: true,
                    userId: true,
                    employeeCode: true,
                    designation: true,
                    jurisdictionLevel: true,
                    isAvailable: true,
                    user: {
                      select: {
                        id: true,
                        fullName: true,
                        isActive: true,
                        ...(options.includeSensitiveOfficerContact
                          ? { email: true, phone: true }
                          : {}),
                      },
                    },
                  },
                },
              },
            },
          },
        }),
      "Department"
    );

    if (!department) {
      throw new NotFoundError("Department");
    }

    return department;
  }

  async getDepartmentByCode(code: string) {
    const department = await executeDbOperation(
      () =>
        this.db.department.findUnique({
          where: { code: code.trim().toUpperCase() },
          include: {
            categories: { where: { isActive: true }, orderBy: { name: "asc" } },
          },
        }),
      "Department"
    );

    if (!department) {
      throw new NotFoundError("Department");
    }

    return department;
  }

  async getDepartmentStats(departmentId: string) {
    const department = await executeDbOperation(
      () =>
        this.db.department.findUnique({
          where: { id: departmentId },
          select: { id: true, code: true, name: true, isActive: true },
        }),
      "Department"
    );

    if (!department) {
      throw new NotFoundError("Department");
    }

    const now = new Date();
    const [
      totalComplaints,
      statusGroups,
      priorityGroups,
      overdueCount,
      activeOfficersCount,
      availableOfficersCount,
      activeCategoriesCount,
      pendingAiRecommendationsCount,
    ] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.complaint.count({ where: { departmentId } }),
          this.db.complaint.groupBy({
            by: ["status"],
            where: { departmentId },
            _count: { _all: true },
          }),
          this.db.complaint.groupBy({
            by: ["priority"],
            where: { departmentId },
            _count: { _all: true },
          }),
          this.db.complaint.count({
            where: {
              departmentId,
              slaDueAt: { lt: now },
              status: { notIn: ["RESOLVED", "REJECTED"] },
            },
          }),
          this.db.departmentOfficer.count({
            where: {
              departmentId,
              isActive: true,
              officerProfile: { user: { isActive: true } },
            },
          }),
          this.db.departmentOfficer.count({
            where: {
              departmentId,
              isActive: true,
              officerProfile: { isAvailable: true, user: { isActive: true } },
            },
          }),
          this.db.complaintCategory.count({
            where: { departmentId, isActive: true },
          }),
          this.db.aIRecommendation.count({
            where: { recommendedDepartmentId: departmentId, isAccepted: null },
          }),
        ]),
      "Department"
    );

    const byStatus: Record<string, number> = {};
    for (const row of statusGroups) {
      byStatus[row.status] = row._count._all;
    }

    const byPriority: Record<string, number> = {};
    for (const row of priorityGroups) {
      byPriority[row.priority] = row._count._all;
    }

    const openComplaints =
      totalComplaints - (byStatus.RESOLVED ?? 0) - (byStatus.REJECTED ?? 0);

    return {
      department,
      totalComplaints,
      openComplaints,
      resolvedComplaints: byStatus.RESOLVED ?? 0,
      rejectedComplaints: byStatus.REJECTED ?? 0,
      overdueCount,
      byStatus,
      byPriority,
      activeOfficersCount,
      availableOfficersCount,
      activeCategoriesCount,
      pendingAiRecommendationsCount,
    };
  }

  async createCategory(input: CreateCategoryInput) {
    const parsed = createCategorySchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.complaintCategory.create({
          data: {
            ...parsed,
            defaultPriority: parsed.defaultPriority as ComplaintPriority,
          },
        }),
      "ComplaintCategory"
    );
  }

  async listCategories(departmentId?: string) {
    return executeDbOperation(
      () =>
        this.db.complaintCategory.findMany({
          where: {
            isActive: true,
            ...(departmentId ? { departmentId } : {}),
          },
          orderBy: { name: "asc" },
          include: {
            department: {
              select: { id: true, code: true, name: true },
            },
          },
        }),
      "ComplaintCategory"
    );
  }

  /**
   * Assigns an active OFFICER to an active Department, preserving historical rows,
   * preventing duplicate active mappings, and managing single-primary uniqueness atomically.
   */
  async assignOfficer(input: AssignDepartmentOfficerInput) {
    const parsed = assignDepartmentOfficerSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const department = await tx.department.findUnique({
          where: { id: parsed.departmentId },
          select: { id: true, code: true, name: true, isActive: true },
        });
        if (!department) {
          throw new NotFoundError("Department");
        }
        if (!department.isActive) {
          throw new ValidationError(
            "Cannot assign an officer to an inactive department."
          );
        }

        const officerProfile = await tx.officerProfile.findUnique({
          where: { id: parsed.officerProfileId },
          include: {
            user: {
              select: { id: true, fullName: true, role: true, isActive: true },
            },
          },
        });
        if (!officerProfile) {
          throw new NotFoundError("OfficerProfile");
        }
        if (officerProfile.user.role !== "OFFICER") {
          throw new ValidationError(
            "Only users with role OFFICER can be assigned to a department."
          );
        }
        if (!officerProfile.user.isActive) {
          throw new ValidationError(
            "Cannot assign an inactive officer to a department."
          );
        }

        const existingActive = await tx.departmentOfficer.findFirst({
          where: {
            departmentId: parsed.departmentId,
            officerProfileId: parsed.officerProfileId,
            isActive: true,
          },
        });
        if (existingActive) {
          throw new ConflictError(
            "Officer is already actively assigned to this department."
          );
        }

        if (parsed.isPrimary) {
          await tx.departmentOfficer.updateMany({
            where: {
              officerProfileId: parsed.officerProfileId,
              isActive: true,
              isPrimary: true,
            },
            data: { isPrimary: false },
          });
        }

        const created = await tx.departmentOfficer.create({
          data: {
            departmentId: parsed.departmentId,
            officerProfileId: parsed.officerProfileId,
            assignedById: parsed.assignedById,
            isPrimary: parsed.isPrimary,
            isActive: true,
            notes: parsed.notes,
          },
          include: {
            department: true,
            officerProfile: true,
          },
        });

        await this.auditService.record(
          {
            actorId: parsed.assignedById,
            action: "DEPARTMENT_OFFICER_ASSIGNED",
            entityType: "DepartmentOfficer",
            entityId: created.id,
            newData: {
              departmentId: parsed.departmentId,
              departmentCode: department.code,
              officerProfileId: parsed.officerProfileId,
              isPrimary: parsed.isPrimary,
              notes: parsed.notes,
            },
          },
          tx
        );

        return created;
      },
      this.db,
      "DepartmentOfficer"
    );
  }

  /**
   * Soft-unassigns an officer from a department without deleting assignment history.
   */
  async unassignOfficer(input: UnassignDepartmentOfficerInput) {
    const parsed = unassignDepartmentOfficerSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const existingActive = await tx.departmentOfficer.findFirst({
          where: {
            departmentId: parsed.departmentId,
            officerProfileId: parsed.officerProfileId,
            isActive: true,
          },
        });

        if (!existingActive) {
          throw new NotFoundError("Active DepartmentOfficer assignment");
        }

        const now = new Date();
        const updated = await tx.departmentOfficer.update({
          where: { id: existingActive.id },
          data: {
            isActive: false,
            unassignedAt: now,
            ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          },
          include: {
            department: true,
            officerProfile: true,
          },
        });

        await this.auditService.record(
          {
            actorId: parsed.unassignedById,
            action: "DEPARTMENT_OFFICER_UNASSIGNED",
            entityType: "DepartmentOfficer",
            entityId: existingActive.id,
            previousData: {
              isActive: true,
              isPrimary: existingActive.isPrimary,
              unassignedAt: null,
            },
            newData: {
              isActive: false,
              unassignedAt: now.toISOString(),
              notes: parsed.notes,
            },
          },
          tx
        );

        return updated;
      },
      this.db,
      "DepartmentOfficer"
    );
  }

  /**
   * Marks an existing active department membership as the officer's sole active primary department.
   */
  async setPrimaryDepartment(input: SetPrimaryDepartmentInput) {
    const parsed = setPrimaryDepartmentSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const target = await tx.departmentOfficer.findFirst({
          where: {
            departmentId: parsed.departmentId,
            officerProfileId: parsed.officerProfileId,
            isActive: true,
          },
          include: {
            department: { select: { id: true, code: true, isActive: true } },
            officerProfile: {
              include: { user: { select: { id: true, role: true, isActive: true } } },
            },
          },
        });

        if (!target) {
          throw new NotFoundError("Active DepartmentOfficer assignment");
        }
        if (!target.department.isActive) {
          throw new ValidationError("Cannot set an inactive department as primary.");
        }
        if (!target.officerProfile.user.isActive) {
          throw new ValidationError("Cannot set primary department for an inactive officer.");
        }

        await tx.departmentOfficer.updateMany({
          where: {
            officerProfileId: parsed.officerProfileId,
            isActive: true,
            isPrimary: true,
            id: { not: target.id },
          },
          data: { isPrimary: false },
        });

        const updated = await tx.departmentOfficer.update({
          where: { id: target.id },
          data: { isPrimary: true },
        });

        await this.auditService.record(
          {
            actorId: parsed.actorId,
            action: "DEPARTMENT_OFFICER_PRIMARY_UPDATED",
            entityType: "DepartmentOfficer",
            entityId: target.id,
            previousData: { isPrimary: target.isPrimary },
            newData: {
              isPrimary: true,
              departmentId: parsed.departmentId,
              officerProfileId: parsed.officerProfileId,
            },
          },
          tx
        );

        return updated;
      },
      this.db,
      "DepartmentOfficer"
    );
  }

  async listDepartmentOfficers(
    departmentId: string,
    options: { includeSensitiveContact?: boolean } = {}
  ) {
    const department = await executeDbOperation(
      () =>
        this.db.department.findUnique({
          where: { id: departmentId },
          select: { id: true },
        }),
      "Department"
    );
    if (!department) {
      throw new NotFoundError("Department");
    }

    return executeDbOperation(
      () =>
        this.db.departmentOfficer.findMany({
          where: {
            departmentId,
            isActive: true,
          },
          orderBy: [{ isPrimary: "desc" }, { assignedAt: "desc" }],
          include: {
            officerProfile: {
              select: {
                id: true,
                employeeCode: true,
                designation: true,
                jurisdictionLevel: true,
                isAvailable: true,
                user: {
                  select: {
                    id: true,
                    fullName: true,
                    isActive: true,
                    ...(options.includeSensitiveContact
                      ? { email: true, phone: true }
                      : {}),
                  },
                },
              },
            },
          },
        }),
      "DepartmentOfficer"
    );
  }

  /**
   * Explicit authorized history query returning active and historical department assignments.
   */
  async getOfficerDepartmentHistory(officerProfileId: string) {
    return executeDbOperation(
      () =>
        this.db.departmentOfficer.findMany({
          where: { officerProfileId },
          orderBy: [{ isActive: "desc" }, { assignedAt: "desc" }],
          include: {
            department: {
              select: { id: true, code: true, name: true, isActive: true },
            },
            assignedBy: {
              select: { id: true, fullName: true, role: true },
            },
          },
        }),
      "DepartmentOfficer"
    );
  }
}

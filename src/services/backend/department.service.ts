import { z } from "zod";
import type { ComplaintPriority, PrismaClient } from "@/generated/prisma/client";
import { executeDbOperation, getPrismaClient, NotFoundError } from "@/lib";

const createDepartmentSchema = z.object({
  code: z.string().trim().min(2).max(48).toUpperCase(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional(),
});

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
  isPrimary: z.boolean().default(false),
});

export type CreateDepartmentInput = z.input<typeof createDepartmentSchema>;
export type CreateCategoryInput = z.input<typeof createCategorySchema>;
export type AssignDepartmentOfficerInput = z.input<typeof assignDepartmentOfficerSchema>;

export class DepartmentService {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  async createDepartment(input: CreateDepartmentInput) {
    const parsed = createDepartmentSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.department.create({
          data: parsed,
        }),
      "Department"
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
                categories: true,
                officers: true,
                complaints: true,
              },
            },
          },
        }),
      "Department"
    );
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

  async assignOfficer(input: AssignDepartmentOfficerInput) {
    const parsed = assignDepartmentOfficerSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.departmentOfficer.create({
          data: parsed,
          include: {
            department: true,
            officerProfile: true,
          },
        }),
      "DepartmentOfficer"
    );
  }
}

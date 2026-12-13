import type { PrismaClient } from "@/generated/prisma/client";
import { ConfigurationError, executeDbOperation, getPrismaClient } from "@/lib";
import type { ComplaintPriority } from "@/types";
import type { CivicTaxonomy } from "./types";

/**
 * Loads active ComplaintCategory and Department records from PostgreSQL
 * so AI triage predictions are strictly grounded in live database taxonomy.
 */
export async function loadActiveCivicTaxonomy(
  db: PrismaClient = getPrismaClient()
): Promise<CivicTaxonomy> {
  const [categories, departments] = await executeDbOperation(
    () =>
      Promise.all([
        db.complaintCategory.findMany({
          where: { isActive: true },
          orderBy: { name: "asc" },
          select: {
            code: true,
            name: true,
            description: true,
            defaultPriority: true,
            department: {
              select: {
                code: true,
                isActive: true,
              },
            },
          },
        }),
        db.department.findMany({
          where: { isActive: true },
          orderBy: { name: "asc" },
          select: {
            code: true,
            name: true,
            description: true,
          },
        }),
      ]),
    "CivicTaxonomy"
  );

  return {
    categories: categories
      .filter((category) => category.department.isActive)
      .map((category) => ({
        code: category.code,
        name: category.name,
        description: category.description,
        departmentCode: category.department.code,
        defaultPriority: category.defaultPriority as ComplaintPriority,
      })),
    departments: departments.map((department) => ({
      code: department.code,
      name: department.name,
      description: department.description,
    })),
  };
}

/**
 * Ensures grounded taxonomy lists exist before calling an AI model.
 */
export function validateTaxonomyGrounding(taxonomy: CivicTaxonomy): void {
  if (!taxonomy.categories.length || !taxonomy.departments.length) {
    throw new ConfigurationError(
      "Active complaint categories and departments are required for grounded AI triage."
    );
  }
}

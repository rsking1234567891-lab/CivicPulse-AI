import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { executeDbOperation, getPrismaClient, NotFoundError } from "@/lib";
import { isValidIndianPinCode } from "@/utils";

const pinCodeSchema = z
  .string()
  .trim()
  .refine(isValidIndianPinCode, "Enter a valid 6-digit Indian PIN code");

export class LocationService {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  async listStates() {
    return executeDbOperation(
      () =>
        this.db.state.findMany({
          orderBy: { name: "asc" },
        }),
      "State"
    );
  }

  async listDistrictsByState(stateId: string) {
    return executeDbOperation(
      () =>
        this.db.district.findMany({
          where: { stateId },
          orderBy: { name: "asc" },
        }),
      "District"
    );
  }

  async listCitiesByDistrict(districtId: string) {
    return executeDbOperation(
      () =>
        this.db.city.findMany({
          where: { districtId },
          orderBy: { name: "asc" },
        }),
      "City"
    );
  }

  async listMunicipalitiesByDistrict(districtId: string) {
    return executeDbOperation(
      () =>
        this.db.municipality.findMany({
          where: { districtId },
          orderBy: { name: "asc" },
        }),
      "Municipality"
    );
  }

  async listWardsByMunicipality(municipalityId: string) {
    return executeDbOperation(
      () =>
        this.db.ward.findMany({
          where: { municipalityId },
          orderBy: [{ wardNumber: "asc" }, { name: "asc" }],
        }),
      "Ward"
    );
  }

  async listLocalitiesByWard(wardId: string) {
    return executeDbOperation(
      () =>
        this.db.locality.findMany({
          where: { wardId },
          orderBy: { name: "asc" },
        }),
      "Locality"
    );
  }

  async findLocalitiesByPinCode(pinCode: string) {
    const validPin = pinCodeSchema.parse(pinCode);
    return executeDbOperation(
      () =>
        this.db.locality.findMany({
          where: { pinCode: validPin },
          include: {
            ward: {
              include: {
                municipality: {
                  include: {
                    district: {
                      include: {
                        state: true,
                      },
                    },
                  },
                },
              },
            },
          },
        }),
      "Locality"
    );
  }

  async getHierarchyByWardId(wardId: string) {
    const ward = await executeDbOperation(
      () =>
        this.db.ward.findUnique({
          where: { id: wardId },
          include: {
            municipality: {
              include: {
                city: true,
                district: {
                  include: {
                    state: true,
                  },
                },
              },
            },
          },
        }),
      "Ward"
    );

    if (!ward) {
      throw new NotFoundError("Ward");
    }

    return ward;
  }
}

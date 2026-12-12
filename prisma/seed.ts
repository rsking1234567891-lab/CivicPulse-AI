import fs from "node:fs";
import path from "node:path";
import {
  AdministrativeDivisionType,
  ComplaintPriority,
  LocalBodyType,
  UserRole,
} from "../src/generated/prisma/client";
import { disconnectPrisma, getPrismaClient } from "../src/lib";

for (const envFile of [".env.local", ".env"]) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(fullPath);
  }
}

/**
 * Development-only seed script for CivicPulse AI.
 * Seeds sample departments, categories, India geographic hierarchy, and clearly marked test records.
 * Never creates real-world officials or default admin credentials.
 */
async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run development seed script in production.");
  }

  const prisma = getPrismaClient();

  console.info("Seeding CivicPulse AI development dataset...");

  // 1. Sample Departments
  const roadsDept = await prisma.department.upsert({
    where: { code: "ROAD_INFRA" },
    update: {},
    create: {
      code: "ROAD_INFRA",
      name: "Roads & Civil Infrastructure",
      description: "Road surfacing, potholes, footpaths, and stormwater drains.",
    },
  });

  const waterDept = await prisma.department.upsert({
    where: { code: "WATER_SANITATION" },
    update: {},
    create: {
      code: "WATER_SANITATION",
      name: "Water Supply & Sanitation",
      description: "Potable water pipelines, leakages, and sewerage maintenance.",
    },
  });

  const lightingDept = await prisma.department.upsert({
    where: { code: "STREET_LIGHTING" },
    update: {},
    create: {
      code: "STREET_LIGHTING",
      name: "Public Street Lighting",
      description: "LED street lights, electrical poles, and public illumination.",
    },
  });

  const wasteDept = await prisma.department.upsert({
    where: { code: "SOLID_WASTE" },
    update: {},
    create: {
      code: "SOLID_WASTE",
      name: "Solid Waste Management",
      description: "Door-to-door waste collection, public bins, and street sweeping.",
    },
  });

  // 2. Sample Complaint Categories
  const categorySeeds = [
    {
      code: "POTHOLE_REPAIR",
      name: "Pothole & Road Surface Damage",
      departmentId: roadsDept.id,
      defaultPriority: ComplaintPriority.HIGH,
      defaultSlaHours: 48,
    },
    {
      code: "WATER_LEAKAGE",
      name: "Water Pipeline Leakage",
      departmentId: waterDept.id,
      defaultPriority: ComplaintPriority.CRITICAL,
      defaultSlaHours: 24,
    },
    {
      code: "BROKEN_STREETLIGHT",
      name: "Non-Functional Streetlight",
      departmentId: lightingDept.id,
      defaultPriority: ComplaintPriority.MEDIUM,
      defaultSlaHours: 48,
    },
    {
      code: "GARBAGE_COLLECTION",
      name: "Missed Garbage Collection",
      departmentId: wasteDept.id,
      defaultPriority: ComplaintPriority.MEDIUM,
      defaultSlaHours: 24,
    },
  ];

  for (const cat of categorySeeds) {
    await prisma.complaintCategory.upsert({
      where: { code: cat.code },
      update: {},
      create: cat,
    });
  }

  // 3. Sample India Administrative Locations (Development Test Hierarchy)
  const karnataka = await prisma.state.upsert({
    where: { code: "KA" },
    update: {},
    create: {
      code: "KA",
      name: "Karnataka",
      divisionType: AdministrativeDivisionType.STATE,
    },
  });

  const maharashtra = await prisma.state.upsert({
    where: { code: "MH" },
    update: {},
    create: {
      code: "MH",
      name: "Maharashtra",
      divisionType: AdministrativeDivisionType.STATE,
    },
  });

  const bengaluruDistrict = await prisma.district.upsert({
    where: { code: "KA-BLR" },
    update: {},
    create: {
      code: "KA-BLR",
      name: "Bengaluru Urban",
      stateId: karnataka.id,
    },
  });

  await prisma.district.upsert({
    where: { code: "MH-MUM" },
    update: {},
    create: {
      code: "MH-MUM",
      name: "Mumbai Suburban",
      stateId: maharashtra.id,
    },
  });

  const bengaluruCity = await prisma.city.upsert({
    where: { code: "KA-BLR-CITY" },
    update: {},
    create: {
      code: "KA-BLR-CITY",
      name: "Bengaluru",
      districtId: bengaluruDistrict.id,
    },
  });

  const bbmpSample = await prisma.municipality.upsert({
    where: { code: "KA-BLR-MC-DEV" },
    update: {},
    create: {
      code: "KA-BLR-MC-DEV",
      name: "Bengaluru Civic Test Corporation",
      type: LocalBodyType.MUNICIPAL_CORPORATION,
      districtId: bengaluruDistrict.id,
      cityId: bengaluruCity.id,
    },
  });

  const sampleWard = await prisma.ward.upsert({
    where: {
      municipalityId_code: {
        municipalityId: bbmpSample.id,
        code: "WARD-DEV-001",
      },
    },
    update: {},
    create: {
      code: "WARD-DEV-001",
      name: "Test Ward 1 (Central)",
      wardNumber: 1,
      municipalityId: bbmpSample.id,
    },
  });

  const sampleLocality = await prisma.locality.upsert({
    where: {
      wardId_code: {
        wardId: sampleWard.id,
        code: "LOC-DEV-560001",
      },
    },
    update: {},
    create: {
      code: "LOC-DEV-560001",
      name: "MG Road Test Sector",
      pinCode: "560001",
      wardId: sampleWard.id,
    },
  });

  // 4. Clearly Identified Development Test Users (No passwords or admin credentials)
  const devCitizen = await prisma.user.upsert({
    where: { email: "dev-citizen@civicpulse.test" },
    update: {},
    create: {
      email: "dev-citizen@civicpulse.test",
      fullName: "Dev Test Citizen",
      role: UserRole.CITIZEN,
      isEmailVerified: true,
      citizenProfile: {
        create: {
          stateId: karnataka.id,
          districtId: bengaluruDistrict.id,
          cityId: bengaluruCity.id,
          municipalityId: bbmpSample.id,
          wardId: sampleWard.id,
          localityId: sampleLocality.id,
          pinCode: "560001",
        },
      },
      notificationPreference: {
        create: {
          emailEnabled: true,
          smsEnabled: false,
          inAppEnabled: true,
          pushEnabled: false,
        },
      },
    },
  });

  const devOfficer = await prisma.user.upsert({
    where: { email: "dev-officer@civicpulse.test" },
    update: {},
    create: {
      email: "dev-officer@civicpulse.test",
      fullName: "Dev Test Officer",
      role: UserRole.OFFICER,
      isEmailVerified: true,
      officerProfile: {
        create: {
          employeeCode: "DEV-EMP-001",
          designation: "Development Test Field Officer",
          jurisdictionLevel: "WARD",
          stateId: karnataka.id,
          districtId: bengaluruDistrict.id,
          cityId: bengaluruCity.id,
          municipalityId: bbmpSample.id,
          wardId: sampleWard.id,
        },
      },
      notificationPreference: {
        create: {
          emailEnabled: true,
          smsEnabled: false,
          inAppEnabled: true,
          pushEnabled: false,
        },
      },
    },
  });

  const officerProfile = await prisma.officerProfile.findUnique({
    where: { userId: devOfficer.id },
  });

  if (officerProfile) {
    await prisma.departmentOfficer.upsert({
      where: {
        departmentId_officerProfileId: {
          departmentId: roadsDept.id,
          officerProfileId: officerProfile.id,
        },
      },
      update: {},
      create: {
        departmentId: roadsDept.id,
        officerProfileId: officerProfile.id,
        isPrimary: true,
      },
    });
  }

  console.info("CivicPulse AI development seed completed.", {
    devCitizenId: devCitizen.id,
    devOfficerId: devOfficer.id,
  });
}

main()
  .catch((error) => {
    console.error("Failed to seed database:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

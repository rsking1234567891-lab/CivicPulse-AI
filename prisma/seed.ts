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

  const electricityDept = await prisma.department.upsert({
    where: { code: "ELECTRICITY_POWER" },
    update: {},
    create: {
      code: "ELECTRICITY_POWER",
      name: "Electricity & Power Distribution",
      description: "Power outages, fallen lines, transformer faults, and public feeders.",
    },
  });

  const drainageDept = await prisma.department.upsert({
    where: { code: "DRAINAGE_STORMWATER" },
    update: {},
    create: {
      code: "DRAINAGE_STORMWATER",
      name: "Stormwater & Drainage",
      description: "Clogged drains, waterlogging, manhole covers, and culverts.",
    },
  });

  const generalCivicDept = await prisma.department.upsert({
    where: { code: "GENERAL_CIVIC" },
    update: {},
    create: {
      code: "GENERAL_CIVIC",
      name: "General Civic Administration",
      description: "Cross-departmental civic grievances and public infrastructure requests.",
    },
  });

  // 2. Sample Complaint Categories (all 8 core Module 4 categories + existing aliases preserved)
  const categorySeeds = [
    {
      code: "ROAD_DAMAGE",
      name: "Road Damage",
      description: "Potholes, damaged asphalt, broken footpaths, and road cave-ins.",
      departmentId: roadsDept.id,
      defaultPriority: ComplaintPriority.HIGH,
      defaultSlaHours: 48,
    },
    {
      code: "WATER_SUPPLY",
      name: "Water Supply",
      description: "Water pipeline leakage, low pressure, or contaminated supply.",
      departmentId: waterDept.id,
      defaultPriority: ComplaintPriority.CRITICAL,
      defaultSlaHours: 24,
    },
    {
      code: "ELECTRICITY",
      name: "Electricity",
      description: "Power supply disruption, sparking poles, or exposed cables.",
      departmentId: electricityDept.id,
      defaultPriority: ComplaintPriority.CRITICAL,
      defaultSlaHours: 24,
    },
    {
      code: "GARBAGE_COLLECTION",
      name: "Garbage Collection",
      description: "Missed garbage collection, overflowing bins, or illegal dumping.",
      departmentId: wasteDept.id,
      defaultPriority: ComplaintPriority.MEDIUM,
      defaultSlaHours: 24,
    },
    {
      code: "DRAINAGE",
      name: "Drainage",
      description: "Blocked stormwater drains, sewage overflow, or missing manhole covers.",
      departmentId: drainageDept.id,
      defaultPriority: ComplaintPriority.HIGH,
      defaultSlaHours: 36,
    },
    {
      code: "STREET_LIGHTS",
      name: "Street Lights",
      description: "Non-functional street lamps, flickering poles, or dark stretches.",
      departmentId: lightingDept.id,
      defaultPriority: ComplaintPriority.MEDIUM,
      defaultSlaHours: 48,
    },
    {
      code: "PUBLIC_SANITATION",
      name: "Public Sanitation",
      description: "Public toilet hygiene, street sanitation, and vector control.",
      departmentId: waterDept.id,
      defaultPriority: ComplaintPriority.HIGH,
      defaultSlaHours: 36,
    },
    {
      code: "OTHER_PUBLIC_ISSUES",
      name: "Other Public Issues",
      description: "Other municipal or public safety issues requiring civic attention.",
      departmentId: generalCivicDept.id,
      defaultPriority: ComplaintPriority.LOW,
      defaultSlaHours: 72,
    },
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

  const mumbaiDistrict = await prisma.district.upsert({
    where: { code: "MH-MUM" },
    update: {},
    create: {
      code: "MH-MUM",
      name: "Mumbai Suburban",
      stateId: maharashtra.id,
    },
  });

  const mumbaiCity = await prisma.city.upsert({
    where: { code: "MH-MUM-CITY" },
    update: {},
    create: {
      code: "MH-MUM-CITY",
      name: "Mumbai",
      districtId: mumbaiDistrict.id,
    },
  });

  const mumbaiCorp = await prisma.municipality.upsert({
    where: { code: "MH-MUM-MC-DEV" },
    update: {},
    create: {
      code: "MH-MUM-MC-DEV",
      name: "Mumbai Civic Test Corporation",
      type: LocalBodyType.MUNICIPAL_CORPORATION,
      districtId: mumbaiDistrict.id,
      cityId: mumbaiCity.id,
    },
  });

  const mumbaiWard = await prisma.ward.upsert({
    where: {
      municipalityId_code: {
        municipalityId: mumbaiCorp.id,
        code: "WARD-MUM-001",
      },
    },
    update: {},
    create: {
      code: "WARD-MUM-001",
      name: "Andheri Test Ward",
      wardNumber: 1,
      municipalityId: mumbaiCorp.id,
    },
  });

  await prisma.locality.upsert({
    where: {
      wardId_code: {
        wardId: mumbaiWard.id,
        code: "LOC-MUM-400053",
      },
    },
    update: {},
    create: {
      code: "LOC-MUM-400053",
      name: "Andheri West Test Sector",
      pinCode: "400053",
      wardId: mumbaiWard.id,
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
    const existingMembership = await prisma.departmentOfficer.findFirst({
      where: {
        departmentId: roadsDept.id,
        officerProfileId: officerProfile.id,
        isActive: true,
      },
      select: { id: true },
    });

    if (!existingMembership) {
      await prisma.departmentOfficer.create({
        data: {
          departmentId: roadsDept.id,
          officerProfileId: officerProfile.id,
          isPrimary: true,
          isActive: true,
        },
      });
    }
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

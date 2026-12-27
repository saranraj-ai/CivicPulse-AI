import fs from "node:fs";
import path from "node:path";
import { ComplaintPriority } from "../src/generated/prisma/client";
import { disconnectPrisma, getPrismaClient } from "../src/lib";

interface CoreDepartmentSeed {
  code: string;
  name: string;
  description: string;
}

interface CoreCategorySeed {
  code: string;
  name: string;
  description: string;
  departmentCode: string;
  defaultPriority: ComplaintPriority;
  defaultSlaHours: number;
}

/**
 * Exact 7 core civic departments matching prisma/seed.ts.
 */
const CORE_DEPARTMENTS: readonly CoreDepartmentSeed[] = [
  {
    code: "ROAD_INFRA",
    name: "Roads & Civil Infrastructure",
    description: "Road surfacing, potholes, footpaths, and stormwater drains.",
  },
  {
    code: "WATER_SANITATION",
    name: "Water Supply & Sanitation",
    description: "Potable water pipelines, leakages, and sewerage maintenance.",
  },
  {
    code: "STREET_LIGHTING",
    name: "Public Street Lighting",
    description: "LED street lights, electrical poles, and public illumination.",
  },
  {
    code: "SOLID_WASTE",
    name: "Solid Waste Management",
    description: "Door-to-door waste collection, public bins, and street sweeping.",
  },
  {
    code: "ELECTRICITY_POWER",
    name: "Electricity & Power Distribution",
    description: "Power outages, fallen lines, transformer faults, and public feeders.",
  },
  {
    code: "DRAINAGE_STORMWATER",
    name: "Stormwater & Drainage",
    description: "Clogged drains, waterlogging, manhole covers, and culverts.",
  },
  {
    code: "GENERAL_CIVIC",
    name: "General Civic Administration",
    description: "Cross-departmental civic grievances and public infrastructure requests.",
  },
];

/**
 * Exact 8 canonical Module 4 complaint categories matching prisma/seed.ts
 * and src/app/api/complaints/categories/route.ts.
 */
const CORE_CATEGORIES: readonly CoreCategorySeed[] = [
  {
    code: "ROAD_DAMAGE",
    name: "Road Damage",
    description: "Potholes, damaged asphalt, broken footpaths, and road cave-ins.",
    departmentCode: "ROAD_INFRA",
    defaultPriority: ComplaintPriority.HIGH,
    defaultSlaHours: 48,
  },
  {
    code: "WATER_SUPPLY",
    name: "Water Supply",
    description: "Water pipeline leakage, low pressure, or contaminated supply.",
    departmentCode: "WATER_SANITATION",
    defaultPriority: ComplaintPriority.CRITICAL,
    defaultSlaHours: 24,
  },
  {
    code: "ELECTRICITY",
    name: "Electricity",
    description: "Power supply disruption, sparking poles, or exposed cables.",
    departmentCode: "ELECTRICITY_POWER",
    defaultPriority: ComplaintPriority.CRITICAL,
    defaultSlaHours: 24,
  },
  {
    code: "GARBAGE_COLLECTION",
    name: "Garbage Collection",
    description: "Missed garbage collection, overflowing bins, or illegal dumping.",
    departmentCode: "SOLID_WASTE",
    defaultPriority: ComplaintPriority.MEDIUM,
    defaultSlaHours: 24,
  },
  {
    code: "DRAINAGE",
    name: "Drainage",
    description: "Blocked stormwater drains, sewage overflow, or missing manhole covers.",
    departmentCode: "DRAINAGE_STORMWATER",
    defaultPriority: ComplaintPriority.HIGH,
    defaultSlaHours: 36,
  },
  {
    code: "STREET_LIGHTS",
    name: "Street Lights",
    description: "Non-functional street lamps, flickering poles, or dark stretches.",
    departmentCode: "STREET_LIGHTING",
    defaultPriority: ComplaintPriority.MEDIUM,
    defaultSlaHours: 48,
  },
  {
    code: "PUBLIC_SANITATION",
    name: "Public Sanitation",
    description: "Public toilet hygiene, street sanitation, and vector control.",
    departmentCode: "WATER_SANITATION",
    defaultPriority: ComplaintPriority.HIGH,
    defaultSlaHours: 36,
  },
  {
    code: "OTHER_PUBLIC_ISSUES",
    name: "Other Public Issues",
    description: "Other municipal or public safety issues requiring civic attention.",
    departmentCode: "GENERAL_CIVIC",
    defaultPriority: ComplaintPriority.LOW,
    defaultSlaHours: 72,
  },
];

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

function loadLocalEnvironmentFiles(): void {
  for (const envFile of [".env.local", ".env"]) {
    const fullPath = path.resolve(process.cwd(), envFile);
    if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(fullPath);
    }
  }
}

function validateTaxonomyDefinitions(): void {
  const deptCodes = new Set<string>();
  const deptNames = new Set<string>();
  for (const dept of CORE_DEPARTMENTS) {
    if (deptCodes.has(dept.code)) {
      throw new Error(`Duplicate department code in taxonomy definition: ${dept.code}`);
    }
    if (deptNames.has(dept.name.toLowerCase())) {
      throw new Error(`Duplicate department name in taxonomy definition: ${dept.name}`);
    }
    deptCodes.add(dept.code);
    deptNames.add(dept.name.toLowerCase());
  }

  const catCodes = new Set<string>();
  for (const cat of CORE_CATEGORIES) {
    if (catCodes.has(cat.code)) {
      throw new Error(`Duplicate category code in taxonomy definition: ${cat.code}`);
    }
    if (!deptCodes.has(cat.departmentCode)) {
      throw new Error(
        `Category "${cat.code}" references unknown department code "${cat.departmentCode}"`
      );
    }
    catCodes.add(cat.code);
  }
}

function validateAndGetTargetHost(): string {
  const rawUrl = process.env.DATABASE_URL?.trim();
  if (!rawUrl) {
    throw new Error("DATABASE_URL is missing. Refusing to run core taxonomy importer.");
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL. Refusing to run core taxonomy importer.");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `Unsupported DATABASE_URL protocol "${parsed.protocol}". Expected postgres: or postgresql:.`
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || LOCAL_HOSTNAMES.has(hostname)) {
    throw new Error(
      `Refusing to run against local database host "${hostname || "(empty)"}". This importer targets Prisma Cloud PostgreSQL only.`
    );
  }

  const isExpectedPrismaCloudHost =
    hostname === "db.prisma.io" || hostname.endsWith(".db.prisma.io");
  if (!isExpectedPrismaCloudHost) {
    throw new Error(
      `Refusing to run against unexpected database host "${hostname}". Expected Prisma Cloud (*.db.prisma.io).`
    );
  }

  return hostname;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const validateOnly = args.has("--validate-only");

  validateTaxonomyDefinitions();

  console.info("Core Taxonomy Definition Validated:", {
    departments: CORE_DEPARTMENTS.length,
    categories: CORE_CATEGORIES.length,
  });

  if (validateOnly) {
    console.info(
      JSON.stringify(
        {
          validateOnly: true,
          departments: CORE_DEPARTMENTS.map((d) => ({ code: d.code, name: d.name })),
          categories: CORE_CATEGORIES.map((c) => ({
            code: c.code,
            name: c.name,
            departmentCode: c.departmentCode,
            defaultPriority: c.defaultPriority,
            defaultSlaHours: c.defaultSlaHours,
          })),
        },
        null,
        2
      )
    );
    return;
  }

  loadLocalEnvironmentFiles();
  const targetHost = validateAndGetTargetHost();
  console.info("Target database host verified:", { hostname: targetHost, dryRun });

  const prisma = getPrismaClient();

  try {
    const existingDepartments = await prisma.department.findMany({
      where: {
        OR: [
          { code: { in: CORE_DEPARTMENTS.map((d) => d.code) } },
          { name: { in: CORE_DEPARTMENTS.map((d) => d.name) } },
        ],
      },
      select: { id: true, code: true, name: true },
    });

    const deptByCode = new Map(existingDepartments.map((d) => [d.code, d]));
    const deptByName = new Map(existingDepartments.map((d) => [d.name, d]));

    // Ensure no existing department holds a conflicting name under a different code
    for (const dept of CORE_DEPARTMENTS) {
      const byName = deptByName.get(dept.name);
      if (byName && byName.code !== dept.code) {
        throw new Error(
          `Department name conflict for "${dept.name}": already exists with code "${byName.code}".`
        );
      }
    }

    const existingCategories = await prisma.complaintCategory.findMany({
      where: { code: { in: CORE_CATEGORIES.map((c) => c.code) } },
      select: { id: true, code: true },
    });
    const existingCategoryCodes = new Set(existingCategories.map((c) => c.code));

    const deptSummary = {
      totalConfigured: CORE_DEPARTMENTS.length,
      inserted: 0,
      unchanged: 0,
    };
    const catSummary = {
      totalConfigured: CORE_CATEGORIES.length,
      inserted: 0,
      unchanged: 0,
    };

    const resolvedDeptIds = new Map<string, string>();

    for (const dept of CORE_DEPARTMENTS) {
      const existing = deptByCode.get(dept.code);
      if (existing) {
        resolvedDeptIds.set(dept.code, existing.id);
        deptSummary.unchanged += 1;
        continue;
      }

      deptSummary.inserted += 1;
      if (!dryRun) {
        const created = await prisma.department.upsert({
          where: { code: dept.code },
          update: {},
          create: {
            code: dept.code,
            name: dept.name,
            description: dept.description,
          },
          select: { id: true },
        });
        resolvedDeptIds.set(dept.code, created.id);
      }
    }

    for (const cat of CORE_CATEGORIES) {
      if (existingCategoryCodes.has(cat.code)) {
        catSummary.unchanged += 1;
        continue;
      }

      catSummary.inserted += 1;
      if (!dryRun) {
        const departmentId = resolvedDeptIds.get(cat.departmentCode);
        if (!departmentId) {
          throw new Error(
            `Unable to resolve department ID for category "${cat.code}" (${cat.departmentCode}).`
          );
        }

        await prisma.complaintCategory.upsert({
          where: { code: cat.code },
          update: {},
          create: {
            code: cat.code,
            name: cat.name,
            description: cat.description,
            departmentId,
            defaultPriority: cat.defaultPriority,
            defaultSlaHours: cat.defaultSlaHours,
          },
        });
      }
    }

    console.info(
      dryRun
        ? "Core Taxonomy Dry-Run Preview (no database changes made):"
        : "Core Taxonomy Import Summary:",
      JSON.stringify(
        {
          dryRun,
          targetHost,
          departments: deptSummary,
          categories: catSummary,
        },
        null,
        2
      )
    );
  } finally {
    await disconnectPrisma();
  }
}

main().catch((error) => {
  console.error("Failed to import core taxonomy:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

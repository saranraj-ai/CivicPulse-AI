import fs from "node:fs";
import path from "node:path";
import { disconnectPrisma, getPrismaClient } from "../src/lib";
import {
  DEFAULT_INDIA_LOCATIONS_PATH,
  importIndiaLocations,
  loadIndiaLocationsDataset,
  validateIndiaLocationsDataset,
} from "../src/services/backend/location-importer";

function loadLocalEnvironmentFiles(): void {
  for (const envFile of [".env.local", ".env"]) {
    const fullPath = path.resolve(process.cwd(), envFile);
    if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(fullPath);
    }
  }
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const validateOnly = args.has("--validate-only");

  const dataset = loadIndiaLocationsDataset(DEFAULT_INDIA_LOCATIONS_PATH);
  const validation = validateIndiaLocationsDataset(dataset);

  if (!validation.valid) {
    console.error("India locations dataset validation FAILED:");
    for (const err of validation.errors) {
      console.error(` - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  console.info("India Locations Dataset Validated:", {
    source: dataset.metadata.source,
    snapshotObservedOn: dataset.metadata.snapshotObservedOn,
    retrievedAt: dataset.metadata.retrievedAt,
    states: validation.statesCount,
    unionTerritories: validation.unionTerritoriesCount,
    districts: validation.districtsCount,
    cities: validation.citiesCount,
  });

  if (validateOnly) {
    return;
  }

  loadLocalEnvironmentFiles();
  const prisma = getPrismaClient();

  try {
    const report = await importIndiaLocations(prisma, {
      dataset,
      dryRun,
    });

    console.info(
      dryRun
        ? "India Locations Dry-Run Preview (no database changes made):"
        : "India Locations Import Summary:",
      JSON.stringify(
        {
          dryRun: report.dryRun,
          states: report.states,
          districts: report.districts,
          cities: report.cities,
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
  console.error("Failed to import India locations:", error);
  process.exitCode = 1;
});

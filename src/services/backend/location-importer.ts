import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type {
  AdministrativeDivisionType,
  PrismaClient,
} from "@/generated/prisma/client";

export const indiaCityDatasetSchema = z.object({
  code: z.string().trim().min(1),
  lgdCode: z.string().trim().min(1).nullable().optional(),
  name: z.string().trim().min(1),
  localBodyTypeCode: z.string().trim().min(1).nullable().optional(),
});

export const indiaDistrictDatasetSchema = z.object({
  code: z.string().trim().min(1),
  lgdCode: z.string().trim().min(1).nullable().optional(),
  name: z.string().trim().min(1),
  cities: z.array(indiaCityDatasetSchema),
});

export const indiaStateDatasetSchema = z.object({
  code: z.string().trim().min(1),
  lgdCode: z.string().trim().min(1).nullable().optional(),
  name: z.string().trim().min(1),
  divisionType: z.enum(["STATE", "UNION_TERRITORY"]),
  districts: z.array(indiaDistrictDatasetSchema).min(1),
});

export const indiaLocationsDatasetSchema = z.object({
  metadata: z.object({
    source: z.string().min(1),
    officialPortalUrl: z.string().url(),
    datasetArchiveUrl: z.string().url().optional(),
    snapshotObservedOn: z.string().min(1),
    retrievedAt: z.string().min(1),
    notes: z.string().optional(),
  }),
  states: z.array(indiaStateDatasetSchema).min(1),
});

export type IndiaLocationsDataset = z.infer<typeof indiaLocationsDatasetSchema>;
export type IndiaStateEntry = z.infer<typeof indiaStateDatasetSchema>;
export type IndiaDistrictEntry = z.infer<typeof indiaDistrictDatasetSchema>;
export type IndiaCityEntry = z.infer<typeof indiaCityDatasetSchema>;

export interface DatasetValidationSummary {
  valid: boolean;
  statesCount: number;
  unionTerritoriesCount: number;
  totalStatesAndUTs: number;
  districtsCount: number;
  districtsWithCitiesCount: number;
  citiesCount: number;
  errors: string[];
}

export interface EntityImportCounts {
  totalInDataset: number;
  inserted: number;
  updated: number;
  unchanged: number;
}

export interface LocationImportReport {
  dryRun: boolean;
  metadata: IndiaLocationsDataset["metadata"];
  validation: DatasetValidationSummary;
  states: EntityImportCounts;
  districts: EntityImportCounts;
  cities: EntityImportCounts;
}

export const DEFAULT_INDIA_LOCATIONS_PATH = path.resolve(
  process.cwd(),
  "prisma/data/india-locations.json"
);

export function loadIndiaLocationsDataset(
  filePath: string = DEFAULT_INDIA_LOCATIONS_PATH
): IndiaLocationsDataset {
  const raw = fs.readFileSync(filePath, "utf8");
  const json = JSON.parse(raw) as unknown;
  return indiaLocationsDatasetSchema.parse(json);
}

export function validateIndiaLocationsDataset(
  dataset: IndiaLocationsDataset
): DatasetValidationSummary {
  const errors: string[] = [];

  const stateCodes = new Set<string>();
  const stateNames = new Set<string>();
  const districtCodes = new Set<string>();
  const cityCodes = new Set<string>();

  let statesCount = 0;
  let unionTerritoriesCount = 0;
  let districtsCount = 0;
  let districtsWithCitiesCount = 0;
  let citiesCount = 0;

  for (const state of dataset.states) {
    if (state.divisionType === "STATE") {
      statesCount += 1;
    } else {
      unionTerritoriesCount += 1;
    }

    const stateCodeKey = state.code.toUpperCase();
    const stateNameKey = state.name.trim().toLowerCase();
    if (stateCodes.has(stateCodeKey)) {
      errors.push(`Duplicate state code: ${state.code}`);
    }
    stateCodes.add(stateCodeKey);

    if (stateNames.has(stateNameKey)) {
      errors.push(`Duplicate state name: ${state.name}`);
    }
    stateNames.add(stateNameKey);

    const districtNamesInState = new Set<string>();

    for (const district of state.districts) {
      districtsCount += 1;
      const districtCodeKey = district.code.toUpperCase();
      const districtNameKey = district.name.trim().toLowerCase();

      if (districtCodes.has(districtCodeKey)) {
        errors.push(`Duplicate district code: ${district.code}`);
      }
      districtCodes.add(districtCodeKey);

      if (districtNamesInState.has(districtNameKey)) {
        errors.push(
          `Duplicate district name "${district.name}" in state ${state.code}`
        );
      }
      districtNamesInState.add(districtNameKey);

      if (district.cities.length > 0) {
        districtsWithCitiesCount += 1;
      }

      const cityNamesInDistrict = new Set<string>();
      for (const city of district.cities) {
        citiesCount += 1;
        const cityCodeKey = city.code.toUpperCase();
        const cityNameKey = city.name.trim().toLowerCase();

        if (cityCodes.has(cityCodeKey)) {
          errors.push(`Duplicate city code: ${city.code}`);
        }
        cityCodes.add(cityCodeKey);

        if (cityNamesInDistrict.has(cityNameKey)) {
          errors.push(
            `Duplicate city name "${city.name}" in district ${district.code}`
          );
        }
        cityNamesInDistrict.add(cityNameKey);
      }
    }
  }

  if (statesCount !== 28) {
    errors.push(`Expected 28 Indian States, found ${statesCount}`);
  }
  if (unionTerritoriesCount !== 8) {
    errors.push(`Expected 8 Union Territories, found ${unionTerritoriesCount}`);
  }

  const requiredCodes = [
    { kind: "state", code: "KA" },
    { kind: "state", code: "MH" },
    { kind: "district", code: "KA-BLR" },
    { kind: "district", code: "MH-MUM" },
    { kind: "city", code: "KA-BLR-CITY" },
    { kind: "city", code: "MH-MUM-CITY" },
  ];

  for (const req of requiredCodes) {
    const key = req.code.toUpperCase();
    if (req.kind === "state" && !stateCodes.has(key)) {
      errors.push(`Missing preserved state code: ${req.code}`);
    }
    if (req.kind === "district" && !districtCodes.has(key)) {
      errors.push(`Missing preserved district code: ${req.code}`);
    }
    if (req.kind === "city" && !cityCodes.has(key)) {
      errors.push(`Missing preserved city code: ${req.code}`);
    }
  }

  return {
    valid: errors.length === 0,
    statesCount,
    unionTerritoriesCount,
    totalStatesAndUTs: dataset.states.length,
    districtsCount,
    districtsWithCitiesCount,
    citiesCount,
    errors,
  };
}

/**
 * Idempotently imports all Indian States, Union Territories, Districts, and Cities/Towns.
 * Preserves existing records and foreign-key relationships; never deletes locations or modifies users/complaints.
 */
export async function importIndiaLocations(
  prisma: PrismaClient,
  options: {
    dataset?: IndiaLocationsDataset;
    filePath?: string;
    dryRun?: boolean;
  } = {}
): Promise<LocationImportReport> {
  const dataset =
    options.dataset ?? loadIndiaLocationsDataset(options.filePath);
  const validation = validateIndiaLocationsDataset(dataset);

  if (!validation.valid) {
    throw new Error(
      `Invalid India locations dataset:\n- ${validation.errors.join("\n- ")}`
    );
  }

  const dryRun = options.dryRun === true;

  const existingStates = await prisma.state.findMany({
    select: { id: true, code: true, name: true, divisionType: true },
  });
  const stateByCode = new Map(existingStates.map((s) => [s.code, s]));
  const stateByName = new Map(
    existingStates.map((s) => [s.name.trim().toLowerCase(), s])
  );

  const stateCounts: EntityImportCounts = {
    totalInDataset: dataset.states.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
  };
  const districtCounts: EntityImportCounts = {
    totalInDataset: validation.districtsCount,
    inserted: 0,
    updated: 0,
    unchanged: 0,
  };
  const cityCounts: EntityImportCounts = {
    totalInDataset: validation.citiesCount,
    inserted: 0,
    updated: 0,
    unchanged: 0,
  };

  // Resolve States (preserving existing IDs & codes on match)
  const resolvedStateIdByCode = new Map<string, string>();
  const statesToCreate: Array<{
    code: string;
    name: string;
    divisionType: AdministrativeDivisionType;
  }> = [];

  for (const state of dataset.states) {
    const matched =
      stateByCode.get(state.code) ??
      stateByName.get(state.name.trim().toLowerCase());

    if (matched) {
      resolvedStateIdByCode.set(state.code, matched.id);
      if (matched.divisionType !== state.divisionType) {
        stateCounts.updated += 1;
        if (!dryRun) {
          await prisma.state.update({
            where: { id: matched.id },
            data: { divisionType: state.divisionType },
          });
        }
      } else {
        stateCounts.unchanged += 1;
      }
    } else {
      stateCounts.inserted += 1;
      statesToCreate.push({
        code: state.code,
        name: state.name,
        divisionType: state.divisionType,
      });
    }
  }

  if (!dryRun && statesToCreate.length > 0) {
    await prisma.state.createMany({
      data: statesToCreate,
      skipDuplicates: true,
    });
    const createdStates = await prisma.state.findMany({
      where: { code: { in: statesToCreate.map((s) => s.code) } },
      select: { id: true, code: true },
    });
    for (const s of createdStates) {
      resolvedStateIdByCode.set(s.code, s.id);
    }
  }

  // Preload existing Districts and Cities once for fast, FK-safe lookup
  const existingDistricts = await prisma.district.findMany({
    select: { id: true, code: true, name: true, stateId: true },
  });
  const districtByCode = new Map(existingDistricts.map((d) => [d.code, d]));
  const districtByStateAndName = new Map(
    existingDistricts.map((d) => [
      `${d.stateId}::${d.name.trim().toLowerCase()}`,
      d,
    ])
  );

  const resolvedDistrictIdByCode = new Map<string, string>();
  const districtsToCreate: Array<{
    code: string;
    name: string;
    stateId: string;
  }> = [];

  for (const state of dataset.states) {
    const resolvedStateId = resolvedStateIdByCode.get(state.code);

    for (const district of state.districts) {
      const matched =
        districtByCode.get(district.code) ??
        (resolvedStateId
          ? districtByStateAndName.get(
              `${resolvedStateId}::${district.name.trim().toLowerCase()}`
            )
          : undefined);

      if (matched) {
        resolvedDistrictIdByCode.set(district.code, matched.id);
        districtCounts.unchanged += 1;
      } else {
        districtCounts.inserted += 1;
        if (resolvedStateId) {
          districtsToCreate.push({
            code: district.code,
            name: district.name,
            stateId: resolvedStateId,
          });
        }
      }
    }
  }

  if (!dryRun && districtsToCreate.length > 0) {
    const chunkSize = 250;
    for (let i = 0; i < districtsToCreate.length; i += chunkSize) {
      const chunk = districtsToCreate.slice(i, i + chunkSize);
      await prisma.district.createMany({
        data: chunk,
        skipDuplicates: true,
      });
    }
    const createdDistricts = await prisma.district.findMany({
      where: { code: { in: districtsToCreate.map((d) => d.code) } },
      select: { id: true, code: true },
    });
    for (const d of createdDistricts) {
      resolvedDistrictIdByCode.set(d.code, d.id);
    }
  }

  // Preload existing Cities once
  const existingCities = await prisma.city.findMany({
    select: { id: true, code: true, name: true, districtId: true },
  });
  const cityByCode = new Map(existingCities.map((c) => [c.code, c]));
  const cityByDistrictAndName = new Map(
    existingCities.map((c) => [
      `${c.districtId}::${c.name.trim().toLowerCase()}`,
      c,
    ])
  );

  const citiesToCreate: Array<{
    code: string;
    name: string;
    districtId: string;
  }> = [];

  for (const state of dataset.states) {
    for (const district of state.districts) {
      const resolvedDistrictId = resolvedDistrictIdByCode.get(district.code);

      for (const city of district.cities) {
        const matched =
          cityByCode.get(city.code) ??
          (resolvedDistrictId
            ? cityByDistrictAndName.get(
                `${resolvedDistrictId}::${city.name.trim().toLowerCase()}`
              )
            : undefined);

        if (matched) {
          cityCounts.unchanged += 1;
        } else {
          cityCounts.inserted += 1;
          if (resolvedDistrictId) {
            citiesToCreate.push({
              code: city.code,
              name: city.name,
              districtId: resolvedDistrictId,
            });
          }
        }
      }
    }
  }

  if (!dryRun && citiesToCreate.length > 0) {
    const chunkSize = 500;
    for (let i = 0; i < citiesToCreate.length; i += chunkSize) {
      const chunk = citiesToCreate.slice(i, i + chunkSize);
      await prisma.city.createMany({
        data: chunk,
        skipDuplicates: true,
      });
    }
  }

  return {
    dryRun,
    metadata: dataset.metadata,
    validation,
    states: stateCounts,
    districts: districtCounts,
    cities: cityCounts,
  };
}

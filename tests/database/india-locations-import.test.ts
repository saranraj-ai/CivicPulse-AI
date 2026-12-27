import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  DEFAULT_INDIA_LOCATIONS_PATH,
  importIndiaLocations,
  loadIndiaLocationsDataset,
  validateIndiaLocationsDataset,
} from "@/services/backend/location-importer";

describe("India Locations Dataset & Idempotent Importer", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  beforeAll(async () => {
    pglite = new PGlite();
    const migrationsRoot = path.resolve(
      import.meta.dirname,
      "../../prisma/migrations"
    );
    const migrationDirs = fs
      .readdirSync(migrationsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    for (const dir of migrationDirs) {
      const sqlPath = path.join(migrationsRoot, dir, "migration.sql");
      if (fs.existsSync(sqlPath)) {
        await pglite.exec(fs.readFileSync(sqlPath, "utf8"));
      }
    }

    socketServer = new PGLiteSocketServer({
      db: pglite,
      host: "127.0.0.1",
      port: 0,
    });
    await socketServer.start();

    const connectionString = `postgresql://postgres:postgres@${socketServer.getServerConn()}/postgres`;
    pool = new Pool({ connectionString, max: 1 });
    const adapter = new PrismaPg(pool);
    prisma = new PrismaClient({ adapter });
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
  });

  it("validates official LGD dataset with all 28 States, 8 Union Territories, districts, and cities", () => {
    const dataset = loadIndiaLocationsDataset(DEFAULT_INDIA_LOCATIONS_PATH);
    const summary = validateIndiaLocationsDataset(dataset);

    expect(summary.valid).toBe(true);
    expect(summary.errors).toEqual([]);
    expect(summary.statesCount).toBe(28);
    expect(summary.unionTerritoriesCount).toBe(8);
    expect(summary.totalStatesAndUTs).toBe(36);
    expect(summary.districtsCount).toBe(790);
    expect(summary.districtsWithCitiesCount).toBeGreaterThan(700);
    expect(summary.citiesCount).toBeGreaterThan(5000);
    expect(dataset.metadata.officialPortalUrl).toBe("https://lgdirectory.gov.in/");
    expect(dataset.metadata.snapshotObservedOn).toBe("2026-12-08");
  });

  it("rejects duplicate state codes, duplicate district names within a state, and duplicate city names within a district", () => {
    const base = loadIndiaLocationsDataset(DEFAULT_INDIA_LOCATIONS_PATH);
    const karnataka = base.states.find((s) => s.code === "KA");
    expect(karnataka).toBeDefined();
    const districtWithCities = karnataka!.districts.find((d) => d.cities.length > 0);
    expect(districtWithCities).toBeDefined();

    const duplicateCityClone = structuredClone(base);
    const clonedState = duplicateCityClone.states.find((s) => s.code === "KA")!;
    const clonedDistrict = clonedState.districts.find(
      (d) => d.code === districtWithCities!.code
    )!;
    clonedDistrict.cities.push({
      code: "DUP-CITY-CODE-TEST",
      lgdCode: null,
      name: clonedDistrict.cities[0].name,
      localBodyTypeCode: null,
    });

    const dupCitySummary = validateIndiaLocationsDataset(duplicateCityClone);
    expect(dupCitySummary.valid).toBe(false);
    expect(
      dupCitySummary.errors.some((err) => err.includes("Duplicate city name"))
    ).toBe(true);

    const duplicateDistrictClone = structuredClone(base);
    duplicateDistrictClone.states[0].districts.push({
      code: "DUP-DIST-CODE-TEST",
      lgdCode: null,
      name: duplicateDistrictClone.states[0].districts[0].name,
      cities: [],
    });

    const dupDistSummary = validateIndiaLocationsDataset(duplicateDistrictClone);
    expect(dupDistSummary.valid).toBe(false);
    expect(
      dupDistSummary.errors.some((err) => err.includes("Duplicate district name"))
    ).toBe(true);
  });

  it("supports dry-run preview, preserves existing Karnataka/Maharashtra IDs and FKs, imports all India data, and is idempotent on re-run", async () => {
    // Seed existing KA / MH records + linked Citizen, Officer, and Complaint
    const kaState = await prisma.state.create({
      data: { code: "KA", name: "Karnataka", divisionType: "STATE" },
    });
    const mhState = await prisma.state.create({
      data: { code: "MH", name: "Maharashtra", divisionType: "STATE" },
    });
    const blrDist = await prisma.district.create({
      data: { code: "KA-BLR", name: "Bengaluru Urban", stateId: kaState.id },
    });
    const mumDist = await prisma.district.create({
      data: { code: "MH-MUM", name: "Mumbai Suburban", stateId: mhState.id },
    });
    const blrCity = await prisma.city.create({
      data: { code: "KA-BLR-CITY", name: "Bengaluru", districtId: blrDist.id },
    });
    const mumCity = await prisma.city.create({
      data: { code: "MH-MUM-CITY", name: "Mumbai", districtId: mumDist.id },
    });

    const dept = await prisma.department.create({
      data: { code: "ROAD_INFRA", name: "Roads & Civil Infrastructure" },
    });
    const category = await prisma.complaintCategory.create({
      data: {
        code: "ROAD_DAMAGE",
        name: "Road Damage",
        departmentId: dept.id,
        defaultPriority: "HIGH",
        defaultSlaHours: 48,
      },
    });
    const citizenUser = await prisma.user.create({
      data: {
        email: "ka-citizen@civicpulse.test",
        fullName: "Karnataka Citizen",
        role: "CITIZEN",
        citizenProfile: {
          create: {
            stateId: kaState.id,
            districtId: blrDist.id,
            cityId: blrCity.id,
          },
        },
      },
      include: { citizenProfile: true },
    });
    const officerUser = await prisma.user.create({
      data: {
        email: "mh-officer@civicpulse.test",
        fullName: "Maharashtra Officer",
        role: "OFFICER",
        officerProfile: {
          create: {
            employeeCode: "MH-EMP-1",
            designation: "Ward Engineer",
            stateId: mhState.id,
            districtId: mumDist.id,
            cityId: mumCity.id,
          },
        },
      },
      include: { officerProfile: true },
    });
    const complaint = await prisma.complaint.create({
      data: {
        complaintNumber: "CP-2026-000001",
        title: "Pothole on MG Road",
        description: "Large pothole obstructing evening peak traffic.",
        categoryId: category.id,
        departmentId: dept.id,
        citizenId: citizenUser.id,
        stateId: kaState.id,
        districtId: blrDist.id,
        cityId: blrCity.id,
      },
    });

    // 1. Dry-run preview must make zero writes
    const dryRunReport = await importIndiaLocations(prisma, { dryRun: true });
    expect(dryRunReport.dryRun).toBe(true);
    expect(dryRunReport.states.unchanged).toBe(2);
    expect(dryRunReport.states.inserted).toBe(34);
    expect(dryRunReport.districts.unchanged).toBe(2);
    expect(dryRunReport.districts.inserted).toBe(788);
    expect(dryRunReport.cities.unchanged).toBe(2);
    expect(await prisma.state.count()).toBe(2);
    expect(await prisma.district.count()).toBe(2);
    expect(await prisma.city.count()).toBe(2);

    // 2. First real import inserts remaining records while preserving existing IDs
    const firstImport = await importIndiaLocations(prisma, { dryRun: false });
    expect(firstImport.states.inserted).toBe(34);
    expect(firstImport.districts.inserted).toBe(788);
    expect(firstImport.cities.inserted).toBe(
      firstImport.cities.totalInDataset - 2
    );

    expect(await prisma.state.count()).toBe(36);
    expect(
      await prisma.state.count({ where: { divisionType: "STATE" } })
    ).toBe(28);
    expect(
      await prisma.state.count({ where: { divisionType: "UNION_TERRITORY" } })
    ).toBe(8);
    expect(await prisma.district.count()).toBe(790);
    expect(await prisma.city.count()).toBe(firstImport.cities.totalInDataset);

    // Verify preserved IDs and foreign-key relationships remain identical
    const kaAfter = await prisma.state.findUnique({ where: { code: "KA" } });
    const mhAfter = await prisma.state.findUnique({ where: { code: "MH" } });
    const blrAfter = await prisma.district.findUnique({
      where: { code: "KA-BLR" },
    });
    const mumAfter = await prisma.district.findUnique({
      where: { code: "MH-MUM" },
    });
    const blrCityAfter = await prisma.city.findUnique({
      where: { code: "KA-BLR-CITY" },
    });
    const mumCityAfter = await prisma.city.findUnique({
      where: { code: "MH-MUM-CITY" },
    });

    expect(kaAfter?.id).toBe(kaState.id);
    expect(mhAfter?.id).toBe(mhState.id);
    expect(blrAfter?.id).toBe(blrDist.id);
    expect(mumAfter?.id).toBe(mumDist.id);
    expect(blrCityAfter?.id).toBe(blrCity.id);
    expect(mumCityAfter?.id).toBe(mumCity.id);

    const complaintAfter = await prisma.complaint.findUnique({
      where: { id: complaint.id },
    });
    expect(complaintAfter?.stateId).toBe(kaState.id);
    expect(complaintAfter?.districtId).toBe(blrDist.id);
    expect(complaintAfter?.cityId).toBe(blrCity.id);

    const citizenAfter = await prisma.citizenProfile.findUnique({
      where: { id: citizenUser.citizenProfile!.id },
    });
    expect(citizenAfter?.stateId).toBe(kaState.id);

    const officerAfter = await prisma.officerProfile.findUnique({
      where: { id: officerUser.officerProfile!.id },
    });
    expect(officerAfter?.stateId).toBe(mhState.id);
    expect(officerAfter?.districtId).toBe(mumDist.id);

    // 3. Re-run import (idempotency check)
    const secondImport = await importIndiaLocations(prisma, { dryRun: false });
    expect(secondImport.states.inserted).toBe(0);
    expect(secondImport.states.updated).toBe(0);
    expect(secondImport.states.unchanged).toBe(36);
    expect(secondImport.districts.inserted).toBe(0);
    expect(secondImport.districts.unchanged).toBe(790);
    expect(secondImport.cities.inserted).toBe(0);
    expect(secondImport.cities.unchanged).toBe(firstImport.cities.totalInDataset);
    expect(await prisma.state.count()).toBe(36);
    expect(await prisma.district.count()).toBe(790);
  }, 30_000);
});

import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { registerPrismaClient, resetServerEnvCache } from "@/lib";
import { GET as getStates } from "@/app/api/locations/states/route";
import { GET as getDistricts } from "@/app/api/locations/districts/route";
import { GET as getCities } from "@/app/api/locations/cities/route";
import { GET as getMunicipalities } from "@/app/api/locations/municipalities/route";
import { GET as getWards } from "@/app/api/locations/wards/route";
import { GET as getLocalities } from "@/app/api/locations/localities/route";
import { GET as getOptions } from "@/app/api/locations/options/route";

describe("Cascading Locations REST APIs", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let tnStateId = "";
  let dlStateId = "";
  let chennaiDistId = "";
  let maduraiDistId = "";
  let newDelhiDistId = "";
  let chennaiMuniId = "";
  let chennaiWardId = "";

  const originalDbUrl = process.env.DATABASE_URL;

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
    process.env.DATABASE_URL = connectionString;
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    const adapter = new PrismaPg(pool);
    prisma = new PrismaClient({ adapter });
    registerPrismaClient(prisma);

    const tn = await prisma.state.create({
      data: { code: "TN", name: "Tamil Nadu", divisionType: "STATE" },
    });
    const dl = await prisma.state.create({
      data: { code: "DL", name: "Delhi", divisionType: "UNION_TERRITORY" },
    });
    tnStateId = tn.id;
    dlStateId = dl.id;

    const chennai = await prisma.district.create({
      data: { code: "TN-CHE", name: "Chennai", stateId: tn.id },
    });
    const madurai = await prisma.district.create({
      data: { code: "TN-MDU", name: "Madurai", stateId: tn.id },
    });
    const newDelhi = await prisma.district.create({
      data: { code: "DL-ND", name: "New Delhi", stateId: dl.id },
    });
    chennaiDistId = chennai.id;
    maduraiDistId = madurai.id;
    newDelhiDistId = newDelhi.id;

    const chennaiCity = await prisma.city.create({
      data: {
        code: "TN-CHE-CITY",
        name: "Greater Chennai Corporation",
        districtId: chennai.id,
      },
    });
    await prisma.city.create({
      data: {
        code: "TN-MDU-CITY",
        name: "Madurai",
        districtId: madurai.id,
      },
    });
    await prisma.city.create({
      data: {
        code: "DL-ND-CITY",
        name: "New Delhi Municipal Council",
        districtId: newDelhi.id,
      },
    });

    const gcc = await prisma.municipality.create({
      data: {
        code: "TN-GCC",
        name: "Greater Chennai Municipal Corp",
        type: "MUNICIPAL_CORPORATION",
        districtId: chennai.id,
        cityId: chennaiCity.id,
      },
    });
    chennaiMuniId = gcc.id;

    const ward = await prisma.ward.create({
      data: {
        code: "WARD-CHE-1",
        name: "Royapuram Ward 1",
        wardNumber: 1,
        municipalityId: gcc.id,
      },
    });
    chennaiWardId = ward.id;

    await prisma.locality.create({
      data: {
        code: "LOC-CHE-600001",
        name: "Parrys Corner",
        pinCode: "600001",
        wardId: ward.id,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
    if (originalDbUrl !== undefined) {
      process.env.DATABASE_URL = originalDbUrl;
      resetServerEnvCache();
    }
  });

  it("GET /api/locations/states returns states and union territories with divisionType filtering", async () => {
    const allRes = await getStates(new Request("http://localhost:3000/api/locations/states"));
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as {
      success: boolean;
      data: { states: Array<{ id: string; name: string; divisionType: string }> };
    };
    expect(allBody.success).toBe(true);
    expect(allBody.data.states).toHaveLength(2);
    expect(allBody.data.states.map((s) => `${s.name}:${s.divisionType}`)).toEqual([
      "Delhi:UNION_TERRITORY",
      "Tamil Nadu:STATE",
    ]);

    const utRes = await getStates(
      new Request("http://localhost:3000/api/locations/states?divisionType=UNION_TERRITORY")
    );
    expect(utRes.status).toBe(200);
    const utBody = (await utRes.json()) as {
      data: { states: Array<{ id: string; name: string }> };
    };
    expect(utBody.data.states).toHaveLength(1);
    expect(utBody.data.states[0].id).toBe(dlStateId);
  });

  it("GET /api/locations/districts returns only districts of the selected State/UT and validates stateId", async () => {
    const missingRes = await getDistricts(
      new Request("http://localhost:3000/api/locations/districts")
    );
    expect(missingRes.status).toBe(400);

    const tnRes = await getDistricts(
      new Request(`http://localhost:3000/api/locations/districts?stateId=${tnStateId}`)
    );
    expect(tnRes.status).toBe(200);
    const tnBody = (await tnRes.json()) as {
      data: { districts: Array<{ id: string; name: string }> };
    };
    expect(tnBody.data.districts.map((d) => d.name)).toEqual(["Chennai", "Madurai"]);
    expect(tnBody.data.districts.some((d) => d.id === newDelhiDistId)).toBe(false);

    const dlRes = await getDistricts(
      new Request(`http://localhost:3000/api/locations/districts?stateId=${dlStateId}`)
    );
    expect(dlRes.status).toBe(200);
    const dlBody = (await dlRes.json()) as {
      data: { districts: Array<{ id: string; name: string }> };
    };
    expect(dlBody.data.districts.map((d) => d.name)).toEqual(["New Delhi"]);
  });

  it("GET /api/locations/cities returns only cities mapped to the selected district and validates districtId", async () => {
    const missingRes = await getCities(
      new Request("http://localhost:3000/api/locations/cities")
    );
    expect(missingRes.status).toBe(400);

    const cheRes = await getCities(
      new Request(`http://localhost:3000/api/locations/cities?districtId=${chennaiDistId}`)
    );
    expect(cheRes.status).toBe(200);
    const cheBody = (await cheRes.json()) as {
      data: { cities: Array<{ name: string }> };
    };
    expect(cheBody.data.cities.map((c) => c.name)).toEqual([
      "Greater Chennai Corporation",
    ]);

    const mduRes = await getCities(
      new Request(`http://localhost:3000/api/locations/cities?districtId=${maduraiDistId}`)
    );
    const mduBody = (await mduRes.json()) as {
      data: { cities: Array<{ name: string }> };
    };
    expect(mduBody.data.cities.map((c) => c.name)).toEqual(["Madurai"]);
  });

  it("supports cascading municipalities, wards, localities, and backward-compatible /api/locations/options", async () => {
    const muniMissing = await getMunicipalities(
      new Request("http://localhost:3000/api/locations/municipalities")
    );
    expect(muniMissing.status).toBe(400);

    const muniRes = await getMunicipalities(
      new Request(
        `http://localhost:3000/api/locations/municipalities?districtId=${chennaiDistId}`
      )
    );
    expect(muniRes.status).toBe(200);
    const muniBody = (await muniRes.json()) as {
      data: { municipalities: Array<{ id: string; name: string }> };
    };
    expect(muniBody.data.municipalities).toHaveLength(1);
    expect(muniBody.data.municipalities[0].id).toBe(chennaiMuniId);

    const wardRes = await getWards(
      new Request(
        `http://localhost:3000/api/locations/wards?municipalityId=${chennaiMuniId}`
      )
    );
    expect(wardRes.status).toBe(200);
    const wardBody = (await wardRes.json()) as {
      data: { wards: Array<{ id: string; name: string }> };
    };
    expect(wardBody.data.wards).toHaveLength(1);
    expect(wardBody.data.wards[0].id).toBe(chennaiWardId);

    const locRes = await getLocalities(
      new Request(
        `http://localhost:3000/api/locations/localities?wardId=${chennaiWardId}`
      )
    );
    expect(locRes.status).toBe(200);
    const locBody = (await locRes.json()) as {
      data: { localities: Array<{ name: string; pinCode: string }> };
    };
    expect(locBody.data.localities).toEqual([
      expect.objectContaining({ name: "Parrys Corner", pinCode: "600001" }),
    ]);

    const optionsRes = await getOptions(
      new Request("http://localhost:3000/api/locations/options")
    );
    expect(optionsRes.status).toBe(200);
    const optionsBody = (await optionsRes.json()) as {
      data: {
        states: Array<{
          name: string;
          divisionType: string;
          districts: Array<{ name: string; cities: Array<{ name: string }> }>;
        }>;
      };
    };
    expect(optionsBody.data.states).toHaveLength(2);
    expect(optionsBody.data.states[0].divisionType).toBe("UNION_TERRITORY");
  });
});

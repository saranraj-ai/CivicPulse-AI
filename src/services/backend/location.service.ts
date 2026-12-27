import { z } from "zod";
import type {
  AdministrativeDivisionType,
  PrismaClient,
} from "@/generated/prisma/client";
import { executeDbOperation, getPrismaClient, NotFoundError } from "@/lib";
import { isValidIndianPinCode } from "@/utils";

const pinCodeSchema = z
  .string()
  .trim()
  .refine(isValidIndianPinCode, "Enter a valid 6-digit Indian PIN code");

const divisionTypeSchema = z.enum(["STATE", "UNION_TERRITORY"]);
const nonEmptyIdSchema = z.string().trim().min(1, "Location identifier is required");

export class LocationService {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  async listStates(divisionType?: AdministrativeDivisionType) {
    const parsedType =
      divisionType !== undefined ? divisionTypeSchema.parse(divisionType) : undefined;
    return executeDbOperation(
      () =>
        this.db.state.findMany({
          ...(parsedType ? { where: { divisionType: parsedType } } : {}),
          orderBy: { name: "asc" },
        }),
      "State"
    );
  }

  async listDistrictsByState(stateId: string) {
    const validStateId = nonEmptyIdSchema.parse(stateId);
    return executeDbOperation(
      () =>
        this.db.district.findMany({
          where: { stateId: validStateId },
          orderBy: { name: "asc" },
        }),
      "District"
    );
  }

  async listCitiesByDistrict(districtId: string) {
    const validDistrictId = nonEmptyIdSchema.parse(districtId);
    return executeDbOperation(
      () =>
        this.db.city.findMany({
          where: { districtId: validDistrictId },
          orderBy: { name: "asc" },
        }),
      "City"
    );
  }

  async listMunicipalitiesByDistrict(districtId: string) {
    const validDistrictId = nonEmptyIdSchema.parse(districtId);
    return executeDbOperation(
      () =>
        this.db.municipality.findMany({
          where: { districtId: validDistrictId },
          orderBy: { name: "asc" },
        }),
      "Municipality"
    );
  }

  async listWardsByMunicipality(municipalityId: string) {
    const validMunicipalityId = nonEmptyIdSchema.parse(municipalityId);
    return executeDbOperation(
      () =>
        this.db.ward.findMany({
          where: { municipalityId: validMunicipalityId },
          orderBy: [{ wardNumber: "asc" }, { name: "asc" }],
        }),
      "Ward"
    );
  }

  async listLocalitiesByWard(wardId: string) {
    const validWardId = nonEmptyIdSchema.parse(wardId);
    return executeDbOperation(
      () =>
        this.db.locality.findMany({
          where: { wardId: validWardId },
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

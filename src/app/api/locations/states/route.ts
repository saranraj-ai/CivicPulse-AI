import { NextResponse } from "next/server";
import type { AdministrativeDivisionType } from "@/generated/prisma/client";
import { getRequiredQueryParam, handleLocationListRequest } from "@/lib/location-api";
import { LocationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  return handleLocationListRequest(request, async (searchParams) => {
    const rawType = searchParams.get("divisionType");
    const divisionType =
      rawType !== null && rawType.trim().length > 0
        ? (getRequiredQueryParam(searchParams, "divisionType") as AdministrativeDivisionType)
        : undefined;

    const service = new LocationService();
    const rows = await service.listStates(divisionType);

    return {
      states: rows.map((state) => ({
        id: state.id,
        code: state.code,
        name: state.name,
        divisionType: state.divisionType,
      })),
    };
  });
}

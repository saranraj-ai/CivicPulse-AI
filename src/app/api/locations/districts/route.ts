import { NextResponse } from "next/server";
import { getRequiredQueryParam, handleLocationListRequest } from "@/lib/location-api";
import { LocationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  return handleLocationListRequest(request, async (searchParams) => {
    const stateId = getRequiredQueryParam(searchParams, "stateId");
    const service = new LocationService();
    const rows = await service.listDistrictsByState(stateId);

    return {
      stateId,
      districts: rows.map((district) => ({
        id: district.id,
        code: district.code,
        name: district.name,
      })),
    };
  });
}

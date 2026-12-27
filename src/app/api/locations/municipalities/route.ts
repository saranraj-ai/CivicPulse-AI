import { NextResponse } from "next/server";
import { getRequiredQueryParam, handleLocationListRequest } from "@/lib/location-api";
import { LocationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  return handleLocationListRequest(request, async (searchParams) => {
    const districtId = getRequiredQueryParam(searchParams, "districtId");
    const service = new LocationService();
    const rows = await service.listMunicipalitiesByDistrict(districtId);

    return {
      districtId,
      municipalities: rows.map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        type: m.type,
        cityId: m.cityId,
      })),
    };
  });
}

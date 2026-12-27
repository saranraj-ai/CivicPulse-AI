import { NextResponse } from "next/server";
import { getRequiredQueryParam, handleLocationListRequest } from "@/lib/location-api";
import { LocationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  return handleLocationListRequest(request, async (searchParams) => {
    const districtId = getRequiredQueryParam(searchParams, "districtId");
    const service = new LocationService();
    const rows = await service.listCitiesByDistrict(districtId);

    return {
      districtId,
      cities: rows.map((city) => ({
        id: city.id,
        code: city.code,
        name: city.name,
      })),
    };
  });
}

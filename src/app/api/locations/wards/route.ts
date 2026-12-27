import { NextResponse } from "next/server";
import { getRequiredQueryParam, handleLocationListRequest } from "@/lib/location-api";
import { LocationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  return handleLocationListRequest(request, async (searchParams) => {
    const municipalityId = getRequiredQueryParam(searchParams, "municipalityId");
    const service = new LocationService();
    const rows = await service.listWardsByMunicipality(municipalityId);

    return {
      municipalityId,
      wards: rows.map((ward) => ({
        id: ward.id,
        code: ward.code,
        name: ward.name,
        wardNumber: ward.wardNumber,
      })),
    };
  });
}

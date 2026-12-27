import { NextResponse } from "next/server";
import { getRequiredQueryParam, handleLocationListRequest } from "@/lib/location-api";
import { LocationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  return handleLocationListRequest(request, async (searchParams) => {
    const wardId = getRequiredQueryParam(searchParams, "wardId");
    const service = new LocationService();
    const rows = await service.listLocalitiesByWard(wardId);

    return {
      wardId,
      localities: rows.map((locality) => ({
        id: locality.id,
        code: locality.code,
        name: locality.name,
        pinCode: locality.pinCode,
      })),
    };
  });
}

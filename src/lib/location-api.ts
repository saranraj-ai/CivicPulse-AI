import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib";
import { extractRequestMeta } from "@/lib/auth";

const requiredParamSchema = (paramName: string) =>
  z.string().trim().min(1, `${paramName} query parameter is required`);

/**
 * Shared handler wrapper for cascading location GET endpoints.
 */
export async function handleLocationListRequest<T>(
  request: Request,
  buildData: (searchParams: URLSearchParams) => Promise<T>
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const { searchParams } = new URL(request.url);
    const data = await buildData(searchParams);

    return NextResponse.json(
      {
        success: true,
        data,
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      {
        status: 200,
        headers: {
          "X-Request-Id": meta.requestId,
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}

export function getRequiredQueryParam(
  searchParams: URLSearchParams,
  name: string
): string {
  return requiredParamSchema(name).parse(searchParams.get(name) ?? "");
}

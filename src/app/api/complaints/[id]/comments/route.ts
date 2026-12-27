import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiJsonSuccess,
  AuthorizationError,
  handleApiError,
  parseValidatedJsonBody,
} from "@/lib";
import {
  assertSameOrigin,
  consumeRateLimit,
  extractRequestMeta,
  requireApiAuth,
} from "@/lib/auth";
import { ComplaintService } from "@/services";

const addCommentBodySchema = z
  .object({
    body: z
      .string()
      .trim()
      .min(2, "Comment must be at least 2 characters.")
      .max(2000, "Comment cannot exceed 2000 characters."),
    isInternal: z.boolean().default(false),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth();

    if (meta.ipAddress) {
      await consumeRateLimit({
        key: `complaint:comment:ip:${meta.ipAddress}`,
        maxAttempts: 40,
        windowMs: 60 * 1000,
        blockDurationMs: 60 * 1000,
      });
    }
    await consumeRateLimit({
      key: `complaint:comment:user:${session.user.id}`,
      maxAttempts: 20,
      windowMs: 60 * 1000,
      blockDurationMs: 60 * 1000,
    });

    const { id } = await context.params;
    const payload = await parseValidatedJsonBody(request, addCommentBodySchema);

    if (session.user.role === "CITIZEN" && payload.isInternal) {
      throw new AuthorizationError("Citizens cannot post internal staff notes.");
    }

    const complaintService = new ComplaintService();
    await complaintService.getForViewer(id, {
      id: session.user.id,
      role: session.user.role,
    });

    const comment = await complaintService.addComment({
      complaintId: id,
      authorId: session.user.id,
      body: payload.body,
      isInternal: payload.isInternal,
    });

    return apiJsonSuccess({ comment }, meta.requestId, {
      status: 201,
      cacheControl: "no-store",
    });
  } catch (error) {
    const response = handleApiError(error, meta.requestId);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiJsonSuccess,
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

const submitFeedbackBodySchema = z
  .object({
    rating: z
      .number()
      .int("Rating must be a whole number from 1 to 5.")
      .min(1, "Minimum rating is 1.")
      .max(5, "Maximum rating is 5."),
    isSatisfied: z.boolean(),
    comment: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().trim().max(1000, "Feedback comment cannot exceed 1000 characters.").optional()
    ),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth(["CITIZEN", "SUPER_ADMIN"]);

    if (meta.ipAddress) {
      await consumeRateLimit({
        key: `complaint:feedback:ip:${meta.ipAddress}`,
        maxAttempts: 20,
        windowMs: 60 * 1000,
        blockDurationMs: 60 * 1000,
      });
    }
    await consumeRateLimit({
      key: `complaint:feedback:user:${session.user.id}`,
      maxAttempts: 10,
      windowMs: 60 * 1000,
      blockDurationMs: 2 * 60 * 1000,
    });

    const { id } = await context.params;
    const payload = await parseValidatedJsonBody(request, submitFeedbackBodySchema);

    const complaintService = new ComplaintService();
    const feedback = await complaintService.submitFeedback({
      complaintId: id,
      citizenId: session.user.id,
      rating: payload.rating,
      isSatisfied: payload.isSatisfied,
      comment: payload.comment,
    });

    return apiJsonSuccess({ feedback }, meta.requestId, {
      status: 201,
      cacheControl: "no-store",
    });
  } catch (error) {
    const response = handleApiError(error, meta.requestId);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
}

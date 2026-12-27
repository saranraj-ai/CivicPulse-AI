"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  MessageSquare,
  Send,
  Star,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormField,
  Textarea,
} from "@/components/ui";
import type { UserRole } from "@/types";
import { cn, formatIndianDateTime } from "@/utils";

export interface SerializedComplaintComment {
  id: string;
  body: string;
  isInternal: boolean;
  createdAt: string;
  author: {
    id: string;
    fullName: string;
    role: UserRole;
  };
}

export interface SerializedComplaintFeedback {
  id: string;
  rating: number;
  comment: string | null;
  isSatisfied: boolean;
  createdAt: string;
}

export interface ComplaintCommunicationPanelProps {
  complaintId: string;
  currentStatus: string;
  viewerRole: UserRole;
  isOwner: boolean;
  comments: readonly SerializedComplaintComment[];
  feedback: SerializedComplaintFeedback | null;
}

export function ComplaintCommunicationPanel({
  complaintId,
  currentStatus,
  viewerRole,
  isOwner,
  comments,
  feedback,
}: ComplaintCommunicationPanelProps) {
  const router = useRouter();
  const canToggleInternal =
    viewerRole === "OFFICER" ||
    viewerRole === "ADMIN" ||
    viewerRole === "SUPER_ADMIN";

  // Comment state
  const [commentBody, setCommentBody] = React.useState("");
  const [isInternal, setIsInternal] = React.useState(false);
  const [commentSubmitting, setCommentSubmitting] = React.useState(false);
  const [commentError, setCommentError] = React.useState<string | null>(null);
  const [commentSuccess, setCommentSuccess] = React.useState<string | null>(null);

  // Feedback state
  const [rating, setRating] = React.useState(5);
  const [isSatisfied, setIsSatisfied] = React.useState(true);
  const [feedbackComment, setFeedbackComment] = React.useState("");
  const [feedbackSubmitting, setFeedbackSubmitting] = React.useState(false);
  const [feedbackError, setFeedbackError] = React.useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = React.useState<string | null>(null);

  async function handleCommentSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = commentBody.trim();
    if (trimmed.length < 2) {
      setCommentError("Comment must be at least 2 characters.");
      return;
    }

    setCommentError(null);
    setCommentSuccess(null);
    setCommentSubmitting(true);

    try {
      const res = await fetch(`/api/complaints/${complaintId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: trimmed,
          ...(canToggleInternal ? { isInternal } : { isInternal: false }),
        }),
      });
      const payload = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };
      if (!res.ok || !payload.success) {
        setCommentError(payload.error?.message ?? "Unable to post comment.");
        return;
      }

      setCommentBody("");
      setIsInternal(false);
      setCommentSuccess(
        canToggleInternal && isInternal
          ? "Internal staff note added."
          : "Comment posted and stakeholders notified."
      );
      router.refresh();
    } catch {
      setCommentError("Network error while posting comment.");
    } finally {
      setCommentSubmitting(false);
    }
  }

  async function handleFeedbackSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setFeedbackSubmitting(true);

    try {
      const res = await fetch(`/api/complaints/${complaintId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating,
          isSatisfied,
          comment: feedbackComment.trim() || undefined,
        }),
      });
      const payload = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };
      if (!res.ok || !payload.success) {
        setFeedbackError(payload.error?.message ?? "Unable to submit resolution feedback.");
        return;
      }

      setFeedbackSuccess("Thank you — your resolution feedback has been recorded.");
      router.refresh();
    } catch {
      setFeedbackError("Network error while submitting feedback.");
    } finally {
      setFeedbackSubmitting(false);
    }
  }

  const canSubmitFeedback =
    !feedback && isOwner && currentStatus === "RESOLVED";

  return (
    <div className="space-y-6">
      {/* Discussion & Official Notes Thread */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-cyan-700" aria-hidden="true" />
            <span>Communication &amp; Case Updates ({comments.length})</span>
          </CardTitle>
          <CardDescription>
            Direct messages between citizen, field officer, and municipal administration.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {comments.length === 0 ? (
            <p className="text-sm text-grey-500">
              No comments or field notes have been posted yet.
            </p>
          ) : (
            <ol className="space-y-3">
              {comments.map((item) => (
                <li
                  key={item.id}
                  className={cn(
                    "rounded-xl border p-3.5 text-sm",
                    item.isInternal
                      ? "border-amber-200 bg-amber-50/50"
                      : "border-grey-200 bg-white"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-navy-900">
                        {item.author.fullName}
                      </span>
                      <Badge variant="navy">{item.author.role}</Badge>
                      {item.isInternal ? (
                        <Badge variant="warning">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Internal Staff Note
                        </Badge>
                      ) : null}
                    </div>
                    <time
                      dateTime={item.createdAt}
                      className="text-xs text-grey-500"
                    >
                      {formatIndianDateTime(item.createdAt)}
                    </time>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-grey-800 break-words">
                    {item.body}
                  </p>
                </li>
              ))}
            </ol>
          )}

          <form
            onSubmit={handleCommentSubmit}
            className="space-y-3 border-t border-grey-100 pt-4"
            noValidate
          >
            {commentError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>{commentError}</span>
              </div>
            ) : null}

            {commentSuccess ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <span>{commentSuccess}</span>
              </div>
            ) : null}

            <FormField id="complaint-comment-body" label="Add Comment / Update" required>
              <Textarea
                id="complaint-comment-body"
                rows={3}
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder={
                  canToggleInternal
                    ? "Post a public resolution update or check internal note below..."
                    : "Ask a question or provide additional location/resolution context..."
                }
                disabled={commentSubmitting}
                required
              />
            </FormField>

            {canToggleInternal ? (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-navy-900">
                <input
                  type="checkbox"
                  checked={isInternal}
                  onChange={(e) => setIsInternal(e.target.checked)}
                  disabled={commentSubmitting}
                  className="h-4 w-4 rounded border-grey-300 text-navy-900 focus:ring-cyan-500"
                />
                <span>Internal staff note only (hidden from reporting citizen)</span>
              </label>
            ) : null}

            <div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={commentSubmitting}
                leftIcon={<Send className="h-3.5 w-3.5" />}
              >
                Post Comment
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Citizen Resolution Feedback Section */}
      {feedback || canSubmitFeedback ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Star className="h-4 w-4 text-amber-500" aria-hidden="true" />
              <span>Resolution Feedback</span>
            </CardTitle>
            <CardDescription>
              Citizen quality assessment recorded after grievance resolution.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {feedback ? (
              <div className="space-y-2 rounded-xl border border-grey-200 bg-grey-50/70 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="navy">Rating: {feedback.rating} / 5</Badge>
                  <Badge variant={feedback.isSatisfied ? "success" : "warning"}>
                    {feedback.isSatisfied
                      ? "Satisfied with Resolution"
                      : "Needs Further Attention"}
                  </Badge>
                  <span className="text-xs text-grey-500">
                    Submitted {formatIndianDateTime(feedback.createdAt)}
                  </span>
                </div>
                {feedback.comment ? (
                  <p className="text-grey-700">{feedback.comment}</p>
                ) : null}
              </div>
            ) : (
              <form onSubmit={handleFeedbackSubmit} className="space-y-4" noValidate>
                {feedbackError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                    <span>{feedbackError}</span>
                  </div>
                ) : null}

                {feedbackSuccess ? (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    <span>{feedbackSuccess}</span>
                  </div>
                ) : null}

                <div>
                  <span className="block text-xs font-semibold text-navy-900 mb-2">
                    Rate Resolution Quality (1–5)
                  </span>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Resolution rating">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <Button
                        key={value}
                        type="button"
                        size="sm"
                        variant={rating === value ? "primary" : "outline"}
                        aria-pressed={rating === value}
                        disabled={feedbackSubmitting}
                        onClick={() => setRating(value)}
                      >
                        {value} {value === 1 ? "Star" : "Stars"}
                      </Button>
                    ))}
                  </div>
                </div>

                <fieldset className="space-y-2">
                  <legend className="text-xs font-semibold text-navy-900">
                    Are you satisfied with how this issue was resolved?
                  </legend>
                  <div className="flex flex-wrap gap-4 text-xs">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="radio"
                        name="feedback-satisfied"
                        checked={isSatisfied}
                        onChange={() => setIsSatisfied(true)}
                        disabled={feedbackSubmitting}
                      />
                      <span>Yes, resolved satisfactorily</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="radio"
                        name="feedback-satisfied"
                        checked={!isSatisfied}
                        onChange={() => setIsSatisfied(false)}
                        disabled={feedbackSubmitting}
                      />
                      <span>No, issue needs further attention</span>
                    </label>
                  </div>
                </fieldset>

                <FormField
                  id="complaint-feedback-comment"
                  label="Additional Feedback (optional)"
                >
                  <Textarea
                    id="complaint-feedback-comment"
                    rows={2}
                    value={feedbackComment}
                    onChange={(e) => setFeedbackComment(e.target.value)}
                    placeholder="Share remarks on timeliness or resolution quality..."
                    disabled={feedbackSubmitting}
                  />
                </FormField>

                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={feedbackSubmitting}
                >
                  Submit Feedback
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

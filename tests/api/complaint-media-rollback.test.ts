// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";

const {
  mockSaveEvidenceImage,
  mockDeleteStoredEvidenceImage,
  mockValidateEvidenceImageFile,
  mockGetForViewer,
  mockAddMedia,
  mockRecordAudit,
  mockRequireApiAuth,
  mockAssertSameOrigin,
} = vi.hoisted(() => ({
  mockSaveEvidenceImage: vi.fn(),
  mockDeleteStoredEvidenceImage: vi.fn(),
  mockValidateEvidenceImageFile: vi.fn(),
  mockGetForViewer: vi.fn(),
  mockAddMedia: vi.fn(),
  mockRecordAudit: vi.fn(),
  mockRequireApiAuth: vi.fn(),
  mockAssertSameOrigin: vi.fn(),
}));

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    requireApiAuth: mockRequireApiAuth,
    assertSameOrigin: mockAssertSameOrigin,
  };
});

vi.mock("@/lib/storage/evidence", () => ({
  MAX_EVIDENCE_FILES_PER_REQUEST: 5,
  saveEvidenceImage: mockSaveEvidenceImage,
  deleteStoredEvidenceImage: mockDeleteStoredEvidenceImage,
  validateEvidenceImageFile: mockValidateEvidenceImageFile,
}));

vi.mock("@/services", () => ({
  ComplaintService: class MockComplaintService {
    getForViewer = mockGetForViewer;
    addMedia = mockAddMedia;
  },
  AuditService: class MockAuditService {
    record = mockRecordAudit;
  },
}));

import { POST } from "@/app/api/complaints/[id]/media/route";

const SAMPLE_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function makeUploadRequest(complaintId = "cmp-1"): Request {
  const formData = new FormData();
  formData.append(
    "files",
    new File([SAMPLE_PNG_BYTES], "evidence.png", { type: "image/png" })
  );
  formData.append("purpose", "SUBMISSION_EVIDENCE");

  return new Request(`http://localhost:3000/api/complaints/${complaintId}/media`, {
    method: "POST",
    headers: { Origin: "http://localhost:3000" },
    body: formData,
  });
}

describe("POST /api/complaints/[id]/media — storage rollback", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockAssertSameOrigin.mockReturnValue(undefined);
    mockRequireApiAuth.mockResolvedValue({
      user: {
        id: "user-citizen-1",
        role: "CITIZEN",
      },
    });
    mockGetForViewer.mockResolvedValue({
      id: "cmp-1",
      citizenId: "user-citizen-1",
    });
    mockValidateEvidenceImageFile.mockResolvedValue({
      originalName: "evidence.png",
      mimeType: "image/png",
      extension: "png",
      buffer: Buffer.from(SAMPLE_PNG_BYTES),
      fileSizeBytes: SAMPLE_PNG_BYTES.byteLength,
      checksum: "sha256-checksum",
    });
    mockSaveEvidenceImage.mockResolvedValue({
      mediaId: "media-uuid-1",
      storageKey: "cmp-1/media-uuid-1.png",
      fileUrl: "/api/complaints/cmp-1/media/media-uuid-1",
      mimeType: "image/png",
      fileSizeBytes: SAMPLE_PNG_BYTES.byteLength,
      checksum: "sha256-checksum",
    });
    mockRecordAudit.mockResolvedValue(undefined);
  });

  it("rolls back the uploaded object when complaintService.addMedia() throws and propagates the DB error", async () => {
    const dbError = new AppError({
      message: "Database insert failed.",
      code: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
      isOperational: true,
    });
    mockAddMedia.mockRejectedValueOnce(dbError);
    mockDeleteStoredEvidenceImage.mockResolvedValueOnce(undefined);

    const res = await POST(makeUploadRequest("cmp-1"), {
      params: Promise.resolve({ id: "cmp-1" }),
    });
    const body = (await res.json()) as {
      success: boolean;
      error?: { code: string; message: string };
    };

    expect(mockDeleteStoredEvidenceImage).toHaveBeenCalledTimes(1);
    expect(mockDeleteStoredEvidenceImage).toHaveBeenCalledWith(
      "cmp-1/media-uuid-1.png"
    );
    expect(res.status).toBe(500);
    expect(body.success).toBe(false);
    expect(body.error?.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error?.message).toBe("Database insert failed.");
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });

  it("does not mask the original DB error when rollback deletion also fails and logs safely", async () => {
    const dbError = new AppError({
      message: "Original database failure.",
      code: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
      isOperational: true,
    });
    mockAddMedia.mockRejectedValueOnce(dbError);
    mockDeleteStoredEvidenceImage.mockRejectedValueOnce(
      new Error("supabase-secret-rollback-error")
    );
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const res = await POST(makeUploadRequest("cmp-1"), {
      params: Promise.resolve({ id: "cmp-1" }),
    });
    const body = (await res.json()) as {
      success: boolean;
      error?: { message: string };
    };

    expect(mockDeleteStoredEvidenceImage).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(500);
    expect(body.success).toBe(false);
    expect(body.error?.message).toBe("Original database failure.");
    expect(JSON.stringify(body)).not.toContain("supabase-secret-rollback-error");
    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(String(consoleErrorSpy.mock.calls[0]?.[0] ?? "")).toContain(
      "Failed to rollback uploaded complaint evidence"
    );
    expect(
      consoleErrorSpy.mock.calls
        .map((args) => args.join(" "))
        .join("\n")
    ).not.toContain("supabase-secret-rollback-error");

    consoleErrorSpy.mockRestore();
  });

  it("does not call rollback on successful upload and database insertion", async () => {
    const createdMedia = {
      id: "media-uuid-1",
      complaintId: "cmp-1",
      fileUrl: "/api/complaints/cmp-1/media/media-uuid-1",
      storageKey: "cmp-1/media-uuid-1.png",
      mimeType: "image/png",
      fileSizeBytes: SAMPLE_PNG_BYTES.byteLength,
      checksum: "sha256-checksum",
    };
    mockAddMedia.mockResolvedValueOnce(createdMedia);

    const res = await POST(makeUploadRequest("cmp-1"), {
      params: Promise.resolve({ id: "cmp-1" }),
    });
    const body = (await res.json()) as {
      success: boolean;
      data?: { media: Array<{ id: string; fileUrl: string }> };
    };

    expect(res.status).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data?.media).toHaveLength(1);
    expect(body.data?.media[0]?.id).toBe("media-uuid-1");
    expect(mockDeleteStoredEvidenceImage).not.toHaveBeenCalled();
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
  });
});

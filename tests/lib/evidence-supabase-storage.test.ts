import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvCache } from "@/lib/env";
import {
  ConfigurationError,
  ExternalServiceError,
  NotFoundError,
} from "@/lib/errors";

const { mockUpload, mockDownload, mockRemove, mockFrom, mockCreateClient } =
  vi.hoisted(() => {
    const upload = vi.fn();
    const download = vi.fn();
    const remove = vi.fn();
    const from = vi.fn(() => ({
      upload,
      download,
      remove,
    }));
    const createClient = vi.fn(() => ({
      storage: {
        from,
      },
    }));
    return {
      mockUpload: upload,
      mockDownload: download,
      mockRemove: remove,
      mockFrom: from,
      mockCreateClient: createClient,
    };
  });

vi.mock("@supabase/supabase-js", () => ({
  createClient: mockCreateClient,
}));

import {
  deleteStoredEvidenceImage,
  readStoredEvidenceImage,
  resetSupabaseStorageClient,
  resolveEvidenceStorageBackend,
  saveEvidenceImage,
  type ValidatedEvidenceFile,
} from "@/lib/storage/evidence";

const SAMPLE_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function makeValidatedFile(): ValidatedEvidenceFile {
  return {
    originalName: "evidence.png",
    mimeType: "image/png",
    extension: "png",
    buffer: SAMPLE_PNG_BUFFER,
    fileSizeBytes: SAMPLE_PNG_BUFFER.length,
    checksum: "abc123checksum",
  };
}

describe("Supabase & Local Evidence Storage", () => {
  const originalEnv = { ...process.env };
  let tempStorageDir = "";

  beforeEach(async () => {
    vi.clearAllMocks();
    resetServerEnvCache();
    resetSupabaseStorageClient();
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), "civicpulse-media-"));
    process.env.EVIDENCE_STORAGE_DIR = tempStorageDir;
    delete process.env.EVIDENCE_STORAGE_BACKEND;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_STORAGE_BUCKET;
  });

  afterEach(async () => {
    process.env = { ...originalEnv };
    resetServerEnvCache();
    resetSupabaseStorageClient();
    await fs.rm(tempStorageDir, { recursive: true, force: true });
  });

  it("uploads, downloads, and deletes evidence via Supabase private bucket when configured", async () => {
    process.env.SUPABASE_URL = "https://example-project.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
    process.env.SUPABASE_STORAGE_BUCKET = "private-evidence";

    mockUpload.mockResolvedValueOnce({ data: { path: "cmp-1/file.png" }, error: null });
    mockDownload.mockResolvedValueOnce({
      data: new Blob([SAMPLE_PNG_BUFFER], { type: "image/png" }),
      error: null,
    });
    mockRemove.mockResolvedValueOnce({ data: [], error: null });

    expect(resolveEvidenceStorageBackend()).toBe("supabase");

    const stored = await saveEvidenceImage("cmp-1", makeValidatedFile());
    expect(stored.storageKey).toMatch(/^cmp-1\/[0-9a-f-]+\.png$/);
    expect(stored.fileUrl).toBe(`/api/complaints/cmp-1/media/${stored.mediaId}`);
    expect(mockFrom).toHaveBeenCalledWith("private-evidence");
    expect(mockUpload).toHaveBeenCalledWith(
      stored.storageKey,
      SAMPLE_PNG_BUFFER,
      { contentType: "image/png", upsert: false }
    );

    const bytes = await readStoredEvidenceImage(stored.storageKey);
    expect(bytes.equals(SAMPLE_PNG_BUFFER)).toBe(true);
    expect(mockDownload).toHaveBeenCalledWith(stored.storageKey);

    await deleteStoredEvidenceImage(stored.storageKey);
    expect(mockRemove).toHaveBeenCalledWith([stored.storageKey]);
  });

  it("throws safe errors on Supabase upload, download, and delete failures", async () => {
    process.env.SUPABASE_URL = "https://example-project.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";

    mockUpload.mockResolvedValueOnce({
      data: null,
      error: { message: "upstream secret failure" },
    });
    await expect(
      saveEvidenceImage("cmp-fail", makeValidatedFile())
    ).rejects.toBeInstanceOf(ExternalServiceError);

    mockDownload.mockResolvedValueOnce({
      data: null,
      error: { message: "Object not found" },
    });
    await expect(
      readStoredEvidenceImage("cmp-fail/missing.png")
    ).rejects.toBeInstanceOf(NotFoundError);

    mockRemove.mockResolvedValueOnce({
      data: null,
      error: { message: "delete rejected" },
    });
    await expect(
      deleteStoredEvidenceImage("cmp-fail/missing.png")
    ).rejects.toBeInstanceOf(ExternalServiceError);
  });

  it("refuses silent local fallback in production when Supabase configuration is missing", async () => {
    (process.env as Record<string, string>).NODE_ENV = "production";
    resetServerEnvCache();

    expect(resolveEvidenceStorageBackend()).toBe("supabase");
    await expect(
      saveEvidenceImage("cmp-prod", makeValidatedFile())
    ).rejects.toBeInstanceOf(ConfigurationError);
  });

  it("uses local filesystem storage in development/test when Supabase is unconfigured", async () => {
    (process.env as Record<string, string>).NODE_ENV = "test";
    resetServerEnvCache();

    expect(resolveEvidenceStorageBackend()).toBe("local");

    const stored = await saveEvidenceImage("cmp-local", makeValidatedFile());
    const bytes = await readStoredEvidenceImage(stored.storageKey);
    expect(bytes.equals(SAMPLE_PNG_BUFFER)).toBe(true);
    expect(mockCreateClient).not.toHaveBeenCalled();

    await deleteStoredEvidenceImage(stored.storageKey);
    await expect(
      readStoredEvidenceImage(stored.storageKey)
    ).rejects.toThrow();
  });
});

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";
import {
  ConfigurationError,
  ExternalServiceError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { createModuleLogger } from "@/lib/logger";

const storageLogger = createModuleLogger("lib.storage.evidence");

let cachedSupabaseClient: SupabaseClient | null = null;
let cachedSupabaseKey = "";

export function resetSupabaseStorageClient(): void {
  cachedSupabaseClient = null;
  cachedSupabaseKey = "";
}

export function resolveEvidenceStorageBackend(): "supabase" | "local" {
  const env = getServerEnv();
  if (env.EVIDENCE_STORAGE_BACKEND === "supabase") {
    return "supabase";
  }
  if (env.EVIDENCE_STORAGE_BACKEND === "local") {
    if (env.NODE_ENV === "production") {
      throw new ConfigurationError(
        "Local filesystem evidence storage is not permitted in production. Configure Supabase Storage."
      );
    }
    return "local";
  }

  if (env.NODE_ENV === "production") {
    return "supabase";
  }

  return env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? "supabase" : "local";
}

function getSupabaseStorageConfig(): {
  client: SupabaseClient;
  bucket: string;
} {
  const env = getServerEnv();
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new ConfigurationError(
      "Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server."
    );
  }

  const bucket = env.SUPABASE_STORAGE_BUCKET || "complaint-media";
  const cacheKey = `${env.SUPABASE_URL}::${env.SUPABASE_SERVICE_ROLE_KEY}`;

  if (!cachedSupabaseClient || cachedSupabaseKey !== cacheKey) {
    cachedSupabaseClient = createClient(
      env.SUPABASE_URL,
      env.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );
    cachedSupabaseKey = cacheKey;
  }

  return { client: cachedSupabaseClient, bucket };
}

export const MAX_EVIDENCE_FILES_PER_REQUEST = 5;
export const MAX_EVIDENCE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_EVIDENCE_MIME_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type AllowedEvidenceMimeType = keyof typeof ALLOWED_EVIDENCE_MIME_TYPES;

export interface ValidatedEvidenceFile {
  originalName: string;
  mimeType: AllowedEvidenceMimeType;
  extension: "jpg" | "png" | "webp";
  buffer: Buffer;
  fileSizeBytes: number;
  checksum: string;
}

export interface StoredEvidenceResult {
  mediaId: string;
  storageKey: string;
  fileUrl: string;
  mimeType: AllowedEvidenceMimeType;
  fileSizeBytes: number;
  checksum: string;
}

export function getEvidenceStorageRoot(): string {
  return (
    process.env.EVIDENCE_STORAGE_DIR ||
    path.resolve(process.cwd(), "storage", "complaint-media")
  );
}

/**
 * Inspects binary file headers (magic bytes) to verify true image format
 * independently of client-supplied MIME headers or file extensions.
 */
export function detectImageMimeFromMagicBytes(
  buffer: Buffer
): AllowedEvidenceMimeType | null {
  if (buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

export async function validateEvidenceImageFile(
  file: File
): Promise<ValidatedEvidenceFile> {
  if (!file || typeof file.arrayBuffer !== "function") {
    throw new ValidationError("Invalid uploaded file payload.");
  }

  if (file.size <= 0) {
    throw new ValidationError(`Uploaded file "${file.name}" is empty.`);
  }

  if (file.size > MAX_EVIDENCE_FILE_BYTES) {
    throw new ValidationError(
      `File "${file.name}" exceeds the maximum allowed size of 5 MB.`
    );
  }

  const declaredMime = file.type.toLowerCase();
  if (!(declaredMime in ALLOWED_EVIDENCE_MIME_TYPES)) {
    throw new ValidationError(
      `Unsupported file type for "${file.name}". Only JPG, PNG, and WebP images are allowed.`
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (!detectedMime || detectedMime !== declaredMime) {
    throw new ValidationError(
      `File "${file.name}" failed image signature verification. Ensure it is a valid JPG, PNG, or WebP image.`
    );
  }

  const checksum = crypto.createHash("sha256").update(buffer).digest("hex");

  return {
    originalName: file.name,
    mimeType: detectedMime,
    extension: ALLOWED_EVIDENCE_MIME_TYPES[detectedMime],
    buffer,
    fileSizeBytes: buffer.length,
    checksum,
  };
}

function resolveSafeStoragePath(storageKey: string): string {
  const root = path.resolve(/*turbopackIgnore: true*/ getEvidenceStorageRoot());
  const resolved = path.resolve(/*turbopackIgnore: true*/ root, storageKey);
  if (!resolved.startsWith(root + path.sep)) {
    throw new ValidationError("Invalid storage key path.");
  }
  return resolved;
}

/**
 * Stores validated evidence in a private Supabase Storage bucket (or outside `public/`
 * on local disk in development/tests) so it can only be served through RBAC-protected
 * API proxy endpoints. Never generates public URLs.
 */
export async function saveEvidenceImage(
  complaintId: string,
  validated: ValidatedEvidenceFile
): Promise<StoredEvidenceResult> {
  const mediaId = crypto.randomUUID();
  const safeComplaintSegment = complaintId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeComplaintSegment) {
    throw new ValidationError("Invalid complaint identifier for media storage.");
  }

  const storageKey = `${safeComplaintSegment}/${mediaId}.${validated.extension}`;
  const backend = resolveEvidenceStorageBackend();

  if (backend === "supabase") {
    const { client, bucket } = getSupabaseStorageConfig();
    const { error } = await client.storage
      .from(bucket)
      .upload(storageKey, validated.buffer, {
        contentType: validated.mimeType,
        upsert: false,
      });

    if (error) {
      storageLogger.error("Supabase evidence upload failed", {
        bucket,
        storageKey,
      });
      throw new ExternalServiceError("Supabase Storage", error);
    }
  } else {
    const fullPath = resolveSafeStoragePath(storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, validated.buffer);
  }

  return {
    mediaId,
    storageKey,
    fileUrl: `/api/complaints/${safeComplaintSegment}/media/${mediaId}`,
    mimeType: validated.mimeType,
    fileSizeBytes: validated.fileSizeBytes,
    checksum: validated.checksum,
  };
}

export async function readStoredEvidenceImage(storageKey: string): Promise<Buffer> {
  const backend = resolveEvidenceStorageBackend();

  if (backend === "supabase") {
    const { client, bucket } = getSupabaseStorageConfig();
    const { data, error } = await client.storage.from(bucket).download(storageKey);

    if (error || !data) {
      storageLogger.warn("Supabase evidence download failed", {
        bucket,
        storageKey,
      });
      throw new NotFoundError("ComplaintMedia");
    }

    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  const fullPath = resolveSafeStoragePath(storageKey);
  return fs.readFile(/*turbopackIgnore: true*/ fullPath);
}

/**
 * Deletes an uploaded evidence object from the active storage backend.
 * Intended for upload rollback and controlled cleanup.
 */
export async function deleteStoredEvidenceImage(storageKey: string): Promise<void> {
  const backend = resolveEvidenceStorageBackend();

  if (backend === "supabase") {
    const { client, bucket } = getSupabaseStorageConfig();
    const { error } = await client.storage.from(bucket).remove([storageKey]);

    if (error) {
      storageLogger.error("Supabase evidence delete failed", {
        bucket,
        storageKey,
      });
      throw new ExternalServiceError("Supabase Storage", error);
    }
    return;
  }

  const fullPath = resolveSafeStoragePath(storageKey);
  await fs.rm(/*turbopackIgnore: true*/ fullPath, { force: true });
}

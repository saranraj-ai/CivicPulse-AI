import { z } from "zod";

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().min(1).optional()
);

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),

  NEXT_PUBLIC_APP_NAME: z.string().min(1).default("CivicPulse AI"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_DEFAULT_LOCALE: z.string().min(2).default("en-IN"),

  DATABASE_URL: optionalNonEmptyString,
  DIRECT_URL: optionalNonEmptyString,

  AUTH_SECRET: optionalNonEmptyString,
  AUTH_URL: optionalNonEmptyString,
  AUTH_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(24),
  SUPER_ADMIN_BOOTSTRAP_SECRET: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .min(32, "SUPER_ADMIN_BOOTSTRAP_SECRET must be at least 32 characters")
      .optional()
  ),

  NOTIFICATION_EMAIL_PROVIDER: z.enum(["smtp", "none"]).default("smtp"),
  SMTP_HOST: optionalNonEmptyString,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optionalNonEmptyString,
  SMTP_PASSWORD: optionalNonEmptyString,
  SMTP_FROM: z.string().email().default("noreply@civicpulse.in"),

  AI_PROVIDER: z.enum(["gemini", "openai", "none"]).default("gemini"),
  GEMINI_API_KEY: optionalNonEmptyString,
  AI_MODEL: z.string().min(1).default("gemini-2.5-flash"),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),

  GEOCODING_PROVIDER: z.enum(["nominatim", "google", "mapbox"]).default("nominatim"),
  GOOGLE_MAPS_API_KEY: optionalNonEmptyString,
  MAP_TILE_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .trim()
      .refine(
        (url) =>
          /^https?:\/\/.+/.test(url) &&
          url.includes("{z}") &&
          url.includes("{x}") &&
          url.includes("{y}"),
        "MAP_TILE_URL must be an http(s) tile template containing {z}, {x}, and {y}"
      )
      .optional()
  ),

  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),

  // --- Evidence Storage (Supabase private bucket in production, local disk in dev/test) ---
  EVIDENCE_STORAGE_BACKEND: z.enum(["supabase", "local"]).optional(),
  SUPABASE_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().url("SUPABASE_URL must be a valid URL").optional()
  ),
  SUPABASE_SERVICE_ROLE_KEY: optionalNonEmptyString,
  SUPABASE_STORAGE_BUCKET: z
    .string()
    .trim()
    .min(1)
    .default("complaint-media"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

/**
 * Parses and caches validated server environment variables.
 * Throws a descriptive error if configured values fail schema validation.
 */
export function getServerEnv(): ServerEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const formattedErrors = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formattedErrors}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

/**
 * Resets cached environment parsing (primarily for unit tests).
 */
export function resetServerEnvCache(): void {
  cachedEnv = null;
}

export interface MapRuntimeConfig {
  tileUrlTemplate: string | null;
  geocodingProvider: ServerEnv["GEOCODING_PROVIDER"];
}

/**
 * Returns non-secret geospatial runtime configuration for server components.
 */
export function getMapRuntimeConfig(): MapRuntimeConfig {
  const env = getServerEnv();
  return {
    tileUrlTemplate: env.MAP_TILE_URL ?? null,
    geocodingProvider: env.GEOCODING_PROVIDER,
  };
}

export const clientEnv = {
  appName: process.env.NEXT_PUBLIC_APP_NAME || "CivicPulse AI",
  appUrl: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  defaultLocale: process.env.NEXT_PUBLIC_DEFAULT_LOCALE || "en-IN",
} as const;

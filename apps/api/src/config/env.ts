import { z } from "zod";
import crypto from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

const PLACEHOLDER_STRINGS = new Set([
  "changeme",
  "your_token_here",
  "your_secret_here",
  "placeholder",
  "example",
  "xxx"
]);

function cleanOptionalEnv(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  if (!trimmed || PLACEHOLDER_STRINGS.has(trimmed.toLowerCase())) {
    return undefined;
  }
  return trimmed;
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_NAME: z.string().default("Chapter One Cafe WhatsApp CRM"),
  APP_TIMEZONE: z.string().default("Asia/Kolkata"),
  APP_DEFAULT_LANGUAGE: z.string().default("en"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  API_BASE_URL: z.string().default("http://localhost:4000"),

  DATABASE_URL: z.string().min(1).default("pglite://./data/pgdata"),
  DATABASE_SSL: z
    .string()
    .optional()
    .transform((v) => v === "true"),

  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default("7d"),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  BOOTSTRAP_ADMIN_EMAIL: z.string().email().default("admin@chapteronecafe.local"),
  BOOTSTRAP_ADMIN_NAME: z.string().default("Chapter One Admin"),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().optional(),

  META_GRAPH_API_VERSION: z.string().default("v22.0"),
  META_PHONE_NUMBER_ID: z.string().optional(),
  META_WABA_ID: z.string().optional(),
  META_ACCESS_TOKEN: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_WHATSAPP_DISPLAY_PHONE: z.string().optional(),

  WHATSAPP_TEST_MODE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  TEST_RECIPIENT_ALLOWLIST: z.string().optional(),

  META_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  APPS_SCRIPT_FORWARD_SECRET: z.string().optional(),
  LEGACY_APPS_SCRIPT_WEBHOOK_URL: z
    .string()
    .default(
      "https://script.google.com/macros/s/AKfycbzWWX1Ny43igx_Z1ml2nLE80W8ktKsuQIkiEO1EN1HHTgM74_mb6Ag25rxUwgEqiGF7/exec"
    ),
  WEBHOOK_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),

  STORAGE_DRIVER: z.enum(["local", "s3", "supabase"]).default("local"),
  LOCAL_STORAGE_DIR: z.string().default("./data/storage"),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default("ap-south-1"),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().default("whatsapp-media"),

  GOOGLE_SHEETS_DEFAULT_SPREADSHEET_ID: z
    .string()
    .default("1YsldIAFd4omHPY4PXyNN9JboQdzHMGW_ng4Rgbsx0as"),
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().optional(),

  BACKUP_DIR: z.string().default("./data/backups"),
  BACKUP_CRON_HOUR_UTC: z.coerce.number().int().min(0).max(23).default(21),
  BACKUP_CRON_MINUTE_UTC: z.coerce.number().int().min(0).max(59).default(0),
  CAMPAIGN_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).max(1000).default(30)
});

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  appName: string;
  appTimezone: string;
  appDefaultLanguage: string;
  corsOrigins: string[];
  apiBaseUrl: string;
  databaseUrl: string;
  databaseSsl: boolean;
  jwtSecret: string;
  jwtExpiresIn: string;
  cookieSecure: boolean;
  bootstrapAdminEmail: string;
  bootstrapAdminName: string;
  bootstrapAdminPassword?: string;
  metaGraphApiVersion: string;
  metaPhoneNumberId?: string;
  metaWabaId?: string;
  metaAccessToken?: string;
  metaAppSecret?: string;
  metaDisplayPhone?: string;
  whatsappTestMode: boolean;
  testRecipientAllowlist: string[];
  metaWebhookVerifyToken?: string;
  appsScriptForwardSecret?: string;
  legacyAppsScriptWebhookUrl: string;
  webhookRetentionDays: number;
  storageDriver: "local" | "s3" | "supabase";
  localStorageDir: string;
  s3Bucket?: string;
  s3Region: string;
  s3Endpoint?: string;
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  supabaseStorageBucket: string;
  googleSheetsDefaultSpreadsheetId: string;
  googleServiceAccountJson?: string;
  googleServiceAccountEmail?: string;
  googleServiceAccountPrivateKey?: string;
  backupDir: string;
  backupCronHourUtc: number;
  backupCronMinuteUtc: number;
  campaignRateLimitPerMin: number;
}

let cachedConfig: AppConfig | null = null;

export function loadConfig(overrides?: NodeJS.ProcessEnv): AppConfig {
  if (cachedConfig && !overrides) return cachedConfig;

  const raw = envSchema.parse(overrides ?? process.env);
  const jwtSecretEnv = cleanOptionalEnv(raw.JWT_SECRET);

  if (raw.NODE_ENV === "production" && (!jwtSecretEnv || jwtSecretEnv.length < 32)) {
    throw new Error(
      "JWT_SECRET must be explicitly configured (min 32 chars) in production."
    );
  }

  // Ephemeral secret in non-production if JWT_SECRET is not set in environment.
  const jwtSecret = jwtSecretEnv ?? crypto.randomBytes(32).toString("hex");

  const config: AppConfig = {
    nodeEnv: raw.NODE_ENV,
    port: raw.PORT,
    appName: raw.APP_NAME,
    appTimezone: raw.APP_TIMEZONE,
    appDefaultLanguage: raw.APP_DEFAULT_LANGUAGE,
    corsOrigins: raw.CORS_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    apiBaseUrl: raw.API_BASE_URL,
    databaseUrl: raw.DATABASE_URL,
    databaseSsl: raw.DATABASE_SSL,
    jwtSecret,
    jwtExpiresIn: raw.JWT_EXPIRES_IN,
    cookieSecure: raw.COOKIE_SECURE,
    bootstrapAdminEmail: raw.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(),
    bootstrapAdminName: raw.BOOTSTRAP_ADMIN_NAME,
    bootstrapAdminPassword: cleanOptionalEnv(raw.BOOTSTRAP_ADMIN_PASSWORD),
    metaGraphApiVersion: raw.META_GRAPH_API_VERSION,
    metaPhoneNumberId: cleanOptionalEnv(raw.META_PHONE_NUMBER_ID),
    metaWabaId: cleanOptionalEnv(raw.META_WABA_ID),
    metaAccessToken: cleanOptionalEnv(raw.META_ACCESS_TOKEN),
    metaAppSecret: cleanOptionalEnv(raw.META_APP_SECRET),
    metaDisplayPhone: cleanOptionalEnv(raw.META_WHATSAPP_DISPLAY_PHONE),
    whatsappTestMode: raw.WHATSAPP_TEST_MODE,
    testRecipientAllowlist: (raw.TEST_RECIPIENT_ALLOWLIST ?? "")
      .split(",")
      .map((s) => s.replace(/\D/g, ""))
      .filter(Boolean),
    metaWebhookVerifyToken: cleanOptionalEnv(raw.META_WEBHOOK_VERIFY_TOKEN),
    appsScriptForwardSecret: cleanOptionalEnv(raw.APPS_SCRIPT_FORWARD_SECRET),
    legacyAppsScriptWebhookUrl: raw.LEGACY_APPS_SCRIPT_WEBHOOK_URL,
    webhookRetentionDays: raw.WEBHOOK_RETENTION_DAYS,
    storageDriver: raw.STORAGE_DRIVER,
    localStorageDir: raw.LOCAL_STORAGE_DIR,
    s3Bucket: cleanOptionalEnv(raw.S3_BUCKET),
    s3Region: raw.S3_REGION,
    s3Endpoint: cleanOptionalEnv(raw.S3_ENDPOINT),
    s3AccessKeyId: cleanOptionalEnv(raw.S3_ACCESS_KEY_ID),
    s3SecretAccessKey: cleanOptionalEnv(raw.S3_SECRET_ACCESS_KEY),
    supabaseUrl: cleanOptionalEnv(raw.SUPABASE_URL),
    supabaseServiceRoleKey: cleanOptionalEnv(raw.SUPABASE_SERVICE_ROLE_KEY),
    supabaseStorageBucket: raw.SUPABASE_STORAGE_BUCKET,
    googleSheetsDefaultSpreadsheetId: raw.GOOGLE_SHEETS_DEFAULT_SPREADSHEET_ID,
    googleServiceAccountJson: cleanOptionalEnv(raw.GOOGLE_SERVICE_ACCOUNT_JSON),
    googleServiceAccountEmail: cleanOptionalEnv(raw.GOOGLE_SERVICE_ACCOUNT_EMAIL),
    googleServiceAccountPrivateKey: cleanOptionalEnv(raw.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY),
    backupDir: raw.BACKUP_DIR,
    backupCronHourUtc: raw.BACKUP_CRON_HOUR_UTC,
    backupCronMinuteUtc: raw.BACKUP_CRON_MINUTE_UTC,
    campaignRateLimitPerMin: raw.CAMPAIGN_RATE_LIMIT_PER_MIN
  };

  if (!overrides) cachedConfig = config;
  return config;
}

export function resetConfigCache(): void {
  cachedConfig = null;
}

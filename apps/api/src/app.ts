import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import type { AppConfig } from "./config/env.js";
import type { DbHandle } from "./db/index.js";
import { createRateLimiter } from "./middleware/rateLimit.js";
import { BackupService } from "./services/backup.service.js";
import { CampaignService } from "./services/campaign.service.js";
import { ImportService } from "./services/import.service.js";
import { RealtimeBus } from "./services/realtime.service.js";
import { StorageService } from "./services/storage.service.js";
import { WebhookService } from "./services/webhook.service.js";
import { WhatsAppService } from "./services/whatsapp.service.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createBackupsRouter } from "./routes/backups.routes.js";
import { createCampaignsRouter } from "./routes/campaigns.routes.js";
import { createConversationsRouter } from "./routes/conversations.routes.js";
import { createCustomersRouter } from "./routes/customers.routes.js";
import { createEventsRouter } from "./routes/events.routes.js";
import { createImportsRouter } from "./routes/imports.routes.js";
import { createMediaRouter } from "./routes/media.routes.js";
import { createMessagesRouter } from "./routes/messages.routes.js";
import { createSearchRouter } from "./routes/search.routes.js";
import { createSettingsRouter } from "./routes/settings.routes.js";
import { createTemplatesRouter } from "./routes/templates.routes.js";
import { createWebhooksRouter, type RawBodyRequest } from "./routes/webhooks.routes.js";
import { logError } from "./utils/logger.js";

export interface AppRuntime {
  app: Express;
  realtime: RealtimeBus;
  storage: StorageService;
  whatsapp: WhatsAppService;
  webhooks: WebhookService;
  imports: ImportService;
  campaigns: CampaignService;
  backups: BackupService;
  startWorkers: () => void;
  stopWorkers: () => void;
}

export function createCrmApp(handle: DbHandle, config: AppConfig): AppRuntime {
  const app = express();
  const db = handle.db;

  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (config.corsOrigins.includes(origin) || config.corsOrigins.includes("*")) {
          return callback(null, true);
        }
        if (
          config.nodeEnv !== "production" &&
          /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(
            origin
          )
        ) {
          return callback(null, true);
        }
        return callback(new Error("CORS origin not allowed"));
      },
      credentials: true
    })
  );

  app.use(cookieParser());
  app.use(
    express.json({
      limit: "5mb",
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf;
      }
    })
  );

  app.use(
    "/api",
    createRateLimiter({
      windowMs: 60_000,
      max: 600,
      keyPrefix: "api"
    })
  );

  const realtime = new RealtimeBus();
  const storage = new StorageService(config);
  const whatsapp = new WhatsAppService(db, config, storage);
  const webhooks = new WebhookService(db, config, whatsapp, realtime);
  const imports = new ImportService(db, config, realtime);
  const campaigns = new CampaignService(db, config, whatsapp, realtime);
  const backups = new BackupService(db, config, realtime);

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      appName: config.appName,
      driver: handle.driver,
      testMode: config.whatsappTestMode,
      graphApiVersion: config.metaGraphApiVersion,
      timestamp: new Date().toISOString()
    });
  });

  app.use("/api", createAuthRouter(db, config));
  app.use("/api", createWebhooksRouter(db, config, webhooks));
  app.use("/api", createConversationsRouter(db, config, realtime));
  app.use("/api", createMessagesRouter(db, config, whatsapp, realtime));
  app.use("/api", createMediaRouter(db, config, storage));
  app.use("/api", createCustomersRouter(db, config, realtime));
  app.use("/api", createTemplatesRouter(db, config, whatsapp));
  app.use("/api", createCampaignsRouter(db, config, campaigns));
  app.use("/api", createImportsRouter(db, config, imports));
  app.use("/api", createSettingsRouter(db, config, whatsapp));
  app.use("/api", createBackupsRouter(db, config, backups));
  app.use("/api", createEventsRouter(db, config, realtime));
  app.use("/api", createSearchRouter(db, config));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    logError("unhandled_api_error", err);
    const status =
      typeof (err as { status?: number })?.status === "number"
        ? (err as { status: number }).status
        : 500;
    const message =
      config.nodeEnv === "production" && status >= 500
        ? "Internal server error"
        : err instanceof Error
          ? err.message
          : "Internal server error";
    res.status(status).json({ error: message });
  });

  let retentionTimer: NodeJS.Timeout | null = null;

  return {
    app,
    realtime,
    storage,
    whatsapp,
    webhooks,
    imports,
    campaigns,
    backups,
    startWorkers: () => {
      webhooks.startBackgroundWorker(1500);
      campaigns.startWorker(3000);
      backups.startDailyScheduler();
      retentionTimer = setInterval(() => {
        webhooks.purgeExpiredEvents().catch((err) => logError("retention_purge_error", err));
      }, 6 * 60 * 60 * 1000);
      retentionTimer.unref();
    },
    stopWorkers: () => {
      webhooks.stopBackgroundWorker();
      campaigns.stopWorker();
      backups.stopScheduler();
      if (retentionTimer) clearInterval(retentionTimer);
    }
  };
}

import { Router } from "express";
import multer from "multer";
import { parse as parseCsv } from "csv-parse/sync";
import { createCampaignSchema } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { recordAuditLog } from "../services/audit.service.js";
import type { CampaignService } from "../services/campaign.service.js";
import { normalizePhone } from "../utils/phone.js";

const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

export function createCampaignsRouter(
  db: AppDb,
  config: AppConfig,
  campaignService: CampaignService
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.get(
    "/campaigns",
    requireAuth,
    requirePermission("campaigns:read"),
    async (_req, res) => {
      const list = await campaignService.listCampaigns();
      res.json({ campaigns: list });
    }
  );

  router.post(
    "/campaigns/parse-csv",
    requireAuth,
    requirePermission("campaigns:manage"),
    csvUpload.single("file"),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: "CSV file required" });
        return;
      }
      const rows = parseCsv(req.file.buffer, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true
      }) as Array<Record<string, string>>;

      const phones = new Set<string>();
      for (const r of rows) {
        const candidate =
          r.phone ?? r.Phone ?? r.mobile ?? r.Mobile ?? r.whatsapp ?? Object.values(r)[0];
        const norm = normalizePhone(candidate);
        if (norm) phones.add(norm);
      }

      res.json({ phones: Array.from(phones), rowCount: rows.length });
    }
  );

  router.post(
    "/campaigns",
    requireAuth,
    requirePermission("campaigns:manage"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = createCampaignSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid campaign payload", issues: parsed.error.issues });
        return;
      }
      try {
        const campaign = await campaignService.createCampaign({
          ...parsed.data,
          createdByUserId: req.user!.id
        });
        await recordAuditLog(db, {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: "campaign.created",
          resourceType: "campaign",
          resourceId: campaign.id,
          details: {
            eligibleCount: campaign.eligibleCount,
            suppressedCount: campaign.suppressedCount
          },
          ipAddress: req.ip
        });
        res.status(201).json({ campaign });
      } catch (err) {
        res.status(422).json({
          error: err instanceof Error ? err.message : "Failed to create campaign"
        });
      }
    }
  );

  router.get(
    "/campaigns/:id/recipients",
    requireAuth,
    requirePermission("campaigns:read"),
    async (req, res) => {
      const recipients = await campaignService.getCampaignRecipients(String(req.params.id));
      res.json({ recipients });
    }
  );

  router.post(
    "/campaigns/:id/launch",
    requireAuth,
    requirePermission("campaigns:manage"),
    async (req: AuthenticatedRequest, res) => {
      const confirmed = Boolean((req.body as { confirmed?: boolean })?.confirmed);
      try {
        const campaign = await campaignService.launchCampaign(
          String(req.params.id),
          req.user!.id,
          confirmed
        );
        await recordAuditLog(db, {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: "campaign.launched",
          resourceType: "campaign",
          resourceId: campaign.id,
          ipAddress: req.ip
        });
        res.json({ campaign });
      } catch (err) {
        res.status(422).json({
          error: err instanceof Error ? err.message : "Failed to launch campaign"
        });
      }
    }
  );

  router.post(
    "/campaigns/:id/pause",
    requireAuth,
    requirePermission("campaigns:manage"),
    async (req: AuthenticatedRequest, res) => {
      try {
        const campaign = await campaignService.pauseCampaign(String(req.params.id));
        await recordAuditLog(db, {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: "campaign.paused",
          resourceType: "campaign",
          resourceId: campaign.id,
          ipAddress: req.ip
        });
        res.json({ campaign });
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : "Not found" });
      }
    }
  );

  return router;
}

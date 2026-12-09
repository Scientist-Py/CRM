import { Router } from "express";
import { asc } from "drizzle-orm";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { whatsappTemplates } from "../db/schema.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { recordAuditLog } from "../services/audit.service.js";
import type { WhatsAppService } from "../services/whatsapp.service.js";

export function createTemplatesRouter(
  db: AppDb,
  config: AppConfig,
  whatsapp: WhatsAppService
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.get(
    "/templates",
    requireAuth,
    requirePermission("templates:read"),
    async (_req, res) => {
      const rows = await db
        .select()
        .from(whatsappTemplates)
        .orderBy(asc(whatsappTemplates.name));

      res.json({
        templates: rows.map((t) => ({
          id: t.id,
          metaTemplateId: t.metaTemplateId,
          name: t.name,
          language: t.language,
          category: t.category,
          status: t.status,
          headerType: t.headerType,
          headerText: t.headerText,
          bodyText: t.bodyText,
          footerText: t.footerText,
          buttons: t.buttons,
          variables: t.variables,
          lastSyncedAt: t.lastSyncedAt?.toISOString() ?? null
        }))
      });
    }
  );

  router.post(
    "/templates/sync",
    requireAuth,
    requirePermission("templates:sync"),
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await whatsapp.syncTemplatesFromMeta();
        await recordAuditLog(db, {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: "templates.synced_meta",
          resourceType: "whatsapp_template",
          details: { synced: result.synced },
          ipAddress: req.ip
        });
        res.json(result);
      } catch (err) {
        res.status(422).json({
          error: err instanceof Error ? err.message : "Failed to sync templates from Meta"
        });
      }
    }
  );

  return router;
}

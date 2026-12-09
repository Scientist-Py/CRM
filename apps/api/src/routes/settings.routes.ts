import { Router } from "express";
import { desc, eq } from "drizzle-orm";
import { updateSettingsSchema } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { appSettings, auditLogs } from "../db/schema.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { recordAuditLog } from "../services/audit.service.js";
import type { WhatsAppService } from "../services/whatsapp.service.js";

export function createSettingsRouter(
  db: AppDb,
  config: AppConfig,
  whatsapp: WhatsAppService
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.get(
    "/settings",
    requireAuth,
    requirePermission("conversations:read"),
    async (_req, res) => {
      const [row] = await db
        .select()
        .from(appSettings)
        .where(eq(appSettings.id, "default"))
        .limit(1);
      res.json({ settings: row });
    }
  );

  router.patch(
    "/settings",
    requireAuth,
    requirePermission("settings:manage"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = updateSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid settings update", issues: parsed.error.issues });
        return;
      }
      const [updated] = await db
        .update(appSettings)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(appSettings.id, "default"))
        .returning();

      await recordAuditLog(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: "settings.updated",
        resourceType: "app_settings",
        resourceId: "default",
        details: parsed.data,
        ipAddress: req.ip
      });

      res.json({ settings: updated });
    }
  );

  router.get(
    "/settings/whatsapp-status",
    requireAuth,
    requirePermission("settings:read"),
    async (_req, res) => {
      const status = await whatsapp.verifyMetaConnection();
      res.json({ whatsapp: status });
    }
  );

  router.get(
    "/audit-logs",
    requireAuth,
    requirePermission("audit:read"),
    async (_req, res) => {
      const rows = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(200);
      res.json({ logs: rows });
    }
  );

  return router;
}

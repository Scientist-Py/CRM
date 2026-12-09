import { Router } from "express";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { recordAuditLog } from "../services/audit.service.js";
import type { BackupService } from "../services/backup.service.js";

export function createBackupsRouter(
  db: AppDb,
  config: AppConfig,
  backupService: BackupService
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.get(
    "/backups",
    requireAuth,
    requirePermission("backups:manage"),
    async (_req, res) => {
      const backups = await backupService.listBackups();
      res.json({ backups });
    }
  );

  router.post(
    "/backups",
    requireAuth,
    requirePermission("backups:manage"),
    async (req: AuthenticatedRequest, res) => {
      const record = await backupService.createAndVerifyBackup("manual", req.user!.id);
      await recordAuditLog(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: "backup.manual_created",
        resourceType: "backup",
        resourceId: record.id,
        details: { verified: record.verified, counts: record.counts },
        ipAddress: req.ip
      });
      res.status(201).json({ backup: record });
    }
  );

  router.get(
    "/backups/:id/download",
    requireAuth,
    requirePermission("backups:manage"),
    async (req, res) => {
      const file = await backupService.getBackupFile(String(req.params.id));
      if (!file) {
        res.status(404).json({ error: "Backup file not found" });
        return;
      }
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
      res.send(file.buffer);
    }
  );

  return router;
}

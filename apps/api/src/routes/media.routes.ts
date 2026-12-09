import { Router } from "express";
import multer from "multer";
import { eq } from "drizzle-orm";
import { META_MEDIA_LIMITS } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { messageAttachments } from "../db/schema.js";
import { createAuthMiddleware, requirePermission } from "../middleware/auth.js";
import type { StorageService } from "../services/storage.service.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }
});

export function createMediaRouter(
  db: AppDb,
  config: AppConfig,
  storage: StorageService
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.post(
    "/media/upload",
    requireAuth,
    requirePermission("messages:send"),
    upload.single("file"),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "No file uploaded" });
        return;
      }

      const kind = String(req.body.kind ?? "document") as keyof typeof META_MEDIA_LIMITS;
      const spec = META_MEDIA_LIMITS[kind];
      if (!spec) {
        res.status(400).json({ error: `Unsupported media kind: ${kind}` });
        return;
      }

      const baseMime = file.mimetype.split(";")[0].trim().toLowerCase();
      if (!spec.mimeTypes.includes(baseMime)) {
        res.status(422).json({
          error: `Unsupported MIME type '${baseMime}' for ${kind}. Supported: ${spec.mimeTypes.join(", ")}`
        });
        return;
      }

      if (file.size > spec.maxBytes) {
        res.status(422).json({
          error: `File exceeds Meta limit for ${spec.label} (${file.size} bytes > ${spec.maxBytes} bytes).`
        });
        return;
      }

      const stored = await storage.putObject(file.buffer, baseMime, file.originalname, "outbound");
      const [att] = await db
        .insert(messageAttachments)
        .values({
          kind,
          mimeType: baseMime,
          fileName: file.originalname,
          fileSize: stored.sizeBytes,
          storageDriver: stored.storageDriver,
          storageKey: stored.storageKey,
          sha256: stored.sha256,
          downloadStatus: "stored"
        })
        .returning();

      res.status(201).json({
        attachment: {
          id: att.id,
          kind: att.kind,
          mimeType: att.mimeType,
          fileName: att.fileName,
          fileSize: att.fileSize,
          storageKey: att.storageKey,
          downloadUrl: `/api/media/${att.id}`,
          metaMediaId: att.metaMediaId,
          downloadStatus: att.downloadStatus,
          errorMessage: att.errorMessage
        }
      });
    }
  );

  router.get(
    "/media/:id",
    requireAuth,
    requirePermission("conversations:read"),
    async (req, res) => {
      const [att] = await db
        .select()
        .from(messageAttachments)
        .where(eq(messageAttachments.id, String(req.params.id)))
        .limit(1);

      if (!att || att.downloadStatus !== "stored" || !att.storageKey) {
        res.status(404).json({
          error: att?.errorMessage ?? "Media file unavailable in storage"
        });
        return;
      }

      const buf = await storage.getObject(att.storageDriver, att.storageKey);
      res.setHeader("Content-Type", att.mimeType || "application/octet-stream");
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (att.fileName) {
        const safeName = att.fileName.replace(/["\r\n]/g, "_");
        res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
      }
      res.send(buf);
    }
  );

  return router;
}

import crypto from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { runImportSchema } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { recordAuditLog } from "../services/audit.service.js";
import type { ImportService, ParsedWorkbook } from "../services/import.service.js";

const fileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }
});

interface CachedWorkbookSession {
  workbook: ParsedWorkbook;
  expiresAt: number;
}

export function createImportsRouter(
  db: AppDb,
  config: AppConfig,
  importService: ImportService
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);
  const sessions = new Map<string, CachedWorkbookSession>();

  const storeSession = (workbook: ParsedWorkbook): string => {
    const now = Date.now();
    for (const [k, v] of sessions.entries()) {
      if (v.expiresAt < now) sessions.delete(k);
    }
    if (sessions.size >= 10) {
      const oldestKey = sessions.keys().next().value;
      if (oldestKey) sessions.delete(oldestKey);
    }
    const id = crypto.randomUUID();
    sessions.set(id, { workbook, expiresAt: now + 30 * 60 * 1000 });
    return id;
  };

  router.post(
    "/imports/inspect-file",
    requireAuth,
    requirePermission("imports:execute"),
    fileUpload.single("file"),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: "Please upload an .xlsx or .csv file." });
        return;
      }
      try {
        const workbook = await importService.parseUploadedFile(
          req.file.buffer,
          req.file.originalname
        );
        const sessionId = storeSession(workbook);
        const inspection = importService.inspectWorkbook(workbook);
        res.json({ sessionId, inspection });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : "Failed to parse spreadsheet file"
        });
      }
    }
  );

  router.post(
    "/imports/inspect-gsheets",
    requireAuth,
    requirePermission("imports:execute"),
    async (req, res) => {
      const spreadsheetId =
        typeof (req.body as { spreadsheetId?: string })?.spreadsheetId === "string"
          ? (req.body as { spreadsheetId?: string }).spreadsheetId
          : undefined;
      try {
        const workbook = await importService.fetchGoogleSpreadsheet(spreadsheetId);
        const sessionId = storeSession(workbook);
        const inspection = importService.inspectWorkbook(workbook);
        res.json({ sessionId, inspection });
      } catch (err) {
        res.status(422).json({
          error:
            err instanceof Error
              ? err.message
              : "Failed to read Google Spreadsheet"
        });
      }
    }
  );

  router.post(
    "/imports/run/:sessionId",
    requireAuth,
    requirePermission("imports:execute"),
    async (req: AuthenticatedRequest, res) => {
      const session = sessions.get(String(req.params.sessionId));
      if (!session || session.expiresAt < Date.now()) {
        res.status(404).json({
          error: "Import inspection session expired. Please re-inspect the file or Google Sheet."
        });
        return;
      }

      const parsed = runImportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid import configuration", issues: parsed.error.issues });
        return;
      }

      try {
        const summary = await importService.executeImport({
          workbook: session.workbook,
          sheetName: parsed.data.sheetName,
          importKind: parsed.data.importKind,
          columnMapping: parsed.data.columnMapping,
          dryRun: parsed.data.dryRun,
          actorUserId: req.user!.id
        });

        if (!parsed.data.dryRun) {
          await recordAuditLog(db, {
            actorUserId: req.user!.id,
            actorEmail: req.user!.email,
            action: "import.executed",
            resourceType: "import_job",
            resourceId: summary.jobId,
            details: {
              sheetName: summary.sheetName,
              importKind: summary.importKind,
              messagesImported: summary.messagesToImport,
              duplicateRows: summary.duplicateRows,
              invalidRows: summary.invalidRows
            },
            ipAddress: req.ip
          });
        }

        res.json({ summary });
      } catch (err) {
        res.status(422).json({
          error: err instanceof Error ? err.message : "Import execution failed"
        });
      }
    }
  );

  router.get(
    "/imports/jobs",
    requireAuth,
    requirePermission("imports:execute"),
    async (_req, res) => {
      const jobs = await importService.listImportJobs();
      res.json({ jobs });
    }
  );

  return router;
}

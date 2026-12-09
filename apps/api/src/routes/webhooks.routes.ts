import crypto from "node:crypto";
import { Router, type Request } from "express";
import { desc } from "drizzle-orm";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { webhookEvents } from "../db/schema.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import type { WebhookService } from "../services/webhook.service.js";
import { recordAuditLog } from "../services/audit.service.js";
import { verifyHmacSha256Signature } from "../utils/crypto.js";
import { normalizePhone } from "../utils/phone.js";

export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

export function createWebhooksRouter(
  db: AppDb,
  config: AppConfig,
  webhookService: WebhookService
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  // GET /api/webhooks/whatsapp — Meta Webhook Subscription Verification
  router.get("/webhooks/whatsapp", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];

    if (!config.metaWebhookVerifyToken) {
      res.status(503).send("Webhook verify token not configured");
      return;
    }

    if (mode === "subscribe" && token === config.metaWebhookVerifyToken && typeof challenge === "string") {
      res.status(200).type("text/plain").send(challenge);
      return;
    }

    res.status(403).send("Forbidden: Verification Token Mismatch");
  });

  // POST /api/webhooks/whatsapp — Direct Meta Cloud API Webhook with X-Hub-Signature-256
  router.post("/webhooks/whatsapp", async (req: RawBodyRequest, res) => {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

    if (!config.metaAppSecret) {
      res.status(503).json({
        error: "META_APP_SECRET is not configured; refusing unverified direct webhook."
      });
      return;
    }

    const sigHeader = req.headers["x-hub-signature-256"];
    const signatureValid = verifyHmacSha256Signature(
      rawBody,
      typeof sigHeader === "string" ? sigHeader : undefined,
      config.metaAppSecret
    );

    if (!signatureValid) {
      res.status(401).json({ error: "Invalid X-Hub-Signature-256 signature" });
      return;
    }

    const payload =
      typeof req.body === "object" && req.body !== null && !Buffer.isBuffer(req.body)
        ? (req.body as Record<string, unknown>)
        : (JSON.parse(rawBody.toString("utf8")) as Record<string, unknown>);

    // Durably store event BEFORE sending 200 ACK
    const eventId = await webhookService.enqueueWebhookEvent({
      source: "meta_direct",
      rawBody,
      payload,
      signatureValid: true
    });

    res.status(200).json({ status: "received", eventId });
  });

  // POST /api/webhooks/whatsapp/forward — Safe Parallel Migration Endpoint from Google Apps Script
  router.post("/webhooks/whatsapp/forward", async (req: RawBodyRequest, res) => {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

    if (!config.appsScriptForwardSecret) {
      res.status(503).json({ error: "APPS_SCRIPT_FORWARD_SECRET is not configured" });
      return;
    }

    const sigHeader = req.headers["x-forwarding-signature"];
    const signatureValid = verifyHmacSha256Signature(
      rawBody,
      typeof sigHeader === "string" ? sigHeader : undefined,
      config.appsScriptForwardSecret
    );

    if (!signatureValid) {
      res.status(401).json({ error: "Invalid X-Forwarding-Signature" });
      return;
    }

    const payload =
      typeof req.body === "object" && req.body !== null && !Buffer.isBuffer(req.body)
        ? (req.body as Record<string, unknown>)
        : (JSON.parse(rawBody.toString("utf8")) as Record<string, unknown>);

    const eventId = await webhookService.enqueueWebhookEvent({
      source: "apps_script_forward",
      rawBody,
      payload,
      signatureValid: true
    });

    res.status(200).json({ status: "forwarded_received", eventId });
  });

  // Built-in Webhook Testing Utility (does not send any real Meta messages)
  router.post(
    "/webhooks/whatsapp/simulate",
    requireAuth,
    requirePermission("settings:manage"),
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as {
        kind?: "incoming_text" | "status_update" | "raw_payload";
        phone?: string;
        name?: string;
        text?: string;
        whatsappMessageId?: string;
        status?: "sent" | "delivered" | "read" | "failed";
        errorMessage?: string;
        rawPayload?: Record<string, unknown>;
      };

      const nowSec = Math.floor(Date.now() / 1000).toString();
      const phone = normalizePhone(body.phone || "919999000111");
      const wamid = body.whatsappMessageId || `wamid.sim.${crypto.randomUUID()}`;

      let payload: Record<string, unknown>;
      if (body.kind === "raw_payload" && body.rawPayload) {
        payload = body.rawPayload;
      } else if (body.kind === "status_update") {
        payload = {
          object: "whatsapp_business_account",
          entry: [
            {
              id: config.metaWabaId ?? "SIM_WABA",
              changes: [
                {
                  field: "messages",
                  value: {
                    messaging_product: "whatsapp",
                    statuses: [
                      {
                        id: wamid,
                        status: body.status ?? "delivered",
                        timestamp: nowSec,
                        recipient_id: phone,
                        ...(body.status === "failed"
                          ? {
                              errors: [
                                {
                                  code: 131047,
                                  title: "Re-engagement message",
                                  message:
                                    body.errorMessage ||
                                    "More than 24 hours have passed since the customer last replied."
                                }
                              ]
                            }
                          : {})
                      }
                    ]
                  }
                }
              ]
            }
          ]
        };
      } else {
        payload = {
          object: "whatsapp_business_account",
          entry: [
            {
              id: config.metaWabaId ?? "SIM_WABA",
              changes: [
                {
                  field: "messages",
                  value: {
                    messaging_product: "whatsapp",
                    metadata: {
                      display_phone_number: config.metaDisplayPhone ?? "910000000000",
                      phone_number_id: config.metaPhoneNumberId ?? "SIM_PHONE_ID"
                    },
                    contacts: [{ profile: { name: body.name || "Test Guest" }, wa_id: phone }],
                    messages: [
                      {
                        from: phone,
                        id: wamid,
                        timestamp: nowSec,
                        type: "text",
                        text: { body: body.text || "Hi! Is the cafe open today?" }
                      }
                    ]
                  }
                }
              ]
            }
          ]
        };
      }

      const raw = JSON.stringify(payload);
      const eventId = await webhookService.enqueueWebhookEvent({
        source: "test_simulator",
        rawBody: raw,
        payload,
        signatureValid: true
      });
      await webhookService.drainPendingEvents();

      await recordAuditLog(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: "webhook.simulated",
        resourceType: "webhook_event",
        resourceId: eventId,
        details: { kind: body.kind ?? "incoming_text", phone }
      });

      res.status(200).json({ status: "simulated", eventId, whatsappMessageId: wamid });
    }
  );

  router.get(
    "/webhooks/events",
    requireAuth,
    requirePermission("settings:read"),
    async (_req, res) => {
      const rows = await db
        .select({
          id: webhookEvents.id,
          source: webhookEvents.source,
          eventType: webhookEvents.eventType,
          signatureValid: webhookEvents.signatureValid,
          status: webhookEvents.status,
          attempts: webhookEvents.attempts,
          lastError: webhookEvents.lastError,
          receivedAt: webhookEvents.receivedAt,
          processedAt: webhookEvents.processedAt,
          retainUntil: webhookEvents.retainUntil
        })
        .from(webhookEvents)
        .orderBy(desc(webhookEvents.receivedAt))
        .limit(100);
      res.json({ events: rows });
    }
  );

  return router;
}

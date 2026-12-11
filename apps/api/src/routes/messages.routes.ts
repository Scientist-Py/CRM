import { Router } from "express";
import { eq } from "drizzle-orm";
import {
  sendMediaMessageSchema,
  sendReactionMessageSchema,
  sendTemplateMessageSchema,
  sendTextMessageSchema
} from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  conversations,
  customers,
  messageAttachments,
  messages,
  whatsappTemplates
} from "../db/schema.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { computeServiceWindow } from "../services/conversation.service.js";
import {
  ensureCustomerAndConversation,
  recalculateCustomerAndConversationStats
} from "../services/customer.service.js";
import type { RealtimeBus } from "../services/realtime.service.js";
import type { WhatsAppService } from "../services/whatsapp.service.js";

async function resolveConversationTarget(
  db: AppDb,
  target: { conversationId?: string; customerId?: string; phone?: string }
) {
  if (target.conversationId) {
    const rows = await db
      .select({ conv: conversations, cust: customers })
      .from(conversations)
      .innerJoin(customers, eq(conversations.customerId, customers.id))
      .where(eq(conversations.id, target.conversationId))
      .limit(1);
    if (!rows[0]) throw new Error("Conversation not found");
    return rows[0];
  }
  if (target.customerId) {
    const [cust] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, target.customerId))
      .limit(1);
    if (!cust) throw new Error("Customer not found");
    const ensured = await ensureCustomerAndConversation(db, { phone: cust.phone });
    return { conv: ensured.conversation, cust: ensured.customer };
  }
  if (target.phone) {
    const ensured = await ensureCustomerAndConversation(db, { phone: target.phone });
    return { conv: ensured.conversation, cust: ensured.customer };
  }
  throw new Error("conversationId, customerId, or phone is required.");
}

export function createMessagesRouter(
  db: AppDb,
  config: AppConfig,
  whatsapp: WhatsAppService,
  realtime: RealtimeBus
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.post(
    "/messages/text",
    requireAuth,
    requirePermission("messages:send"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = sendTextMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid text message payload", issues: parsed.error.issues });
        return;
      }

      const { conv, cust } = await resolveConversationTarget(db, parsed.data);
      const win = computeServiceWindow(conv.lastIncomingAt);
      if (!win.open && !config.whatsappTestMode) {
        res.status(422).json({
          error:
            "24-hour Meta customer service window is closed for this customer. Send an approved WhatsApp template message instead."
        });
        return;
      }

      let replyToWamid: string | null = null;
      if (parsed.data.replyToMessageId) {
        const [parent] = await db
          .select({ whatsappMessageId: messages.whatsappMessageId })
          .from(messages)
          .where(eq(messages.id, parsed.data.replyToMessageId))
          .limit(1);
        replyToWamid = parent?.whatsappMessageId ?? null;
      }

      const apiRes = await whatsapp.sendText({
        to: cust.phone,
        text: parsed.data.text,
        replyToWamid
      });

      const [saved] = await db
        .insert(messages)
        .values({
          conversationId: conv.id,
          customerId: cust.id,
          whatsappMessageId: apiRes.whatsappMessageId || null,
          direction: "outgoing",
          messageType: "text",
          source: apiRes.simulated ? "test_simulator" : "crm_outbound",
          isHistorical: false,
          bodyText: parsed.data.text,
          status: apiRes.status,
          failureReason: apiRes.errorMessage ?? null,
          failureCode: apiRes.errorCode ?? null,
          replyToMessageId: parsed.data.replyToMessageId ?? null,
          replyToWamid,
          staffUserId: req.user!.id,
          staffName: req.user!.name,
          rawMetadata: apiRes.rawResponse ?? null,
          originalTimestamp: new Date()
        })
        .returning();

      await recalculateCustomerAndConversationStats(db, cust.id);

      realtime.emit("message.created", {
        conversationId: conv.id,
        customerId: cust.id,
        messageId: saved.id,
        direction: "outgoing"
      });
      realtime.emit("conversation.updated", { conversationId: conv.id });

      res.status(apiRes.status === "failed" ? 502 : 201).json({
        ...(apiRes.status === "failed"
          ? { error: apiRes.errorMessage || "WhatsApp text delivery failed." }
          : {}),
        message: saved,
        simulated: apiRes.simulated
      });
    }
  );

  router.post(
    "/messages/media",
    requireAuth,
    requirePermission("messages:send"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = sendMediaMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid media message payload", issues: parsed.error.issues });
        return;
      }

      const { conv, cust } = await resolveConversationTarget(db, parsed.data);
      const win = computeServiceWindow(conv.lastIncomingAt);
      if (!win.open && !config.whatsappTestMode) {
        res.status(422).json({
          error:
            "24-hour Meta customer service window is closed for this customer. Send an approved WhatsApp template message instead."
        });
        return;
      }

      let replyToWamid: string | null = null;
      if (parsed.data.replyToMessageId) {
        const [parent] = await db
          .select({ whatsappMessageId: messages.whatsappMessageId })
          .from(messages)
          .where(eq(messages.id, parsed.data.replyToMessageId))
          .limit(1);
        replyToWamid = parent?.whatsappMessageId ?? null;
      }

      const apiRes = await whatsapp.sendMedia({
        to: cust.phone,
        mediaKind: parsed.data.mediaKind,
        attachmentId: parsed.data.attachmentId,
        caption: parsed.data.caption,
        replyToWamid,
        isVoiceNote: parsed.data.isVoiceNote
      });

      const msgType =
        parsed.data.mediaKind === "audio" && parsed.data.isVoiceNote
          ? "voice"
          : parsed.data.mediaKind;

      const [saved] = await db
        .insert(messages)
        .values({
          conversationId: conv.id,
          customerId: cust.id,
          whatsappMessageId: apiRes.whatsappMessageId || null,
          direction: "outgoing",
          messageType: msgType,
          source: apiRes.simulated ? "test_simulator" : "crm_outbound",
          isHistorical: false,
          bodyText: parsed.data.caption ?? `[${msgType}]`,
          status: apiRes.status,
          failureReason: apiRes.errorMessage ?? null,
          failureCode: apiRes.errorCode ?? null,
          replyToMessageId: parsed.data.replyToMessageId ?? null,
          replyToWamid,
          staffUserId: req.user!.id,
          staffName: req.user!.name,
          rawMetadata: apiRes.rawResponse ?? null,
          originalTimestamp: new Date()
        })
        .returning();

      await db
        .update(messageAttachments)
        .set({ messageId: saved.id })
        .where(eq(messageAttachments.id, parsed.data.attachmentId));

      await recalculateCustomerAndConversationStats(db, cust.id);

      realtime.emit("message.created", {
        conversationId: conv.id,
        customerId: cust.id,
        messageId: saved.id,
        direction: "outgoing"
      });
      realtime.emit("conversation.updated", { conversationId: conv.id });

      res.status(apiRes.status === "failed" ? 502 : 201).json({
        ...(apiRes.status === "failed"
          ? { error: apiRes.errorMessage || "WhatsApp text delivery failed." }
          : {}),
        message: saved,
        simulated: apiRes.simulated
      });
    }
  );

  router.post(
    "/messages/template",
    requireAuth,
    requirePermission("messages:send"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = sendTemplateMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid template payload", issues: parsed.error.issues });
        return;
      }

      const [tpl] = await db
        .select()
        .from(whatsappTemplates)
        .where(eq(whatsappTemplates.id, parsed.data.templateId))
        .limit(1);

      if (!tpl) {
        res.status(404).json({ error: "Template not found" });
        return;
      }
      if (tpl.status.toUpperCase() !== "APPROVED") {
        res.status(422).json({
          error: `Template '${tpl.name}' cannot be sent because its Meta status is '${tpl.status}' (must be APPROVED).`
        });
        return;
      }

      const headerKind = tpl.headerType?.toUpperCase() ?? "";
      if (
        ["IMAGE", "VIDEO", "DOCUMENT"].includes(headerKind) &&
        !parsed.data.headerMediaUrl &&
        !parsed.data.headerAttachmentId
      ) {
        res.status(400).json({
          error: `Template '${tpl.name}' requires a ${headerKind} header file or HTTPS URL before sending.`
        });
        return;
      }

      const { conv, cust } = await resolveConversationTarget(db, parsed.data);
      const renderedBody = tpl.bodyText.replace(/\{\{([^}]+)\}\}/g, (_, k: string) => {
        const key = k.trim();
        return parsed.data.variables[key] ?? `{{${key}}}`;
      });

      const apiRes = await whatsapp.sendTemplate({
        to: cust.phone,
        templateName: tpl.name,
        language: tpl.language,
        variables: parsed.data.variables,
        variableKeys: tpl.variables,
        headerType: tpl.headerType,
        headerMediaUrl: parsed.data.headerMediaUrl,
        headerAttachmentId: parsed.data.headerAttachmentId
      });

      const [saved] = await db
        .insert(messages)
        .values({
          conversationId: conv.id,
          customerId: cust.id,
          whatsappMessageId: apiRes.whatsappMessageId || null,
          direction: "outgoing",
          messageType: "template",
          source: apiRes.simulated ? "test_simulator" : "crm_outbound",
          isHistorical: false,
          bodyText: renderedBody,
          templateName: tpl.name,
          templateLanguage: tpl.language,
          status: apiRes.status,
          failureReason: apiRes.errorMessage ?? null,
          failureCode: apiRes.errorCode ?? null,
          staffUserId: req.user!.id,
          staffName: req.user!.name,
          rawMetadata: {
            ...(apiRes.rawResponse ?? {}),
            templateRequest: {
              variables: parsed.data.variables,
              headerMediaUrl: parsed.data.headerMediaUrl,
              headerAttachmentId: parsed.data.headerAttachmentId
            }
          },
          originalTimestamp: new Date()
        })
        .returning();

      await recalculateCustomerAndConversationStats(db, cust.id);

      realtime.emit("message.created", {
        conversationId: conv.id,
        customerId: cust.id,
        messageId: saved.id,
        direction: "outgoing"
      });
      realtime.emit("conversation.updated", { conversationId: conv.id });

      res.status(apiRes.status === "failed" ? 502 : 201).json({
        ...(apiRes.status === "failed"
          ? { error: apiRes.errorMessage || "WhatsApp text delivery failed." }
          : {}),
        message: saved,
        simulated: apiRes.simulated
      });
    }
  );

  router.post(
    "/messages/reaction",
    requireAuth,
    requirePermission("messages:send"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = sendReactionMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid reaction payload", issues: parsed.error.issues });
        return;
      }

      const { conv, cust } = await resolveConversationTarget(db, {
        conversationId: parsed.data.conversationId
      });
      const win = computeServiceWindow(conv.lastIncomingAt);
      if (!win.open && !config.whatsappTestMode) {
        res.status(422).json({
          error: "24-hour Meta customer service window is closed; reactions require an open window."
        });
        return;
      }

      const [target] = await db
        .select()
        .from(messages)
        .where(eq(messages.id, parsed.data.targetMessageId))
        .limit(1);

      if (!target || !target.whatsappMessageId) {
        res.status(422).json({
          error: "Target message has no Meta message ID (wamid) to react to."
        });
        return;
      }

      const apiRes = await whatsapp.sendReaction({
        to: cust.phone,
        targetWamid: target.whatsappMessageId,
        emoji: parsed.data.emoji
      });

      const [saved] = await db
        .insert(messages)
        .values({
          conversationId: conv.id,
          customerId: cust.id,
          whatsappMessageId: apiRes.whatsappMessageId || null,
          direction: "outgoing",
          messageType: "reaction",
          source: apiRes.simulated ? "test_simulator" : "crm_outbound",
          isHistorical: false,
          bodyText: parsed.data.emoji
            ? `Reacted ${parsed.data.emoji}`
            : "Removed reaction",
          status: apiRes.status,
          failureReason: apiRes.errorMessage ?? null,
          failureCode: apiRes.errorCode ?? null,
          replyToMessageId: target.id,
          replyToWamid: target.whatsappMessageId,
          staffUserId: req.user!.id,
          staffName: req.user!.name,
          rawMetadata: apiRes.rawResponse ?? null,
          originalTimestamp: new Date()
        })
        .returning();

      await recalculateCustomerAndConversationStats(db, cust.id);
      realtime.emit("message.created", {
        conversationId: conv.id,
        customerId: cust.id,
        messageId: saved.id,
        direction: "outgoing"
      });
      realtime.emit("conversation.updated", { conversationId: conv.id });

      res.status(apiRes.status === "failed" ? 502 : 201).json({
        ...(apiRes.status === "failed"
          ? { error: apiRes.errorMessage || "WhatsApp text delivery failed." }
          : {}),
        message: saved,
        simulated: apiRes.simulated
      });
    }
  );

  router.post(
    "/messages/:id/retry",
    requireAuth,
    requirePermission("messages:send"),
    async (req: AuthenticatedRequest, res) => {
      const [msg] = await db
        .select()
        .from(messages)
        .where(eq(messages.id, String(req.params.id)))
        .limit(1);

      if (!msg) {
        res.status(404).json({ error: "Message not found" });
        return;
      }
      if (msg.direction !== "outgoing" || msg.status !== "failed") {
        res.status(400).json({ error: "Only failed outgoing messages can be retried." });
        return;
      }

      const [cust] = await db
        .select()
        .from(customers)
        .where(eq(customers.id, msg.customerId))
        .limit(1);
      if (!cust) {
        res.status(404).json({ error: "Customer not found" });
        return;
      }

      let apiRes;
      if (msg.messageType === "template" && msg.templateName) {
        const [tpl] = await db
          .select()
          .from(whatsappTemplates)
          .where(eq(whatsappTemplates.name, msg.templateName))
          .limit(1);
        if (!tpl || tpl.status.toUpperCase() !== "APPROVED") {
          res.status(422).json({ error: "Template no longer exists or is not APPROVED." });
          return;
        }
        const savedReq = (
          msg.rawMetadata as {
            templateRequest?: {
              variables?: Record<string, string>;
              headerMediaUrl?: string;
              headerAttachmentId?: string;
            };
          } | null
        )?.templateRequest;
        apiRes = await whatsapp.sendTemplate({
          to: cust.phone,
          templateName: tpl.name,
          language: tpl.language,
          variables: savedReq?.variables ?? {},
          variableKeys: tpl.variables,
          headerType: tpl.headerType,
          headerMediaUrl: savedReq?.headerMediaUrl,
          headerAttachmentId: savedReq?.headerAttachmentId
        });
      } else if (["image", "video", "audio", "voice", "document", "sticker"].includes(msg.messageType)) {
        const [att] = await db
          .select()
          .from(messageAttachments)
          .where(eq(messageAttachments.messageId, msg.id))
          .limit(1);
        if (!att) {
          res.status(422).json({ error: "Original attachment missing; cannot retry media send." });
          return;
        }
        const mediaKind = msg.messageType === "voice" ? "audio" : (msg.messageType as "image" | "video" | "audio" | "document" | "sticker");
        apiRes = await whatsapp.sendMedia({
          to: cust.phone,
          mediaKind,
          attachmentId: att.id,
          caption: msg.bodyText ?? undefined,
          isVoiceNote: msg.messageType === "voice"
        });
      } else {
        apiRes = await whatsapp.sendText({
          to: cust.phone,
          text: msg.bodyText ?? ""
        });
      }

      const [updated] = await db
        .update(messages)
        .set({
          whatsappMessageId: apiRes.whatsappMessageId || msg.whatsappMessageId,
          status: apiRes.status,
          failureReason: apiRes.errorMessage ?? null,
          failureCode: apiRes.errorCode ?? null,
          staffUserId: req.user!.id,
          staffName: req.user!.name,
          updatedAt: new Date()
        })
        .where(eq(messages.id, msg.id))
        .returning();

      await recalculateCustomerAndConversationStats(db, cust.id);
      realtime.emit("message.updated", {
        conversationId: msg.conversationId,
        messageId: msg.id,
        status: updated.status
      });

      res.json({ message: updated, simulated: apiRes.simulated });
    }
  );

  return router;
}

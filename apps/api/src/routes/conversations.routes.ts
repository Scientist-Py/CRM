import { Router } from "express";
import { eq } from "drizzle-orm";
import { conversationFilterSchema, updateConversationSchema } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { conversations } from "../db/schema.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import {
  exportConversationTranscript,
  getConversationMessages,
  listConversations,
  markConversationRead
} from "../services/conversation.service.js";
import { ensureCustomerAndConversation } from "../services/customer.service.js";
import type { RealtimeBus } from "../services/realtime.service.js";
import { z } from "zod";

const startConvSchema = z.object({
  phone: z.string().min(7).max(24),
  name: z.string().max(160).optional()
});

export function createConversationsRouter(
  db: AppDb,
  config: AppConfig,
  realtime: RealtimeBus
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.get(
    "/conversations",
    requireAuth,
    requirePermission("conversations:read"),
    async (req, res) => {
      const parsed = conversationFilterSchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid filter parameters", issues: parsed.error.issues });
        return;
      }
      const items = await listConversations(db, parsed.data);
      res.json({ conversations: items });
    }
  );

  router.post(
    "/conversations/start",
    requireAuth,
    requirePermission("messages:send"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = startConvSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid phone/name", issues: parsed.error.issues });
        return;
      }
      try {
        const { customer, conversation } = await ensureCustomerAndConversation(db, {
          phone: parsed.data.phone,
          name: parsed.data.name
        });
        realtime.emit("conversation.updated", { conversationId: conversation.id });
        res.status(201).json({ customer, conversation });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Invalid phone" });
      }
    }
  );

  router.get(
    "/conversations/:id/messages",
    requireAuth,
    requirePermission("conversations:read"),
    async (req, res) => {
      const search = typeof req.query.search === "string" ? req.query.search : undefined;
      const items = await getConversationMessages(db, String(req.params.id), { search });
      res.json({ messages: items });
    }
  );

  router.patch(
    "/conversations/:id",
    requireAuth,
    requirePermission("conversations:read"),
    async (req, res) => {
      const parsed = updateConversationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid conversation update", issues: parsed.error.issues });
        return;
      }

      const id = String(req.params.id);
      if (parsed.data.markRead) {
        await markConversationRead(db, id);
      }

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (parsed.data.isPinned !== undefined) patch.isPinned = parsed.data.isPinned;
      if (parsed.data.isMuted !== undefined) patch.isMuted = parsed.data.isMuted;
      if (parsed.data.isArchived !== undefined) patch.isArchived = parsed.data.isArchived;
      if (parsed.data.isStarred !== undefined) patch.isStarred = parsed.data.isStarred;

      const [updated] = await db
        .update(conversations)
        .set(patch)
        .where(eq(conversations.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: "Conversation not found" });
        return;
      }

      realtime.emit("conversation.updated", { conversationId: id });
      res.json({ conversation: updated });
    }
  );

  router.get(
    "/conversations/:id/export",
    requireAuth,
    requirePermission("customers:export"),
    async (req, res) => {
      const data = await exportConversationTranscript(db, String(req.params.id));
      if (!data) {
        res.status(404).json({ error: "Conversation not found" });
        return;
      }
      const format = req.query.format === "csv" ? "csv" : "json";
      if (format === "csv") {
        const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const lines = [
          ["id", "whatsappMessageId", "direction", "messageType", "status", "source", "isHistorical", "bodyText", "templateName", "originalTimestamp"].join(",")
        ];
        for (const m of data.messages) {
          lines.push(
            [
              m.id,
              m.whatsappMessageId ?? "",
              m.direction,
              m.messageType,
              m.status,
              m.source,
              m.isHistorical,
              m.bodyText ?? "",
              m.templateName ?? "",
              m.originalTimestamp
            ]
              .map(esc)
              .join(",")
          );
        }
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="conversation-${req.params.id}.csv"`);
        res.send(lines.join("\n"));
        return;
      }

      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Disposition", `attachment; filename="conversation-${req.params.id}.json"`);
      res.send(JSON.stringify(data, null, 2));
    }
  );

  return router;
}

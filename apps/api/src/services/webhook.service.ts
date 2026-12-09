import { and, asc, eq, lt, sql } from "drizzle-orm";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  campaignRecipients,
  campaigns,
  conversations,
  messageAttachments,
  messageStatusEvents,
  messages,
  webhookEvents
} from "../db/schema.js";
import {
  ensureCustomerAndConversation,
  recalculateCustomerAndConversationStats,
  setPhoneOptInStatus
} from "./customer.service.js";
import type { RealtimeBus } from "./realtime.service.js";
import type { WhatsAppService } from "./whatsapp.service.js";
import { sha256Hex } from "../utils/crypto.js";
import { logError, logInfo } from "../utils/logger.js";
import { normalizePhone } from "../utils/phone.js";

const STATUS_RANK: Record<string, number> = {
  scheduled: 0,
  accepted: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 99
};

const STOP_KEYWORDS = new Set(["STOP", "UNSUBSCRIBE", "STOP ALL", "CANCEL", "OPTOUT", "OPT OUT"]);
const START_KEYWORDS = new Set(["START", "SUBSCRIBE", "OPTIN", "OPT IN", "UNSTOP"]);

export class WebhookService {
  private processing = false;
  private workerTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: AppDb,
    private readonly config: AppConfig,
    private readonly whatsapp: WhatsAppService,
    private readonly realtime: RealtimeBus
  ) {}

  startBackgroundWorker(intervalMs = 2000): void {
    if (this.workerTimer) return;
    this.workerTimer = setInterval(() => {
      this.drainPendingEvents().catch((err) => logError("webhook_worker_error", err));
    }, intervalMs);
    this.workerTimer.unref();
  }

  stopBackgroundWorker(): void {
    if (this.workerTimer) {
      clearInterval(this.workerTimer);
      this.workerTimer = null;
    }
  }

  /**
   * Durably stores the raw webhook event BEFORE returning HTTP 200 ACK to Meta.
   */
  async enqueueWebhookEvent(params: {
    source: "meta_direct" | "apps_script_forward" | "test_simulator";
    rawBody: Buffer | string;
    payload: Record<string, unknown>;
    signatureValid: boolean;
  }): Promise<string> {
    const payloadHash = sha256Hex(params.rawBody);
    const retainUntil = new Date(
      Date.now() + this.config.webhookRetentionDays * 24 * 60 * 60 * 1000
    );

    const [inserted] = await this.db
      .insert(webhookEvents)
      .values({
        source: params.source,
        eventType: String(params.payload.object ?? "whatsapp_business_account"),
        payloadHash,
        signatureValid: params.signatureValid,
        rawPayload: params.payload,
        status: "pending",
        retainUntil
      })
      .returning();

    // Schedule non-blocking background processing after durable persistence
    setImmediate(() => {
      this.drainPendingEvents().catch((err) => logError("webhook_drain_error", err));
    });

    return inserted.id;
  }

  async drainPendingEvents(): Promise<number> {
    if (this.processing) return 0;
    this.processing = true;
    let processedCount = 0;

    try {
      const pending = await this.db
        .select()
        .from(webhookEvents)
        .where(
          and(
            sql`${webhookEvents.status} IN ('pending', 'retry')`,
            lt(webhookEvents.attempts, 5)
          )
        )
        .orderBy(asc(webhookEvents.receivedAt))
        .limit(25);

      for (const evt of pending) {
        try {
          await this.processPayload(evt.rawPayload, evt.source);
          await this.db
            .update(webhookEvents)
            .set({
              status: "processed",
              attempts: evt.attempts + 1,
              processedAt: new Date(),
              lastError: null
            })
            .where(eq(webhookEvents.id, evt.id));
          processedCount += 1;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const nextAttempts = evt.attempts + 1;
          await this.db
            .update(webhookEvents)
            .set({
              status: nextAttempts >= 5 ? "failed" : "retry",
              attempts: nextAttempts,
              lastError: msg
            })
            .where(eq(webhookEvents.id, evt.id));
          logError("webhook_event_process_failed", err, { eventId: evt.id, attempts: nextAttempts });
        }
      }
    } finally {
      this.processing = false;
    }

    return processedCount;
  }

  async purgeExpiredEvents(): Promise<number> {
    const now = new Date();
    const deleted = await this.db
      .delete(webhookEvents)
      .where(lt(webhookEvents.retainUntil, now))
      .returning();
    if (deleted.length > 0) {
      logInfo("webhook_events_purged", { count: deleted.length });
    }
    return deleted.length;
  }

  async processPayload(payload: Record<string, unknown>, source: string): Promise<void> {
    const entries = Array.isArray(payload.entry) ? payload.entry : [];

    for (const entry of entries) {
      const changes = Array.isArray((entry as Record<string, unknown>).changes)
        ? ((entry as Record<string, unknown>).changes as Array<Record<string, unknown>>)
        : [];

      for (const change of changes) {
        const value = change.value as Record<string, unknown> | undefined;
        if (!value) continue;

        if (Array.isArray(value.messages)) {
          const contacts = Array.isArray(value.contacts)
            ? (value.contacts as Array<Record<string, unknown>>)
            : [];
          for (const msg of value.messages as Array<Record<string, unknown>>) {
            await this.handleIncomingMessage(msg, contacts, source);
          }
        }

        if (Array.isArray(value.statuses)) {
          for (const statusObj of value.statuses as Array<Record<string, unknown>>) {
            await this.handleStatusUpdate(statusObj);
          }
        }
      }
    }
  }

  private async handleIncomingMessage(
    msg: Record<string, unknown>,
    contacts: Array<Record<string, unknown>>,
    source: string
  ): Promise<void> {
    const wamid = String(msg.id ?? "").trim();
    const fromPhone = normalizePhone(msg.from);
    if (!wamid || !fromPhone) return;

    // Idempotent deduplication by Meta whatsappMessageId
    const existingMsg = await this.db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.whatsappMessageId, wamid))
      .limit(1);
    if (existingMsg[0]) {
      return;
    }

    const contactMatch = contacts.find((c) => normalizePhone(c.wa_id) === fromPhone) ?? contacts[0];
    const profileName =
      typeof (contactMatch?.profile as Record<string, unknown> | undefined)?.name === "string"
        ? String((contactMatch?.profile as Record<string, unknown>).name)
        : undefined;

    const { customer, conversation } = await ensureCustomerAndConversation(this.db, {
      phone: fromPhone,
      name: profileName
    });

    const parsed = this.extractIncomingContent(msg);
    const tsSec = Number(msg.timestamp);
    const originalTimestamp =
      Number.isFinite(tsSec) && tsSec > 0 ? new Date(tsSec * 1000) : new Date();

    const context = (msg.context ?? {}) as Record<string, unknown>;
    const reactionObj = (msg.reaction ?? {}) as Record<string, unknown>;
    const replyToWamid =
      typeof context.id === "string"
        ? context.id
        : typeof reactionObj.message_id === "string"
          ? reactionObj.message_id
          : null;
    let replyToMessageId: string | null = null;
    if (replyToWamid) {
      const parent = await this.db
        .select({ id: messages.id })
        .from(messages)
        .where(eq(messages.whatsappMessageId, replyToWamid))
        .limit(1);
      replyToMessageId = parent[0]?.id ?? null;
    }

    const msgSource =
      source === "apps_script_forward"
        ? "apps_script_forward"
        : source === "test_simulator"
          ? "test_simulator"
          : "meta_webhook";

    const [created] = await this.db
      .insert(messages)
      .values({
        conversationId: conversation.id,
        customerId: customer.id,
        whatsappMessageId: wamid,
        direction: "incoming",
        messageType: parsed.messageType,
        source: msgSource,
        isHistorical: false,
        bodyText: parsed.bodyText,
        status: "delivered",
        replyToMessageId,
        replyToWamid,
        isForwarded: Boolean(context.forwarded),
        frequentlyForwarded: Boolean(context.frequently_forwarded),
        rawMetadata: msg,
        originalTimestamp
      })
      .returning();

    if (parsed.media) {
      const [att] = await this.db
        .insert(messageAttachments)
        .values({
          messageId: created.id,
          kind: parsed.messageType,
          mimeType: parsed.media.mimeType,
          fileName: parsed.media.fileName,
          metaMediaId: parsed.media.metaMediaId,
          sha256: parsed.media.sha256,
          downloadStatus: "pending"
        })
        .returning();

      if (parsed.media.metaMediaId) {
        // Promptly download temporary Meta media into our own object storage
        void this.whatsapp.downloadAndStoreMetaMedia(att.id, parsed.media.metaMediaId);
      }
    }

    // Opt-out / Opt-in compliance handling
    const upper = (parsed.bodyText ?? "").trim().toUpperCase();
    if (STOP_KEYWORDS.has(upper)) {
      await setPhoneOptInStatus(
        this.db,
        fromPhone,
        false,
        `Customer replied "${upper}"`,
        "whatsapp_keyword"
      );
    } else if (START_KEYWORDS.has(upper)) {
      await setPhoneOptInStatus(
        this.db,
        fromPhone,
        true,
        `Customer replied "${upper}"`,
        "whatsapp_keyword"
      );
    }

    await this.db
      .update(conversations)
      .set({
        unreadCount: sql`${conversations.unreadCount} + 1`,
        isArchived: false,
        updatedAt: new Date()
      })
      .where(eq(conversations.id, conversation.id));

    await recalculateCustomerAndConversationStats(this.db, customer.id);

    this.realtime.emit("message.created", {
      conversationId: conversation.id,
      customerId: customer.id,
      messageId: created.id,
      direction: "incoming",
      customerName: customer.name,
      preview: parsed.bodyText
    });
    this.realtime.emit("conversation.updated", { conversationId: conversation.id });
    this.realtime.emit("notification.alert", {
      kind: "incoming_message",
      title: customer.name,
      body: parsed.bodyText ?? `[${parsed.messageType}]`,
      conversationId: conversation.id,
      muted: conversation.isMuted
    });
  }

  private extractIncomingContent(msg: Record<string, unknown>): {
    messageType: string;
    bodyText: string;
    media?: {
      metaMediaId: string | null;
      mimeType: string | null;
      fileName: string | null;
      sha256: string | null;
    };
  } {
    const rawType = String(msg.type ?? "unsupported");

    if (rawType === "text") {
      const textObj = (msg.text ?? {}) as Record<string, unknown>;
      return { messageType: "text", bodyText: String(textObj.body ?? "") };
    }

    if (rawType === "image" || rawType === "video" || rawType === "document" || rawType === "sticker" || rawType === "audio") {
      const mObj = (msg[rawType] ?? {}) as Record<string, unknown>;
      const isVoice = rawType === "audio" && Boolean(mObj.voice);
      const messageType = isVoice ? "voice" : rawType;
      const caption =
        typeof mObj.caption === "string" && mObj.caption.trim()
          ? mObj.caption.trim()
          : typeof mObj.filename === "string" && mObj.filename.trim()
            ? mObj.filename.trim()
            : `[${isVoice ? "Voice note" : rawType}]`;
      return {
        messageType,
        bodyText: caption,
        media: {
          metaMediaId: mObj.id ? String(mObj.id) : null,
          mimeType: mObj.mime_type ? String(mObj.mime_type) : null,
          fileName: mObj.filename ? String(mObj.filename) : null,
          sha256: mObj.sha256 ? String(mObj.sha256) : null
        }
      };
    }

    if (rawType === "location") {
      const loc = (msg.location ?? {}) as Record<string, unknown>;
      const name = loc.name ? `${String(loc.name)} — ` : "";
      const address = loc.address ? `${String(loc.address)} ` : "";
      const coords = `(${loc.latitude ?? "?"}, ${loc.longitude ?? "?"})`;
      return {
        messageType: "location",
        bodyText: `Location: ${name}${address}${coords}`.trim()
      };
    }

    if (rawType === "contacts") {
      const list = Array.isArray(msg.contacts) ? (msg.contacts as Array<Record<string, unknown>>) : [];
      const names = list
        .map((c) => ((c.name as Record<string, unknown> | undefined)?.formatted_name as string) ?? "Contact")
        .join(", ");
      return {
        messageType: "contacts",
        bodyText: `Shared contact(s): ${names || "Contact card"}`
      };
    }

    if (rawType === "interactive") {
      const inter = (msg.interactive ?? {}) as Record<string, unknown>;
      const btnReply = inter.button_reply as Record<string, unknown> | undefined;
      const listReply = inter.list_reply as Record<string, unknown> | undefined;
      const nfmReply = inter.nfm_reply as Record<string, unknown> | undefined;
      if (btnReply) {
        return {
          messageType: "interactive",
          bodyText: String(btnReply.title ?? btnReply.id ?? "[Button reply]")
        };
      }
      if (listReply) {
        return {
          messageType: "interactive",
          bodyText: `${listReply.title ?? "Option"}${listReply.description ? ` — ${listReply.description}` : ""}`
        };
      }
      if (nfmReply) {
        return {
          messageType: "interactive",
          bodyText: String(nfmReply.body ?? "[Flow response]")
        };
      }
      return { messageType: "interactive", bodyText: "[Interactive reply]" };
    }

    if (rawType === "button") {
      const btn = (msg.button ?? {}) as Record<string, unknown>;
      return {
        messageType: "button",
        bodyText: String(btn.text ?? btn.payload ?? "[Button response]")
      };
    }

    if (rawType === "reaction") {
      const react = (msg.reaction ?? {}) as Record<string, unknown>;
      const emoji = react.emoji ? String(react.emoji) : "removed reaction";
      return {
        messageType: "reaction",
        bodyText: `Reacted ${emoji}`
      };
    }

    const errors = Array.isArray(msg.errors) ? (msg.errors as Array<Record<string, unknown>>) : [];
    const detail = errors[0]?.title ?? errors[0]?.message ?? `Unsupported message type: ${rawType}`;
    return {
      messageType: "unsupported",
      bodyText: `[Unsupported: ${String(detail)}]`
    };
  }

  private async handleStatusUpdate(statusObj: Record<string, unknown>): Promise<void> {
    const wamid = String(statusObj.id ?? "").trim();
    const status = String(statusObj.status ?? "").trim().toLowerCase();
    if (!wamid || !status) return;

    const tsSec = Number(statusObj.timestamp);
    const eventTimestamp =
      Number.isFinite(tsSec) && tsSec > 0 ? new Date(tsSec * 1000) : new Date();

    const errors = Array.isArray(statusObj.errors)
      ? (statusObj.errors as Array<Record<string, unknown>>)
      : [];
    const err0 = errors[0];
    const errorCode = err0?.code !== undefined ? String(err0.code) : null;
    const errorTitle = err0?.title ? String(err0.title) : null;
    const errorMessage = err0?.message
      ? String(err0.message)
      : err0?.error_data && typeof (err0.error_data as Record<string, unknown>).details === "string"
        ? String((err0.error_data as Record<string, unknown>).details)
        : errorTitle;

    const [msg] = await this.db
      .select()
      .from(messages)
      .where(eq(messages.whatsappMessageId, wamid))
      .limit(1);

    // Idempotent insert into message_status_events
    const existingEvent = await this.db
      .select({ id: messageStatusEvents.id })
      .from(messageStatusEvents)
      .where(
        and(
          eq(messageStatusEvents.whatsappMessageId, wamid),
          eq(messageStatusEvents.status, status),
          eq(messageStatusEvents.eventTimestamp, eventTimestamp)
        )
      )
      .limit(1);

    if (!existingEvent[0]) {
      await this.db.insert(messageStatusEvents).values({
        messageId: msg?.id ?? null,
        whatsappMessageId: wamid,
        status,
        errorCode,
        errorTitle,
        errorMessage,
        rawPayload: statusObj,
        eventTimestamp
      });
    }

    if (msg) {
      const currentRank = STATUS_RANK[msg.status] ?? 0;
      const incomingRank = STATUS_RANK[status] ?? 0;

      // Update status monotonically (or whenever failed occurs)
      if (status === "failed" || incomingRank >= currentRank) {
        await this.db
          .update(messages)
          .set({
            status,
            failureReason: status === "failed" ? errorMessage ?? msg.failureReason : msg.failureReason,
            failureCode: status === "failed" ? errorCode ?? msg.failureCode : msg.failureCode,
            updatedAt: new Date()
          })
          .where(eq(messages.id, msg.id));

        await recalculateCustomerAndConversationStats(this.db, msg.customerId);

        this.realtime.emit("message.updated", {
          conversationId: msg.conversationId,
          messageId: msg.id,
          whatsappMessageId: wamid,
          status,
          failureReason: errorMessage
        });

        if (status === "failed") {
          this.realtime.emit("notification.alert", {
            kind: "message_failed",
            title: "Message Delivery Failed",
            body: errorMessage ?? errorTitle ?? `Failed (${errorCode ?? "unknown"})`,
            conversationId: msg.conversationId
          });
        }
      }
    }

    // Update campaign recipient tracking if applicable
    const [recipient] = await this.db
      .select()
      .from(campaignRecipients)
      .where(eq(campaignRecipients.whatsappMessageId, wamid))
      .limit(1);

    if (recipient) {
      const patch: Record<string, unknown> = { status };
      if (status === "failed" && errorMessage) {
        patch.errorMessage = errorMessage;
      }
      await this.db
        .update(campaignRecipients)
        .set(patch)
        .where(eq(campaignRecipients.id, recipient.id));

      // Recompute campaign aggregate counters cleanly
      const allRecipients = await this.db
        .select({ status: campaignRecipients.status })
        .from(campaignRecipients)
        .where(eq(campaignRecipients.campaignId, recipient.campaignId));

      await this.db
        .update(campaigns)
        .set({
          sentCount: allRecipients.filter((r) => ["sent", "delivered", "read"].includes(r.status)).length,
          deliveredCount: allRecipients.filter((r) => ["delivered", "read"].includes(r.status)).length,
          readCount: allRecipients.filter((r) => r.status === "read").length,
          failedCount: allRecipients.filter((r) => r.status === "failed").length,
          updatedAt: new Date()
        })
        .where(eq(campaigns.id, recipient.campaignId));

      this.realtime.emit("campaign.updated", { campaignId: recipient.campaignId });
    }
  }
}

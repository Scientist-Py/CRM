import { eq } from "drizzle-orm";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { messageAttachments, whatsappTemplates } from "../db/schema.js";
import type { StorageService } from "./storage.service.js";
import { normalizePhone } from "../utils/phone.js";
import { logWarn } from "../utils/logger.js";
import crypto from "node:crypto";

export interface SendApiResult {
  whatsappMessageId: string;
  simulated: boolean;
  status: "accepted" | "failed";
  errorCode?: string;
  errorMessage?: string;
  rawResponse?: Record<string, unknown>;
}

export class WhatsAppService {
  constructor(
    private readonly db: AppDb,
    private readonly config: AppConfig,
    private readonly storage: StorageService
  ) {}

  private get baseGraphUrl(): string {
    return `https://graph.facebook.com/${this.config.metaGraphApiVersion}`;
  }

  hasLiveCredentials(): boolean {
    return Boolean(this.config.metaAccessToken && this.config.metaPhoneNumberId);
  }

  shouldSimulateSend(recipientPhone: string): { simulate: boolean; reason?: string } {
    const normalized = normalizePhone(recipientPhone);
    if (this.config.whatsappTestMode) {
      const allowlisted =
        normalized.length > 0 && this.config.testRecipientAllowlist.includes(normalized);
      if (allowlisted && this.hasLiveCredentials()) {
        return { simulate: false };
      }
      return {
        simulate: true,
        reason: allowlisted
          ? "WHATSAPP_TEST_MODE=true and Meta credentials are not configured; simulated locally."
          : "WHATSAPP_TEST_MODE=true prevents sending live messages to non-allowlisted customers."
      };
    }

    if (!this.hasLiveCredentials()) {
      return {
        simulate: false,
        reason: "META_ACCESS_TOKEN or META_PHONE_NUMBER_ID is missing."
      };
    }

    return { simulate: false };
  }

  private async postMessagesEndpoint(
    toPhone: string,
    payload: Record<string, unknown>
  ): Promise<SendApiResult> {
    const recipient = normalizePhone(toPhone);
    if (!recipient) {
      return {
        whatsappMessageId: "",
        simulated: false,
        status: "failed",
        errorCode: "INVALID_PHONE",
        errorMessage: `Invalid destination phone number: ${toPhone}`
      };
    }

    const sim = this.shouldSimulateSend(recipient);
    if (sim.simulate) {
      return {
        whatsappMessageId: `wamid.test.${crypto.randomUUID()}`,
        simulated: true,
        status: "accepted",
        rawResponse: { simulated: true, note: sim.reason, payload }
      };
    }

    if (!this.hasLiveCredentials()) {
      return {
        whatsappMessageId: "",
        simulated: false,
        status: "failed",
        errorCode: "MISSING_CREDENTIALS",
        errorMessage:
          "Meta WhatsApp Cloud API credentials (META_ACCESS_TOKEN / META_PHONE_NUMBER_ID) are not configured."
      };
    }

    const url = `${this.baseGraphUrl}/${this.config.metaPhoneNumberId}/messages`;
    const body = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      ...payload
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.metaAccessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errObj = (json.error ?? {}) as Record<string, unknown>;
      return {
        whatsappMessageId: "",
        simulated: false,
        status: "failed",
        errorCode: String(errObj.code ?? res.status),
        errorMessage: String(errObj.message ?? `Meta Graph API error (${res.status})`),
        rawResponse: json
      };
    }

    const msgs = json.messages as Array<{ id?: string }> | undefined;
    const wamid = msgs?.[0]?.id ?? `wamid.unknown.${crypto.randomUUID()}`;
    return {
      whatsappMessageId: wamid,
      simulated: false,
      status: "accepted",
      rawResponse: json
    };
  }

  async sendText(input: {
    to: string;
    text: string;
    replyToWamid?: string | null;
  }): Promise<SendApiResult> {
    const payload: Record<string, unknown> = {
      type: "text",
      text: {
        preview_url: true,
        body: input.text
      }
    };
    if (input.replyToWamid) {
      payload.context = { message_id: input.replyToWamid };
    }
    return this.postMessagesEndpoint(input.to, payload);
  }

  async sendReaction(input: {
    to: string;
    targetWamid: string;
    emoji: string;
  }): Promise<SendApiResult> {
    return this.postMessagesEndpoint(input.to, {
      type: "reaction",
      reaction: {
        message_id: input.targetWamid,
        emoji: input.emoji
      }
    });
  }

  async uploadMediaToMeta(
    buffer: Buffer,
    mimeType: string,
    fileName: string
  ): Promise<{ mediaId: string } | { error: string }> {
    if (!this.hasLiveCredentials()) {
      return { error: "Meta credentials not configured" };
    }
    const url = `${this.baseGraphUrl}/${this.config.metaPhoneNumberId}/media`;
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", mimeType);
    const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
    form.append("file", blob, fileName);

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.metaAccessToken}`
      },
      body: form
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !json.id) {
      const errObj = (json.error ?? {}) as Record<string, unknown>;
      return { error: String(errObj.message ?? `Media upload failed (${res.status})`) };
    }
    return { mediaId: String(json.id) };
  }

  /**
   * Resolves or uploads an internal attachment to Meta's temporary media store.
   */
  private async resolveAttachmentMetaMediaId(
    attachmentId: string,
    recipientPhone: string
  ): Promise<
    | { ok: true; mediaId: string; fileName: string | null }
    | { ok: false; errorCode: string; errorMessage: string }
  > {
    const [attachment] = await this.db
      .select()
      .from(messageAttachments)
      .where(eq(messageAttachments.id, attachmentId))
      .limit(1);

    if (!attachment || !attachment.storageKey) {
      return {
        ok: false,
        errorCode: "ATTACHMENT_NOT_FOUND",
        errorMessage: "Uploaded media attachment not found in storage."
      };
    }

    const sim = this.shouldSimulateSend(recipientPhone);
    if (sim.simulate) {
      return {
        ok: true,
        mediaId: attachment.metaMediaId ?? `sim_media_${attachment.id}`,
        fileName: attachment.fileName
      };
    }

    if (!this.hasLiveCredentials()) {
      return {
        ok: false,
        errorCode: "MISSING_CREDENTIALS",
        errorMessage: "Meta credentials missing for live media upload."
      };
    }

    let mediaId = attachment.metaMediaId;
    if (!mediaId) {
      const bytes = await this.storage.getObject(attachment.storageDriver, attachment.storageKey);
      const uploadRes = await this.uploadMediaToMeta(
        bytes,
        attachment.mimeType ?? "application/octet-stream",
        attachment.fileName ?? "attachment"
      );
      if ("error" in uploadRes) {
        return {
          ok: false,
          errorCode: "MEDIA_UPLOAD_FAILED",
          errorMessage: uploadRes.error
        };
      }
      mediaId = uploadRes.mediaId;
      await this.db
        .update(messageAttachments)
        .set({ metaMediaId: mediaId })
        .where(eq(messageAttachments.id, attachment.id));
    }

    return { ok: true, mediaId, fileName: attachment.fileName };
  }

  async sendMedia(input: {
    to: string;
    mediaKind: "image" | "video" | "audio" | "document" | "sticker";
    attachmentId: string;
    caption?: string;
    replyToWamid?: string | null;
    isVoiceNote?: boolean;
  }): Promise<SendApiResult> {
    const resolved = await this.resolveAttachmentMetaMediaId(input.attachmentId, input.to);
    if (!resolved.ok) {
      return {
        whatsappMessageId: "",
        simulated: false,
        status: "failed",
        errorCode: resolved.errorCode,
        errorMessage: resolved.errorMessage
      };
    }

    const mediaObj: Record<string, unknown> = { id: resolved.mediaId };
    if (input.caption && ["image", "video", "document"].includes(input.mediaKind)) {
      mediaObj.caption = input.caption;
    }
    if (input.mediaKind === "document" && resolved.fileName) {
      mediaObj.filename = resolved.fileName;
    }
    if (input.mediaKind === "audio" && input.isVoiceNote) {
      mediaObj.voice = true;
    }

    const payload: Record<string, unknown> = {
      type: input.mediaKind,
      [input.mediaKind]: mediaObj
    };
    if (input.replyToWamid) {
      payload.context = { message_id: input.replyToWamid };
    }

    return this.postMessagesEndpoint(input.to, payload);
  }

  async sendTemplate(input: {
    to: string;
    templateName: string;
    language: string;
    variables: Record<string, string>;
    variableKeys: string[];
    headerType?: string | null;
    headerMediaUrl?: string;
    headerAttachmentId?: string;
  }): Promise<SendApiResult> {
    const components: Array<Record<string, unknown>> = [];
    const headerTypeUpper = input.headerType?.toUpperCase() ?? "";

    if (["IMAGE", "VIDEO", "DOCUMENT"].includes(headerTypeUpper)) {
      const kind = headerTypeUpper.toLowerCase();
      if (input.headerAttachmentId) {
        const resolved = await this.resolveAttachmentMetaMediaId(input.headerAttachmentId, input.to);
        if (!resolved.ok) {
          return {
            whatsappMessageId: "",
            simulated: false,
            status: "failed",
            errorCode: resolved.errorCode,
            errorMessage: resolved.errorMessage
          };
        }
        const mediaParam: Record<string, unknown> = { id: resolved.mediaId };
        if (kind === "document" && resolved.fileName) {
          mediaParam.filename = resolved.fileName;
        }
        components.push({
          type: "header",
          parameters: [{ type: kind, [kind]: mediaParam }]
        });
      } else if (input.headerMediaUrl) {
        components.push({
          type: "header",
          parameters: [{ type: kind, [kind]: { link: input.headerMediaUrl } }]
        });
      }
    }

    if (input.variableKeys.length > 0) {
      const parameters = input.variableKeys.map((key) => {
        const val = input.variables[key] ?? "";
        const isNamed = !/^\d+$/.test(key);
        return isNamed
          ? { type: "text", parameter_name: key, text: val }
          : { type: "text", text: val };
      });
      components.push({
        type: "body",
        parameters
      });
    }

    const payload: Record<string, unknown> = {
      type: "template",
      template: {
        name: input.templateName,
        language: { code: input.language },
        ...(components.length > 0 ? { components } : {})
      }
    };

    return this.postMessagesEndpoint(input.to, payload);
  }

  async downloadAndStoreMetaMedia(attachmentId: string, metaMediaId: string): Promise<void> {
    if (!this.config.metaAccessToken) {
      await this.db
        .update(messageAttachments)
        .set({
          downloadStatus: "expired_or_unavailable",
          errorMessage: "META_ACCESS_TOKEN not configured; cannot fetch temporary Meta media URL."
        })
        .where(eq(messageAttachments.id, attachmentId));
      return;
    }

    try {
      const metaRes = await fetch(`${this.baseGraphUrl}/${metaMediaId}`, {
        headers: { Authorization: `Bearer ${this.config.metaAccessToken}` }
      });
      const metaJson = (await metaRes.json().catch(() => ({}))) as Record<string, unknown>;
      if (!metaRes.ok || !metaJson.url) {
        const errMsg =
          (metaJson.error as Record<string, unknown> | undefined)?.message ??
          `Meta Media lookup returned HTTP ${metaRes.status}`;
        await this.db
          .update(messageAttachments)
          .set({
            downloadStatus: "expired_or_unavailable",
            errorMessage: String(errMsg)
          })
          .where(eq(messageAttachments.id, attachmentId));
        return;
      }

      const downloadUrl = String(metaJson.url);
      const mimeType = typeof metaJson.mime_type === "string" ? metaJson.mime_type : "application/octet-stream";

      const binRes = await fetch(downloadUrl, {
        headers: { Authorization: `Bearer ${this.config.metaAccessToken}` }
      });
      if (!binRes.ok) {
        await this.db
          .update(messageAttachments)
          .set({
            downloadStatus: "expired_or_unavailable",
            errorMessage: `Meta Media binary download returned HTTP ${binRes.status}`
          })
          .where(eq(messageAttachments.id, attachmentId));
        return;
      }

      const arrBuf = await binRes.arrayBuffer();
      const buffer = Buffer.from(arrBuf);
      const ext = mimeType.split("/")[1]?.split(";")[0] ?? "bin";
      const stored = await this.storage.putObject(buffer, mimeType, `${metaMediaId}.${ext}`, "inbound");

      await this.db
        .update(messageAttachments)
        .set({
          mimeType,
          fileSize: stored.sizeBytes,
          storageDriver: stored.storageDriver,
          storageKey: stored.storageKey,
          sha256: stored.sha256,
          downloadStatus: "stored",
          errorMessage: null
        })
        .where(eq(messageAttachments.id, attachmentId));
    } catch (err) {
      logWarn("meta_media_download_failed", {
        metaMediaId,
        error: err instanceof Error ? err.message : String(err)
      });
      await this.db
        .update(messageAttachments)
        .set({
          downloadStatus: "expired_or_unavailable",
          errorMessage: err instanceof Error ? err.message : String(err)
        })
        .where(eq(messageAttachments.id, attachmentId));
    }
  }

  async syncTemplatesFromMeta(): Promise<{ synced: number; templates: Array<Record<string, unknown>> }> {
    if (!this.config.metaAccessToken || !this.config.metaWabaId) {
      throw new Error("META_ACCESS_TOKEN and META_WABA_ID are required to sync templates from Meta.");
    }

    const syncedItems: Array<Record<string, unknown>> = [];
    let nextUrl: string | null =
      `${this.baseGraphUrl}/${this.config.metaWabaId}/message_templates?limit=200`;

    while (nextUrl) {
      const res = await fetch(nextUrl, {
        headers: { Authorization: `Bearer ${this.config.metaAccessToken}` }
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: Array<Record<string, unknown>>;
        paging?: { next?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `Meta template sync failed (${res.status})`);
      }

      for (const tpl of json.data ?? []) {
        const name = String(tpl.name ?? "");
        const language = String(tpl.language ?? "en");
        const category = String(tpl.category ?? "UTILITY");
        const status = String(tpl.status ?? "UNKNOWN");
        const metaTemplateId = tpl.id ? String(tpl.id) : null;
        const components = (tpl.components as Array<Record<string, unknown>>) ?? [];

        let headerType: string | null = null;
        let headerText: string | null = null;
        let bodyText = "";
        let footerText: string | null = null;
        let buttons: Array<{ type: string; text: string; url?: string; phone_number?: string }> = [];

        for (const comp of components) {
          const cType = String(comp.type ?? "").toUpperCase();
          if (cType === "HEADER") {
            headerType = comp.format ? String(comp.format) : "TEXT";
            headerText = comp.text ? String(comp.text) : null;
          } else if (cType === "BODY") {
            bodyText = String(comp.text ?? "");
          } else if (cType === "FOOTER") {
            footerText = comp.text ? String(comp.text) : null;
          } else if (cType === "BUTTONS" && Array.isArray(comp.buttons)) {
            buttons = (comp.buttons as Array<Record<string, unknown>>).map((b) => ({
              type: String(b.type ?? "QUICK_REPLY"),
              text: String(b.text ?? ""),
              url: b.url ? String(b.url) : undefined,
              phone_number: b.phone_number ? String(b.phone_number) : undefined
            }));
          }
        }

        const varMatches = Array.from(bodyText.matchAll(/\{\{([^}]+)\}\}/g)).map((m) => m[1].trim());
        const variables = Array.from(new Set(varMatches));

        const existing = await this.db
          .select()
          .from(whatsappTemplates)
          .where(eq(whatsappTemplates.name, name))
          .limit(20);
        const match = existing.find((e) => e.language === language);

        if (match) {
          await this.db
            .update(whatsappTemplates)
            .set({
              metaTemplateId,
              category,
              status,
              headerType,
              headerText,
              bodyText,
              footerText,
              buttons,
              variables,
              rawComponents: components,
              lastSyncedAt: new Date(),
              updatedAt: new Date()
            })
            .where(eq(whatsappTemplates.id, match.id));
        } else {
          await this.db.insert(whatsappTemplates).values({
            metaTemplateId,
            name,
            language,
            category,
            status,
            headerType,
            headerText,
            bodyText,
            footerText,
            buttons,
            variables,
            rawComponents: components,
            lastSyncedAt: new Date()
          });
        }
        syncedItems.push({ name, language, category, status });
      }

      nextUrl = json.paging?.next ?? null;
    }

    return { synced: syncedItems.length, templates: syncedItems };
  }

  async verifyMetaConnection(): Promise<Record<string, unknown>> {
    const base = {
      graphApiVersion: this.config.metaGraphApiVersion,
      phoneNumberId: this.config.metaPhoneNumberId ?? null,
      wabaId: this.config.metaWabaId ?? null,
      displayPhone: this.config.metaDisplayPhone ?? null,
      testMode: this.config.whatsappTestMode,
      allowlistCount: this.config.testRecipientAllowlist.length,
      appSecretConfigured: Boolean(this.config.metaAppSecret),
      verifyTokenConfigured: Boolean(this.config.metaWebhookVerifyToken),
      forwardSecretConfigured: Boolean(this.config.appsScriptForwardSecret),
      legacyWebhookUrl: this.config.legacyAppsScriptWebhookUrl
    };

    if (!this.hasLiveCredentials()) {
      return {
        ...base,
        connected: false,
        tokenValid: false,
        statusMessage: "Meta credentials (META_ACCESS_TOKEN / META_PHONE_NUMBER_ID) not yet configured."
      };
    }

    try {
      const url = `${this.baseGraphUrl}/${this.config.metaPhoneNumberId}?fields=display_phone_number,verified_name,quality_rating,messaging_limit_tier`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${this.config.metaAccessToken}` }
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const err = (json.error ?? {}) as Record<string, unknown>;
        return {
          ...base,
          connected: false,
          tokenValid: false,
          statusMessage: String(err.message ?? `Graph API returned HTTP ${res.status}`)
        };
      }
      return {
        ...base,
        connected: true,
        tokenValid: true,
        verifiedName: json.verified_name ?? null,
        displayPhone: json.display_phone_number ?? this.config.metaDisplayPhone ?? null,
        qualityRating: json.quality_rating ?? null,
        messagingLimitTier: json.messaging_limit_tier ?? null,
        statusMessage: "Connected to Meta WhatsApp Cloud API"
      };
    } catch (err) {
      return {
        ...base,
        connected: false,
        tokenValid: false,
        statusMessage: err instanceof Error ? err.message : String(err)
      };
    }
  }
}

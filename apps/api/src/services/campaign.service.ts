import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { CampaignDTO } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  campaignRecipients,
  campaigns,
  customerLabelAssignments,
  customerOptOuts,
  customers,
  messages,
  whatsappTemplates
} from "../db/schema.js";
import {
  ensureCustomerAndConversation,
  recalculateCustomerAndConversationStats
} from "./customer.service.js";
import type { RealtimeBus } from "./realtime.service.js";
import type { WhatsAppService } from "./whatsapp.service.js";
import { logError } from "../utils/logger.js";
import { normalizePhone } from "../utils/phone.js";

function interpolateTemplateBody(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{([^}]+)\}\}/g, (_, key: string) => {
    const k = key.trim();
    return vars[k] ?? `{{${k}}}`;
  });
}

export class CampaignService {
  private workerTimer: NodeJS.Timeout | null = null;
  private runningTick = false;

  constructor(
    private readonly db: AppDb,
    private readonly config: AppConfig,
    private readonly whatsapp: WhatsAppService,
    private readonly realtime: RealtimeBus
  ) {}

  startWorker(intervalMs = 3000): void {
    if (this.workerTimer) return;
    this.workerTimer = setInterval(() => {
      this.processDueCampaigns().catch((err) => logError("campaign_worker_error", err));
    }, intervalMs);
    this.workerTimer.unref();
  }

  stopWorker(): void {
    if (this.workerTimer) {
      clearInterval(this.workerTimer);
      this.workerTimer = null;
    }
  }

  async createCampaign(input: {
    name: string;
    templateId: string;
    variables: Record<string, string>;
    labelIds: string[];
    customerIds: string[];
    csvPhones: string[];
    onlyOptedIn: boolean;
    scheduledAt?: string | null;
    createdByUserId?: string | null;
  }): Promise<CampaignDTO> {
    const [tpl] = await this.db
      .select()
      .from(whatsappTemplates)
      .where(eq(whatsappTemplates.id, input.templateId))
      .limit(1);
    if (!tpl) {
      throw new Error("Selected template not found.");
    }
    if (tpl.status.toUpperCase() !== "APPROVED") {
      throw new Error(
        `Template '${tpl.name}' has status '${tpl.status}'. Only APPROVED templates can be used in campaigns.`
      );
    }

    // Gather suppression list (active opt-outs where resubscribedAt IS NULL)
    const activeOptOuts = await this.db
      .select({ phone: customerOptOuts.phone, reason: customerOptOuts.reason })
      .from(customerOptOuts)
      .where(sql`${customerOptOuts.resubscribedAt} IS NULL`);
    const suppressedMap = new Map(activeOptOuts.map((o) => [o.phone, o.reason]));

    // Build candidate list from customerIds, labelIds, or explicit csvPhones
    const candidateMap = new Map<
      string,
      { customerId: string | null; name: string | null; whatsappOptIn: boolean }
    >();

    const selectedIds = new Set<string>(input.customerIds);
    if (input.labelIds.length > 0) {
      const rows = await this.db
        .select({ customerId: customerLabelAssignments.customerId })
        .from(customerLabelAssignments)
        .where(inArray(customerLabelAssignments.labelId, input.labelIds));
      for (const r of rows) selectedIds.add(r.customerId);
    }

    if (selectedIds.size > 0) {
      const custRows = await this.db
        .select()
        .from(customers)
        .where(inArray(customers.id, Array.from(selectedIds)));
      for (const c of custRows) {
        candidateMap.set(c.phone, {
          customerId: c.id,
          name: c.name,
          whatsappOptIn: c.whatsappOptIn
        });
      }
    } else if (input.csvPhones.length === 0) {
      // Fallback: all customers if neither labels, specific customers, nor CSV were specified
      const allCust = await this.db.select().from(customers).limit(5000);
      for (const c of allCust) {
        candidateMap.set(c.phone, {
          customerId: c.id,
          name: c.name,
          whatsappOptIn: c.whatsappOptIn
        });
      }
    }

    if (input.csvPhones.length > 0) {
      const normalizedCsv = input.csvPhones.map((p) => normalizePhone(p)).filter(Boolean);
      const existingRows =
        normalizedCsv.length > 0
          ? await this.db.select().from(customers).where(inArray(customers.phone, normalizedCsv))
          : [];
      const existingByPhone = new Map(existingRows.map((c) => [c.phone, c]));
      for (const p of normalizedCsv) {
        if (!candidateMap.has(p)) {
          const ex = existingByPhone.get(p);
          candidateMap.set(p, {
            customerId: ex?.id ?? null,
            name: ex?.name ?? p,
            whatsappOptIn: ex?.whatsappOptIn ?? true
          });
        }
      }
    }

    let eligibleCount = 0;
    let suppressedCount = 0;

    const recipientRows: Array<{
      customerId: string | null;
      phone: string;
      customerName: string | null;
      status: string;
      suppressionReason: string | null;
    }> = [];

    for (const [phone, info] of candidateMap.entries()) {
      const optOutReason = suppressedMap.get(phone);
      if (optOutReason) {
        suppressedCount += 1;
        recipientRows.push({
          customerId: info.customerId,
          phone,
          customerName: info.name,
          status: "suppressed",
          suppressionReason: `Opted out (${optOutReason})`
        });
        continue;
      }
      if (input.onlyOptedIn && !info.whatsappOptIn) {
        suppressedCount += 1;
        recipientRows.push({
          customerId: info.customerId,
          phone,
          customerName: info.name,
          status: "suppressed",
          suppressionReason: "Customer whatsappOptIn is false"
        });
        continue;
      }

      eligibleCount += 1;
      recipientRows.push({
        customerId: info.customerId,
        phone,
        customerName: info.name,
        status: "pending",
        suppressionReason: null
      });
    }

    const [created] = await this.db
      .insert(campaigns)
      .values({
        name: input.name.trim(),
        templateId: tpl.id,
        templateVariables: input.variables,
        audienceFilter: {
          labelIds: input.labelIds,
          customerIds: input.customerIds,
          csvCount: input.csvPhones.length,
          onlyOptedIn: input.onlyOptedIn
        },
        status: input.scheduledAt ? "scheduled" : "draft",
        totalRecipients: recipientRows.length,
        eligibleCount,
        suppressedCount,
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
        createdByUserId: input.createdByUserId ?? null
      })
      .returning();

    if (recipientRows.length > 0) {
      await this.db.insert(campaignRecipients).values(
        recipientRows.map((r) => ({
          campaignId: created.id,
          customerId: r.customerId,
          phone: r.phone,
          customerName: r.customerName,
          status: r.status,
          suppressionReason: r.suppressionReason
        }))
      );
    }

    return this.toCampaignDTO(created, tpl.name);
  }

  async launchCampaign(campaignId: string, confirmedByUserId: string, confirmed: boolean) {
    if (!confirmed) {
      throw new Error("Explicit confirmation is required before launching a campaign.");
    }

    const [camp] = await this.db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1);
    if (!camp) throw new Error("Campaign not found.");

    const [tpl] = await this.db
      .select()
      .from(whatsappTemplates)
      .where(eq(whatsappTemplates.id, camp.templateId))
      .limit(1);
    if (!tpl || tpl.status.toUpperCase() !== "APPROVED") {
      throw new Error("Campaign template is not APPROVED by Meta.");
    }

    const [updated] = await this.db
      .update(campaigns)
      .set({
        status: "running",
        confirmedByUserId,
        startedAt: camp.startedAt ?? new Date(),
        updatedAt: new Date()
      })
      .where(eq(campaigns.id, camp.id))
      .returning();

    this.realtime.emit("campaign.updated", { campaignId: updated.id });
    return this.toCampaignDTO(updated, tpl.name);
  }

  async pauseCampaign(campaignId: string) {
    const [updated] = await this.db
      .update(campaigns)
      .set({ status: "paused", updatedAt: new Date() })
      .where(eq(campaigns.id, campaignId))
      .returning();
    if (!updated) throw new Error("Campaign not found.");
    const [tpl] = await this.db
      .select()
      .from(whatsappTemplates)
      .where(eq(whatsappTemplates.id, updated.templateId))
      .limit(1);
    this.realtime.emit("campaign.updated", { campaignId: updated.id });
    return this.toCampaignDTO(updated, tpl?.name ?? "template");
  }

  async listCampaigns(): Promise<CampaignDTO[]> {
    const rows = await this.db
      .select({ camp: campaigns, tplName: whatsappTemplates.name })
      .from(campaigns)
      .innerJoin(whatsappTemplates, eq(campaigns.templateId, whatsappTemplates.id))
      .orderBy(desc(campaigns.createdAt))
      .limit(100);
    return rows.map((r) => this.toCampaignDTO(r.camp, r.tplName));
  }

  async getCampaignRecipients(campaignId: string) {
    return this.db
      .select()
      .from(campaignRecipients)
      .where(eq(campaignRecipients.campaignId, campaignId))
      .orderBy(asc(campaignRecipients.createdAt))
      .limit(1000);
  }

  async processDueCampaigns(): Promise<number> {
    if (this.runningTick) return 0;
    this.runningTick = true;
    let processed = 0;

    try {
      // Promote due scheduled campaigns ONLY if confirmedByUserId is set
      const now = new Date();
      await this.db
        .update(campaigns)
        .set({ status: "running", startedAt: now, updatedAt: now })
        .where(
          and(
            eq(campaigns.status, "scheduled"),
            sql`${campaigns.confirmedByUserId} IS NOT NULL`,
            sql`${campaigns.scheduledAt} <= ${now}`
          )
        );

      const activeCampaigns = await this.db
        .select()
        .from(campaigns)
        .where(eq(campaigns.status, "running"));

      const batchPerTick = Math.max(1, Math.floor(this.config.campaignRateLimitPerMin / 10));

      for (const camp of activeCampaigns) {
        const [tpl] = await this.db
          .select()
          .from(whatsappTemplates)
          .where(eq(whatsappTemplates.id, camp.templateId))
          .limit(1);

        if (!tpl || tpl.status.toUpperCase() !== "APPROVED") {
          await this.db
            .update(campaigns)
            .set({ status: "failed", updatedAt: new Date() })
            .where(eq(campaigns.id, camp.id));
          continue;
        }

        const pending = await this.db
          .select()
          .from(campaignRecipients)
          .where(
            and(
              eq(campaignRecipients.campaignId, camp.id),
              eq(campaignRecipients.status, "pending")
            )
          )
          .orderBy(asc(campaignRecipients.createdAt))
          .limit(batchPerTick);

        if (pending.length === 0) {
          await this.db
            .update(campaigns)
            .set({ status: "completed", completedAt: new Date(), updatedAt: new Date() })
            .where(eq(campaigns.id, camp.id));

          this.realtime.emit("campaign.updated", { campaignId: camp.id });
          this.realtime.emit("notification.alert", {
            kind: "campaign_completed",
            title: `Campaign "${camp.name}" completed`,
            body: `Sent: ${camp.sentCount}, Failed: ${camp.failedCount}, Suppressed: ${camp.suppressedCount}`
          });
          continue;
        }

        for (const rec of pending) {
          // Re-verify opt-out status right before dispatch
          const [optOut] = await this.db
            .select()
            .from(customerOptOuts)
            .where(
              and(
                eq(customerOptOuts.phone, rec.phone),
                sql`${customerOptOuts.resubscribedAt} IS NULL`
              )
            )
            .limit(1);

          if (optOut) {
            await this.db
              .update(campaignRecipients)
              .set({
                status: "suppressed",
                suppressionReason: `Opted out (${optOut.reason})`,
                processedAt: new Date()
              })
              .where(eq(campaignRecipients.id, rec.id));
            continue;
          }

          const { customer, conversation } = await ensureCustomerAndConversation(this.db, {
            phone: rec.phone,
            name: rec.customerName
          });

          const resolvedVars: Record<string, string> = { ...camp.templateVariables };
          if (!resolvedVars["1"] && tpl.variables.includes("1")) {
            resolvedVars["1"] = customer.name;
          }
          if (!resolvedVars["name"] && tpl.variables.includes("name")) {
            resolvedVars["name"] = customer.name;
          }

          const renderedBody = interpolateTemplateBody(tpl.bodyText, resolvedVars);
          const apiRes = await this.whatsapp.sendTemplate({
            to: rec.phone,
            templateName: tpl.name,
            language: tpl.language,
            variables: resolvedVars,
            variableKeys: tpl.variables
          });

          const [msg] = await this.db
            .insert(messages)
            .values({
              conversationId: conversation.id,
              customerId: customer.id,
              whatsappMessageId: apiRes.whatsappMessageId || null,
              direction: "outgoing",
              messageType: "template",
              source: "campaign",
              isHistorical: false,
              bodyText: renderedBody,
              templateName: tpl.name,
              templateLanguage: tpl.language,
              status: apiRes.status,
              failureReason: apiRes.errorMessage ?? null,
              failureCode: apiRes.errorCode ?? null,
              staffName: "Campaign",
              rawMetadata: apiRes.rawResponse ?? null,
              originalTimestamp: new Date()
            })
            .returning();

          await recalculateCustomerAndConversationStats(this.db, customer.id);

          await this.db
            .update(campaignRecipients)
            .set({
              customerId: customer.id,
              messageId: msg.id,
              whatsappMessageId: apiRes.whatsappMessageId || null,
              status: apiRes.status === "accepted" ? "sent" : "failed",
              errorMessage: apiRes.errorMessage ?? null,
              processedAt: new Date()
            })
            .where(eq(campaignRecipients.id, rec.id));

          processed += 1;
        }

        const all = await this.db
          .select({ status: campaignRecipients.status })
          .from(campaignRecipients)
          .where(eq(campaignRecipients.campaignId, camp.id));

        const stillPending = all.some((r) => r.status === "pending");
        await this.db
          .update(campaigns)
          .set({
            status: stillPending ? "running" : "completed",
            completedAt: stillPending ? null : new Date(),
            suppressedCount: all.filter((r) => r.status === "suppressed").length,
            sentCount: all.filter((r) => ["sent", "delivered", "read"].includes(r.status)).length,
            deliveredCount: all.filter((r) => ["delivered", "read"].includes(r.status)).length,
            readCount: all.filter((r) => r.status === "read").length,
            failedCount: all.filter((r) => r.status === "failed").length,
            updatedAt: new Date()
          })
          .where(eq(campaigns.id, camp.id));

        this.realtime.emit("campaign.updated", { campaignId: camp.id });
      }
    } finally {
      this.runningTick = false;
    }

    return processed;
  }

  private toCampaignDTO(row: typeof campaigns.$inferSelect, templateName: string): CampaignDTO {
    return {
      id: row.id,
      name: row.name,
      templateId: row.templateId,
      templateName,
      status: row.status as CampaignDTO["status"],
      totalRecipients: row.totalRecipients,
      eligibleCount: row.eligibleCount,
      suppressedCount: row.suppressedCount,
      sentCount: row.sentCount,
      deliveredCount: row.deliveredCount,
      readCount: row.readCount,
      failedCount: row.failedCount,
      scheduledAt: row.scheduledAt?.toISOString() ?? null,
      startedAt: row.startedAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString()
    };
  }
}

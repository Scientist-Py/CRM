import fs from "node:fs";
import path from "node:path";
import { desc, eq } from "drizzle-orm";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  appSettings,
  backupRecords,
  campaigns,
  conversations,
  customerLabelAssignments,
  customerLabels,
  customerNotes,
  customerOptOuts,
  customers,
  messageAttachments,
  messages,
  whatsappTemplates
} from "../db/schema.js";
import type { RealtimeBus } from "./realtime.service.js";
import { sha256Hex } from "../utils/crypto.js";
import { logError, logInfo } from "../utils/logger.js";

export class BackupService {
  private timer: NodeJS.Timeout | null = null;
  private lastScheduledDay = "";
  private backupDir: string;

  constructor(
    private readonly db: AppDb,
    private readonly config: AppConfig,
    private readonly realtime: RealtimeBus
  ) {
    this.backupDir = path.resolve(process.cwd(), config.backupDir);
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  startDailyScheduler(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const now = new Date();
      const dayKey = now.toISOString().slice(0, 10);
      if (
        now.getUTCHours() === this.config.backupCronHourUtc &&
        now.getUTCMinutes() === this.config.backupCronMinuteUtc &&
        this.lastScheduledDay !== dayKey
      ) {
        this.lastScheduledDay = dayKey;
        this.createAndVerifyBackup("scheduled", null).catch((err) =>
          logError("scheduled_backup_failed", err)
        );
      }
    }, 30_000);
    this.timer.unref();
  }

  stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async createAndVerifyBackup(
    triggerType: "manual" | "scheduled",
    actorUserId: string | null
  ) {
    const [
      allCustomers,
      allConversations,
      allMessages,
      allAttachments,
      allLabels,
      allLabelAssignments,
      allNotes,
      allOptOuts,
      allTemplates,
      allCampaigns,
      allSettings
    ] = await Promise.all([
      this.db.select().from(customers),
      this.db.select().from(conversations),
      this.db.select().from(messages),
      this.db.select().from(messageAttachments),
      this.db.select().from(customerLabels),
      this.db.select().from(customerLabelAssignments),
      this.db.select().from(customerNotes),
      this.db.select().from(customerOptOuts),
      this.db.select().from(whatsappTemplates),
      this.db.select().from(campaigns),
      this.db.select().from(appSettings)
    ]);

    const snapshot = {
      exportedAt: new Date().toISOString(),
      appName: this.config.appName,
      version: 1,
      counts: {
        customers: allCustomers.length,
        conversations: allConversations.length,
        messages: allMessages.length,
        attachments: allAttachments.length,
        labels: allLabels.length,
        notes: allNotes.length,
        optOuts: allOptOuts.length,
        templates: allTemplates.length,
        campaigns: allCampaigns.length
      },
      data: {
        customers: allCustomers,
        conversations: allConversations,
        messages: allMessages,
        attachments: allAttachments,
        labels: allLabels,
        labelAssignments: allLabelAssignments,
        notes: allNotes,
        optOuts: allOptOuts,
        templates: allTemplates,
        campaigns: allCampaigns,
        settings: allSettings
      }
    };

    const jsonString = JSON.stringify(snapshot, null, 2);
    const buf = Buffer.from(jsonString, "utf8");
    const checksum = sha256Hex(buf);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fileName = `crm-backup-${triggerType}-${stamp}.json`;
    const filePath = path.join(this.backupDir, fileName);
    fs.writeFileSync(filePath, buf);

    // Verify backup integrity immediately by reading back & checking SHA-256 + JSON parse
    const readBack = fs.readFileSync(filePath);
    const readHash = sha256Hex(readBack);
    const parsedBack = JSON.parse(readBack.toString("utf8")) as { counts?: Record<string, number> };
    const verified =
      readHash === checksum &&
      parsedBack.counts?.customers === allCustomers.length &&
      parsedBack.counts?.messages === allMessages.length;

    const [record] = await this.db
      .insert(backupRecords)
      .values({
        triggerType,
        status: verified ? "completed" : "failed",
        filePath,
        fileSizeBytes: buf.length,
        sha256: checksum,
        verified,
        counts: snapshot.counts,
        errorMessage: verified ? null : "Backup checksum or record count verification failed.",
        createdByUserId: actorUserId
      })
      .returning();

    logInfo("backup_completed", { id: record.id, triggerType, verified, bytes: buf.length });
    this.realtime.emit("backup.completed", {
      backupId: record.id,
      verified,
      counts: snapshot.counts
    });

    return record;
  }

  async listBackups(limit = 30) {
    return this.db
      .select()
      .from(backupRecords)
      .orderBy(desc(backupRecords.createdAt))
      .limit(limit);
  }

  async getBackupFile(backupId: string): Promise<{ fileName: string; buffer: Buffer } | null> {
    const [rec] = await this.db
      .select()
      .from(backupRecords)
      .where(eq(backupRecords.id, backupId))
      .limit(1);
    if (!rec || !fs.existsSync(rec.filePath)) return null;
    return {
      fileName: path.basename(rec.filePath),
      buffer: fs.readFileSync(rec.filePath)
    };
  }
}

import ExcelJS from "exceljs";
import { parse as parseCsv } from "csv-parse/sync";
import { google } from "googleapis";
import { desc, eq, inArray } from "drizzle-orm";
import type {
  ImportDryRunSummary,
  ImportInspectionResult
} from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  customers,
  importJobs,
  importRecords,
  messageAttachments,
  messages
} from "../db/schema.js";
import {
  assignLabelToCustomer,
  ensureCustomerAndConversation,
  recalculateCustomerAndConversationStats
} from "./customer.service.js";
import type { RealtimeBus } from "./realtime.service.js";
import { normalizePhone } from "../utils/phone.js";

export interface ParsedSheetData {
  name: string;
  headers: string[];
  rows: Array<Record<string, unknown>>;
}

export interface ParsedWorkbook {
  sourceType: "google_sheets" | "xlsx" | "csv";
  sourceLabel: string;
  sheets: ParsedSheetData[];
}

function normalizeCellVal(val: unknown): unknown {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if ("result" in obj) return normalizeCellVal(obj.result);
    if ("text" in obj) return obj.text;
    if ("richText" in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((r: { text?: string }) => r.text ?? "").join("");
    }
    return JSON.stringify(obj);
  }
  return val;
}

export function suggestImportProfile(
  sheetName: string,
  headers: string[],
  rows: Array<Record<string, unknown>>
): {
  suggestedKind: "messages" | "customers" | "timeline_supplement";
  suggestedMapping: Record<string, string | null>;
  notes: string[];
} {
  const lowerMap = new Map(headers.map((h) => [h.toLowerCase().trim(), h]));
  const findCol = (...candidates: string[]) => {
    for (const c of candidates) {
      const hit = lowerMap.get(c.toLowerCase());
      if (hit) return hit;
    }
    for (const c of candidates) {
      const partial = headers.find((h) => h.toLowerCase().includes(c.toLowerCase()));
      if (partial) return partial;
    }
    return null;
  };

  const lowerName = sheetName.toLowerCase();
  const hasCustomerCols = lowerMap.has("totallifetimespend") || lowerMap.has("visitcount");
  const hasTimelineCols = lowerMap.has("eventtype") && lowerMap.has("description");

  let suggestedKind: "messages" | "customers" | "timeline_supplement" = "messages";
  if (lowerName.includes("customermaster") || (hasCustomerCols && !lowerMap.has("messagetext"))) {
    suggestedKind = "customers";
  } else if (lowerName.includes("timeline") || hasTimelineCols) {
    suggestedKind = "timeline_supplement";
  }

  const suggestedMapping: Record<string, string | null> = {
    phone: findCol("phone", "phonenumber", "whatsapp_number", "mobile", "recipient"),
    customerName: findCol("customerName", "name", "customer_name", "contact_name"),
    messageText: findCol("messageText", "message", "body", "text", "description", "content"),
    direction: findCol("direction", "msg_direction", "type_direction"),
    timestamp: findCol("timestamp", "original_timestamp", "created", "date", "sent_at"),
    messageType: findCol("messageType", "message_type", "type", "eventType"),
    whatsappMessageId: findCol("whatsappMessageId", "wamid", "messageId", "id"),
    deliveryStatus: findCol("deliveryStatus", "status", "delivery_status"),
    templateName: findCol("templateName", "template", "template_name"),
    mediaType: findCol("mediaType", "mimeType", "media_type"),
    mediaUrl: findCol("mediaUrl", "mediaId", "media_url", "attachment"),
    billNumber: findCol("billNumber", "bill_number", "invoice", "order_id"),
    staffName: findCol("staffName", "staff", "agent"),
    failureReason: findCol("failureReason", "failure_reason", "error"),
    customerId: findCol("customerId", "customer_id"),
    conversationId: findCol("conversationId", "conversation_id"),
    whatsappOptIn: findCol("whatsappOptIn", "optIn", "opt_in"),
    notes: findCol("notes", "note"),
    tags: findCol("tags", "customLabels", "labels")
  };

  const notes: string[] = [];
  if (suggestedKind === "messages") {
    const dirCol = suggestedMapping.direction;
    if (!dirCol) {
      notes.push("No message direction column detected; map Direction or rows will default to incoming/outgoing inspection.");
    } else {
      const dirs = new Set(
        rows.slice(0, 200).map((r) => String(r[dirCol] ?? "").trim().toLowerCase()).filter(Boolean)
      );
      if (!dirs.has("outgoing") && dirs.size > 0) {
        notes.push("Sample rows contain incoming messages only; outgoing records may not be present in this sheet.");
      }
      if (!dirs.has("incoming") && dirs.size > 0) {
        notes.push("Sample rows contain outgoing messages only; check whether incoming messages are in another tab.");
      }
    }
    const mediaCol = suggestedMapping.mediaUrl;
    if (mediaCol) {
      const sampleMedia = rows
        .slice(0, 100)
        .map((r) => String(r[mediaCol] ?? "").trim())
        .filter(Boolean);
      if (sampleMedia.some((v) => /^\d+(\.\d+)?(e\+\d+)?$/i.test(v))) {
        notes.push(
          "Media column contains numeric Meta Media IDs (some with .0 or scientific notation). Legacy Meta media cannot be fetched once expired and will be clearly flagged as legacy_unrecovered."
        );
      }
    }
  } else if (suggestedKind === "timeline_supplement") {
    notes.push(
      "Timeline worksheet detected. Import will extract unique Incoming Message events and deduplicate repeated webhook rows by event ID."
    );
  } else if (suggestedKind === "customers") {
    notes.push(
      "CustomerMaster worksheet detected. Duplicate phone entries (e.g. leading zero 0-prefixed vs 91-prefixed) will be canonicalized and merged."
    );
  }

  return { suggestedKind, suggestedMapping, notes };
}

function parseTimestampStrict(raw: unknown): Date | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    // Excel serial date number (> 20000 -> days since 1899-12-30)
    if (raw > 20000 && raw < 100000) {
      const ms = (raw - 25569) * 86400 * 1000;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    // Unix epoch seconds vs ms
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const s = String(raw).trim();
  if (!s) return null;
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export class ImportService {
  constructor(
    private readonly db: AppDb,
    private readonly config: AppConfig,
    private readonly realtime: RealtimeBus
  ) {}

  async parseUploadedFile(buffer: Buffer, fileName: string): Promise<ParsedWorkbook> {
    const ext = fileName.toLowerCase().split(".").pop();
    if (ext === "csv") {
      const records = parseCsv(buffer, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true
      }) as Array<Record<string, unknown>>;
      const headers = records[0] ? Object.keys(records[0]) : [];
      return {
        sourceType: "csv",
        sourceLabel: fileName,
        sheets: [{ name: fileName.replace(/\.csv$/i, "") || "CSV", headers, rows: records }]
      };
    }

    if (ext === "xlsx") {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
      const sheets: ParsedSheetData[] = [];

      for (const ws of workbook.worksheets) {
        const headerRow = ws.getRow(1);
        const headers: string[] = [];
        headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          headers[colNumber - 1] = String(normalizeCellVal(cell.value) ?? "").trim();
        });
        const cleanHeaders = headers.filter(Boolean);
        if (cleanHeaders.length === 0) {
          sheets.push({ name: ws.name, headers: [], rows: [] });
          continue;
        }

        const rows: Array<Record<string, unknown>> = [];
        ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
          if (rowNum === 1) return;
          const obj: Record<string, unknown> = {};
          let hasAny = false;
          for (let c = 0; c < headers.length; c++) {
            const h = headers[c];
            if (!h) continue;
            const val = normalizeCellVal(row.getCell(c + 1).value);
            if (val !== null && String(val).trim() !== "") hasAny = true;
            obj[h] = val;
          }
          if (hasAny) rows.push(obj);
        });

        sheets.push({ name: ws.name, headers: cleanHeaders, rows });
      }

      return {
        sourceType: "xlsx",
        sourceLabel: fileName,
        sheets
      };
    }

    throw new Error("Unsupported file format. Upload .xlsx or .csv.");
  }

  async fetchGoogleSpreadsheet(spreadsheetIdInput?: string): Promise<ParsedWorkbook> {
    const spreadsheetId =
      spreadsheetIdInput?.trim() || this.config.googleSheetsDefaultSpreadsheetId;

    const auth = this.createGoogleAuth();
    const sheetsApi = google.sheets({ version: "v4", auth });

    const meta = await sheetsApi.spreadsheets.get({
      spreadsheetId,
      includeGridData: false
    });

    const title = meta.data.properties?.title ?? spreadsheetId;
    const sheetTitles = (meta.data.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t));

    const parsedSheets: ParsedSheetData[] = [];

    for (const sheetTitle of sheetTitles) {
      const res = await sheetsApi.spreadsheets.values.get({
        spreadsheetId,
        range: `'${sheetTitle.replace(/'/g, "''")}'!A1:Z`,
        valueRenderOption: "UNFORMATTED_VALUE",
        dateTimeRenderOption: "FORMATTED_STRING"
      });
      const values = res.data.values ?? [];
      if (values.length === 0) {
        parsedSheets.push({ name: sheetTitle, headers: [], rows: [] });
        continue;
      }
      const headers = values[0].map((h) => String(h ?? "").trim());
      const rows: Array<Record<string, unknown>> = [];
      for (let i = 1; i < values.length; i++) {
        const rawRow = values[i];
        const obj: Record<string, unknown> = {};
        let hasAny = false;
        for (let c = 0; c < headers.length; c++) {
          const h = headers[c];
          if (!h) continue;
          const v = rawRow[c] ?? null;
          if (v !== null && String(v).trim() !== "") hasAny = true;
          obj[h] = v;
        }
        if (hasAny) rows.push(obj);
      }
      parsedSheets.push({ name: sheetTitle, headers: headers.filter(Boolean), rows });
    }

    return {
      sourceType: "google_sheets",
      sourceLabel: `${title} (${spreadsheetId})`,
      sheets: parsedSheets
    };
  }

  private createGoogleAuth() {
    if (this.config.googleServiceAccountJson) {
      const creds = JSON.parse(this.config.googleServiceAccountJson) as {
        client_email: string;
        private_key: string;
      };
      return new google.auth.JWT({
        email: creds.client_email,
        key: creds.private_key,
        scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"]
      });
    }
    if (this.config.googleServiceAccountEmail && this.config.googleServiceAccountPrivateKey) {
      return new google.auth.JWT({
        email: this.config.googleServiceAccountEmail,
        key: this.config.googleServiceAccountPrivateKey.replace(/\\n/g, "\n"),
        scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"]
      });
    }
    throw new Error(
      "Google Service Account credentials are not configured. Set GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY, or upload an .xlsx/.csv export."
    );
  }

  inspectWorkbook(workbook: ParsedWorkbook): ImportInspectionResult {
    return {
      sourceType: workbook.sourceType,
      sourceLabel: workbook.sourceLabel,
      worksheets: workbook.sheets.map((s) => {
        const suggestion = suggestImportProfile(s.name, s.headers, s.rows);
        return {
          name: s.name,
          rowCount: s.rows.length,
          headers: s.headers,
          sampleRows: s.rows.slice(0, 5),
          suggestedKind: suggestion.suggestedKind,
          suggestedMapping: suggestion.suggestedMapping,
          notes: suggestion.notes
        };
      })
    };
  }

  async executeImport(params: {
    workbook: ParsedWorkbook;
    sheetName: string;
    importKind: "messages" | "customers" | "timeline_supplement";
    columnMapping: Record<string, string | null>;
    dryRun: boolean;
    actorUserId?: string | null;
  }): Promise<ImportDryRunSummary> {
    const sheet = params.workbook.sheets.find((s) => s.name === params.sheetName);
    if (!sheet) {
      throw new Error(`Worksheet '${params.sheetName}' not found.`);
    }

    const mapVal = (row: Record<string, unknown>, targetKey: string): unknown => {
      const col = params.columnMapping[targetKey];
      return col ? row[col] : undefined;
    };

    // Preload existing customer phones & existing wamids for fast O(1) duplicate / existing checks
    const existingCustomersList = await this.db
      .select({ id: customers.id, phone: customers.phone })
      .from(customers);
    const existingPhonesSet = new Set(existingCustomersList.map((c) => c.phone));

    const existingWamidsList = await this.db
      .select({ whatsappMessageId: messages.whatsappMessageId })
      .from(messages);
    const existingWamidSet = new Set(
      existingWamidsList
        .map((m) => m.whatsappMessageId)
        .filter((w): w is string => Boolean(w))
    );

    const seenPhonesInJob = new Set<string>();
    const seenWamidsInJob = new Set<string>();
    const seenCompositeInJob = new Set<string>();
    const newCustomerPhones = new Set<string>();
    const existingMatchedPhones = new Set<string>();

    let validRows = 0;
    let invalidRows = 0;
    let duplicateRows = 0;
    let messagesToImport = 0;
    let unrecoverableMediaCount = 0;
    let incomingCount = 0;
    let outgoingCount = 0;

    const previewRows: ImportDryRunSummary["previewRows"] = [];
    const recordLogRows: Array<{
      rowNumber: number;
      status: string;
      reason: string | null;
      phone: string | null;
      whatsappMessageId: string | null;
      rawData: Record<string, unknown>;
    }> = [];

    interface PreparedMessage {
      rowNumber: number;
      phone: string;
      customerName: string | null;
      legacyCustomerId: string | null;
      direction: "incoming" | "outgoing";
      messageType: string;
      templateName: string | null;
      bodyText: string | null;
      mediaType: string | null;
      mediaUrl: string | null;
      billNumber: string | null;
      whatsappMessageId: string | null;
      status: string;
      failureReason: string | null;
      staffName: string | null;
      originalTimestamp: Date;
      rawData: Record<string, unknown>;
    }

    interface PreparedCustomer {
      rowNumber: number;
      phone: string;
      name: string;
      legacyCustomerId: string | null;
      whatsappOptIn: boolean;
      notes: string | null;
      tags: string[];
      metadata: Record<string, unknown>;
      rawData: Record<string, unknown>;
    }

    const preparedMessages: PreparedMessage[] = [];
    const preparedCustomers: PreparedCustomer[] = [];

    for (let i = 0; i < sheet.rows.length; i++) {
      const rowNum = i + 2; // 1-based sheet row including header
      const row = sheet.rows[i];

      const rawPhone = mapVal(row, "phone");
      const phone = normalizePhone(rawPhone);
      if (!phone) {
        invalidRows += 1;
        const reason = `Missing or invalid phone number (${String(rawPhone ?? "")})`;
        if (previewRows.length < 50) {
          previewRows.push({ rowNumber: rowNum, status: "invalid", reason });
        }
        if (recordLogRows.length < 2000) {
          recordLogRows.push({
            rowNumber: rowNum,
            status: "invalid",
            reason,
            phone: null,
            whatsappMessageId: null,
            rawData: row
          });
        }
        continue;
      }

      if (existingPhonesSet.has(phone)) {
        existingMatchedPhones.add(phone);
      } else {
        newCustomerPhones.add(phone);
      }

      if (params.importKind === "customers") {
        if (seenPhonesInJob.has(phone)) {
          duplicateRows += 1;
          const reason = `Duplicate customer row for normalized phone ${phone}`;
          if (previewRows.length < 50) {
            previewRows.push({
              rowNumber: rowNum,
              status: "duplicate",
              reason,
              phone,
              customerName: String(mapVal(row, "customerName") ?? "")
            });
          }
          continue;
        }
        seenPhonesInJob.add(phone);

        const rawName = String(mapVal(row, "customerName") ?? "").trim() || phone;
        const optRaw = mapVal(row, "whatsappOptIn");
        const whatsappOptIn =
          optRaw === undefined || optRaw === null || optRaw === ""
            ? true
            : String(optRaw).toLowerCase() !== "false" && optRaw !== false;

        const tagsRaw = String(mapVal(row, "tags") ?? "").trim();
        const tags = tagsRaw
          ? tagsRaw.split(",").map((t) => t.trim()).filter(Boolean)
          : [];

        const metadata: Record<string, unknown> = {};
        for (const extraKey of [
          "visitCount",
          "totalLifetimeSpend",
          "loyaltyPoints",
          "preferredPayment",
          "lastInvoice",
          "lastVisit",
          "created"
        ]) {
          if (row[extraKey] !== undefined && row[extraKey] !== null && row[extraKey] !== "") {
            metadata[extraKey] = row[extraKey];
          }
        }

        validRows += 1;
        preparedCustomers.push({
          rowNumber: rowNum,
          phone,
          name: rawName,
          legacyCustomerId: mapVal(row, "customerId") ? String(mapVal(row, "customerId")) : null,
          whatsappOptIn,
          notes: mapVal(row, "notes") ? String(mapVal(row, "notes")).trim() || null : null,
          tags,
          metadata,
          rawData: row
        });

        if (previewRows.length < 50) {
          previewRows.push({
            rowNumber: rowNum,
            status: "valid",
            phone,
            customerName: rawName
          });
        }
        continue;
      }

      // timeline_supplement skips pure status updates and only extracts actual message events
      let rawEventType = String(mapVal(row, "messageType") ?? "").trim();
      let rawWamid = mapVal(row, "whatsappMessageId")
        ? String(mapVal(row, "whatsappMessageId")).trim()
        : null;

      if (params.importKind === "timeline_supplement") {
        if (rawEventType !== "Incoming Message") {
          // Non-message timeline events are not imported as chat messages
          continue;
        }
        if (rawWamid?.startsWith("incoming_")) {
          rawWamid = rawWamid.slice("incoming_".length);
        }
      }

      const rawTs = mapVal(row, "timestamp");
      const parsedTs = parseTimestampStrict(rawTs);
      if (!parsedTs) {
        invalidRows += 1;
        const reason = `Missing or unparseable original timestamp (${String(rawTs ?? "")})`;
        if (previewRows.length < 50) {
          previewRows.push({ rowNumber: rowNum, status: "invalid", reason, phone });
        }
        if (recordLogRows.length < 2000) {
          recordLogRows.push({
            rowNumber: rowNum,
            status: "invalid",
            reason,
            phone,
            whatsappMessageId: rawWamid,
            rawData: row
          });
        }
        continue;
      }

      let rawBody = mapVal(row, "messageText") ? String(mapVal(row, "messageText")) : null;
      if (params.importKind === "timeline_supplement" && rawBody) {
        const m = rawBody.match(/^Message body:\s*"([\s\S]*)"$/);
        if (m) rawBody = m[1];
      }

      const rawDir = String(mapVal(row, "direction") ?? "").trim().toLowerCase();
      const direction: "incoming" | "outgoing" =
        params.importKind === "timeline_supplement"
          ? "incoming"
          : rawDir === "incoming" || rawDir === "inbound"
            ? "incoming"
            : "outgoing";

      // Duplicate check by Meta message ID or composite key
      if (rawWamid) {
        if (existingWamidSet.has(rawWamid) || seenWamidsInJob.has(rawWamid)) {
          duplicateRows += 1;
          const reason = `Duplicate Meta message ID: ${rawWamid}`;
          if (previewRows.length < 50) {
            previewRows.push({
              rowNumber: rowNum,
              status: "duplicate",
              reason,
              phone,
              timestamp: parsedTs.toISOString(),
              messagePreview: rawBody?.slice(0, 80) ?? undefined
            });
          }
          continue;
        }
        seenWamidsInJob.add(rawWamid);
      } else {
        const comp = `${phone}|${direction}|${parsedTs.toISOString()}|${rawBody ?? ""}`;
        if (seenCompositeInJob.has(comp)) {
          duplicateRows += 1;
          continue;
        }
        seenCompositeInJob.add(comp);
      }

      const msgType =
        params.importKind === "timeline_supplement"
          ? "text"
          : rawEventType.toLowerCase() || "text";
      const statusRaw = String(mapVal(row, "deliveryStatus") ?? "").trim().toLowerCase();
      const status = ["scheduled", "accepted", "sent", "delivered", "read", "failed"].includes(statusRaw)
        ? statusRaw
        : direction === "incoming"
          ? "read"
          : "sent";

      const mediaUrl = mapVal(row, "mediaUrl") ? String(mapVal(row, "mediaUrl")).trim() : null;
      const mediaType = mapVal(row, "mediaType") ? String(mapVal(row, "mediaType")).trim() : null;
      if (mediaUrl) {
        unrecoverableMediaCount += 1;
      }

      validRows += 1;
      messagesToImport += 1;
      if (direction === "incoming") incomingCount += 1;
      else outgoingCount += 1;

      const customerName = mapVal(row, "customerName")
        ? String(mapVal(row, "customerName")).trim()
        : null;

      preparedMessages.push({
        rowNumber: rowNum,
        phone,
        customerName,
        legacyCustomerId: mapVal(row, "customerId") ? String(mapVal(row, "customerId")) : null,
        direction,
        messageType: msgType,
        templateName: mapVal(row, "templateName")
          ? String(mapVal(row, "templateName")).trim() || null
          : null,
        bodyText: rawBody,
        mediaType,
        mediaUrl,
        billNumber: mapVal(row, "billNumber")
          ? String(mapVal(row, "billNumber")).trim() || null
          : null,
        whatsappMessageId: rawWamid,
        status,
        failureReason: mapVal(row, "failureReason")
          ? String(mapVal(row, "failureReason")).trim() || null
          : null,
        staffName: mapVal(row, "staffName")
          ? String(mapVal(row, "staffName")).trim() || null
          : null,
        originalTimestamp: parsedTs,
        rawData: row
      });

      if (previewRows.length < 50) {
        previewRows.push({
          rowNumber: rowNum,
          status: "valid",
          phone,
          customerName: customerName ?? phone,
          direction,
          timestamp: parsedTs.toISOString(),
          messagePreview: rawBody?.slice(0, 80) ?? `[${msgType}]`
        });
      }
    }

    const limitations: string[] = [];
    if (params.importKind !== "customers") {
      if (outgoingCount === 0 && messagesToImport > 0) {
        limitations.push(
          "This worksheet does not contain outgoing messages; only incoming historical messages will be imported."
        );
      }
      if (incomingCount === 0 && messagesToImport > 0) {
        limitations.push(
          "This worksheet does not contain incoming customer replies; only outgoing historical records will be imported."
        );
      }
      if (unrecoverableMediaCount > 0) {
        limitations.push(
          `${unrecoverableMediaCount} historical rows reference legacy Meta media IDs or media URLs that cannot be verified as downloadable; they will be marked as 'legacy_unrecovered' without fabricating files.`
        );
      }
    }

    const [job] = await this.db
      .insert(importJobs)
      .values({
        sourceType: params.workbook.sourceType,
        sourceName: params.workbook.sourceLabel,
        sheetName: params.sheetName,
        importKind: params.importKind,
        dryRun: params.dryRun,
        status: params.dryRun ? "dry_run_completed" : "running",
        columnMapping: params.columnMapping,
        totalRows: sheet.rows.length,
        validRows,
        invalidRows,
        duplicateRows,
        existingCustomers: existingMatchedPhones.size,
        newCustomers: newCustomerPhones.size,
        messagesImported: 0,
        summary: {
          limitations,
          unrecoverableMediaCount,
          incomingCount,
          outgoingCount
        },
        createdByUserId: params.actorUserId ?? null,
        completedAt: params.dryRun ? new Date() : null
      })
      .returning();

    if (recordLogRows.length > 0) {
      await this.db.insert(importRecords).values(
        recordLogRows.map((r) => ({
          importJobId: job.id,
          rowNumber: r.rowNumber,
          status: r.status,
          reason: r.reason,
          phone: r.phone,
          whatsappMessageId: r.whatsappMessageId,
          rawData: r.rawData
        }))
      );
    }

    let importedCount = 0;

    if (!params.dryRun) {
      const affectedCustomerIds = new Set<string>();

      if (params.importKind === "customers") {
        for (const c of preparedCustomers) {
          const { customer } = await ensureCustomerAndConversation(this.db, {
            phone: c.phone,
            name: c.name,
            legacyCustomerId: c.legacyCustomerId,
            whatsappOptIn: c.whatsappOptIn,
            metadata: c.metadata
          });
          affectedCustomerIds.add(customer.id);
          for (const tag of c.tags) {
            await assignLabelToCustomer(this.db, customer.id, { name: tag });
          }
          importedCount += 1;
        }
      } else {
        // Sort chronologically to preserve message ordering cleanly
        preparedMessages.sort(
          (a, b) =>
            a.originalTimestamp.getTime() - b.originalTimestamp.getTime() ||
            a.rowNumber - b.rowNumber
        );

        const customerCache = new Map<string, { customerId: string; conversationId: string }>();

        for (const m of preparedMessages) {
          let target = customerCache.get(m.phone);
          if (!target) {
            const ensured = await ensureCustomerAndConversation(this.db, {
              phone: m.phone,
              name: m.customerName,
              legacyCustomerId: m.legacyCustomerId
            });
            target = {
              customerId: ensured.customer.id,
              conversationId: ensured.conversation.id
            };
            customerCache.set(m.phone, target);
          }
          affectedCustomerIds.add(target.customerId);

          const [createdMsg] = await this.db
            .insert(messages)
            .values({
              conversationId: target.conversationId,
              customerId: target.customerId,
              whatsappMessageId: m.whatsappMessageId,
              direction: m.direction,
              messageType: m.messageType,
              source: "historical_import",
              isHistorical: true,
              importJobId: job.id,
              bodyText: m.bodyText,
              templateName: m.templateName,
              status: m.status,
              failureReason: m.failureReason,
              staffName: m.staffName,
              billNumber: m.billNumber,
              rawMetadata: {
                importedFromSheet: params.sheetName,
                rowNumber: m.rowNumber,
                rawPhone: m.rawData[params.columnMapping.phone ?? "phone"] ?? m.phone,
                legacyMediaUrl: m.mediaUrl
              },
              originalTimestamp: m.originalTimestamp
            })
            .returning();

          if (m.mediaUrl || m.mediaType) {
            const cleanMediaId = m.mediaUrl?.replace(/\.0+$/, "") ?? null;
            const corruptedPrecision = Boolean(m.mediaUrl && /e\+\d+/i.test(m.mediaUrl));
            await this.db.insert(messageAttachments).values({
              messageId: createdMsg.id,
              kind: m.messageType === "template" ? "document" : m.messageType,
              mimeType: m.mediaType,
              fileName: m.billNumber ? `Invoice-${m.billNumber}.pdf` : null,
              metaMediaId: cleanMediaId,
              downloadStatus: "legacy_unrecovered",
              errorMessage: corruptedPrecision
                ? "Legacy Meta Media ID suffered spreadsheet floating-point precision loss (e+16) and temporary Meta media URL has expired."
                : "Historical Meta Media ID from Google Sheets; original temporary download URL expired and file was not archived."
            });
          }

          importedCount += 1;
        }
      }

      for (const cid of affectedCustomerIds) {
        await recalculateCustomerAndConversationStats(this.db, cid);
      }

      await this.db
        .update(importJobs)
        .set({
          status: "completed",
          messagesImported: importedCount,
          completedAt: new Date()
        })
        .where(eq(importJobs.id, job.id));

      this.realtime.emit("import.completed", {
        jobId: job.id,
        sheetName: params.sheetName,
        importedCount
      });
    }

    return {
      jobId: job.id,
      sheetName: params.sheetName,
      importKind: params.importKind,
      totalRows: sheet.rows.length,
      validRows,
      invalidRows,
      duplicateRows,
      existingCustomers: existingMatchedPhones.size,
      newCustomers: newCustomerPhones.size,
      messagesToImport: params.dryRun ? messagesToImport : importedCount,
      unrecoverableMediaCount,
      limitations,
      previewRows
    };
  }

  async listImportJobs(limit = 30) {
    return this.db
      .select()
      .from(importJobs)
      .orderBy(desc(importJobs.createdAt))
      .limit(limit);
  }
}

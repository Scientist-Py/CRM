import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { loadConfig, type AppConfig } from "../src/config/env.js";
import { createDbHandle, type DbHandle } from "../src/db/index.js";
import { runMigrations } from "../src/db/migrate.js";
import { seedDatabase } from "../src/db/seed.js";
import { createCrmApp, type AppRuntime } from "../src/app.js";
import { customers, messages, whatsappTemplates } from "../src/db/schema.js";
import { normalizePhone } from "../src/utils/phone.js";

function signMeta(raw: string, secret: string): string {
  const hex = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  return `sha256=${hex}`;
}

describe("Chapter One Cafe WhatsApp CRM — Full Backend Integration Suite", () => {
  let tmpDir: string;
  let config: AppConfig;
  let handle: DbHandle;
  let runtime: AppRuntime;
  let adminToken = "";
  let viewerToken = "";
  let agentToken = "";

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-test-"));
    config = loadConfig({
      NODE_ENV: "test",
      PORT: "4100",
      DATABASE_URL: "pglite://memory",
      JWT_SECRET: "test-jwt-secret-key-at-least-32-characters-long",
      META_APP_SECRET: "test-meta-app-secret",
      META_WEBHOOK_VERIFY_TOKEN: "chapterone_crm_webhook_token",
      APPS_SCRIPT_FORWARD_SECRET: "test-forward-secret",
      WHATSAPP_TEST_MODE: "true",
      STORAGE_DRIVER: "local",
      LOCAL_STORAGE_DIR: path.join(tmpDir, "storage"),
      BACKUP_DIR: path.join(tmpDir, "backups")
    });

    handle = await createDbHandle(config);
    await runMigrations(handle);
    await seedDatabase(handle.db, config);
    runtime = createCrmApp(handle, config);
  });

  afterAll(async () => {
    runtime?.stopWorkers();
    await handle?.close();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("1. Authentication: initial admin setup, login, invalid login rejection, and RBAC", async () => {
    const statusRes = await request(runtime.app).get("/api/auth/status");
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.setupRequired).toBe(true);

    const setupRes = await request(runtime.app).post("/api/auth/setup").send({
      email: "owner@chapteronecafe.com",
      name: "Cafe Owner",
      password: "StrongPassword123!"
    });
    expect(setupRes.status).toBe(201);
    expect(setupRes.body.user.role).toBe("admin");
    adminToken = setupRes.body.token;

    // Second setup attempt must fail with 409
    const dupSetup = await request(runtime.app).post("/api/auth/setup").send({
      email: "attacker@example.com",
      name: "Attacker",
      password: "Password123!"
    });
    expect(dupSetup.status).toBe(409);

    // Invalid password rejected
    const badLogin = await request(runtime.app).post("/api/auth/login").send({
      email: "owner@chapteronecafe.com",
      password: "WrongPassword!"
    });
    expect(badLogin.status).toBe(401);

    // Create viewer & agent staff accounts
    const viewerRes = await request(runtime.app)
      .post("/api/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        email: "viewer@chapteronecafe.com",
        name: "Read Only Staff",
        password: "ViewerPassword123!",
        role: "viewer"
      });
    expect(viewerRes.status).toBe(201);

    const viewerLogin = await request(runtime.app).post("/api/auth/login").send({
      email: "viewer@chapteronecafe.com",
      password: "ViewerPassword123!"
    });
    expect(viewerLogin.status).toBe(200);
    viewerToken = viewerLogin.body.token;

    const agentRes = await request(runtime.app)
      .post("/api/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        email: "agent@chapteronecafe.com",
        name: "Barista Lead",
        password: "AgentPassword123!",
        role: "agent"
      });
    expect(agentRes.status).toBe(201);
    const agentLogin = await request(runtime.app).post("/api/auth/login").send({
      email: "agent@chapteronecafe.com",
      password: "AgentPassword123!"
    });
    agentToken = agentLogin.body.token;

    // Viewer cannot create backups or send messages; Agent cannot manage users
    const viewerBackup = await request(runtime.app)
      .post("/api/backups")
      .set("Authorization", `Bearer ${viewerToken}`);
    expect(viewerBackup.status).toBe(403);

    const viewerSend = await request(runtime.app)
      .post("/api/messages/text")
      .set("Authorization", `Bearer ${viewerToken}`)
      .send({ phone: "919876543210", text: "Blocked" });
    expect(viewerSend.status).toBe(403);

    const agentUsers = await request(runtime.app)
      .get("/api/users")
      .set("Authorization", `Bearer ${agentToken}`);
    expect(agentUsers.status).toBe(403);
  });

  it("2. Phone canonicalization and customer creation deduplication", async () => {
    expect(normalizePhone("8923119603.0")).toBe("918923119603");
    expect(normalizePhone("07302424886")).toBe("917302424886");
    expect(normalizePhone("+91 80768-33488")).toBe("918076833488");
    expect(normalizePhone("18882081967")).toBe("18882081967");

    const c1 = await request(runtime.app)
      .post("/api/customers")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ phone: "07302424886", name: "Maliaka" });
    expect(c1.status).toBe(201);

    const c2 = await request(runtime.app)
      .post("/api/customers")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ phone: "7302424886", name: "Maliaka" });
    expect(c2.status).toBe(201);
    expect(c2.body.customer.id).toBe(c1.body.customer.id);
    expect(c2.body.customer.phone).toBe("917302424886");
  });

  it("3. Webhook verification, HMAC signatures, durable storage, and duplicate prevention", async () => {
    // GET verification
    const badVerify = await request(runtime.app).get(
      "/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345"
    );
    expect(badVerify.status).toBe(403);

    const okVerify = await request(runtime.app).get(
      "/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=chapterone_crm_webhook_token&hub.challenge=98765"
    );
    expect(okVerify.status).toBe(200);
    expect(okVerify.text).toBe("98765");

    const webhookPayload = {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "WABA_1",
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                contacts: [{ profile: { name: "Ravi" }, wa_id: "918923119603" }],
                messages: [
                  {
                    from: "918923119603",
                    id: "wamid.incoming.dup.1",
                    timestamp: "1783934400",
                    type: "text",
                    text: { body: "Table for 2 at 7 PM?" }
                  },
                  {
                    from: "918923119603",
                    id: "wamid.incoming.unsupported.1",
                    timestamp: "1783934405",
                    type: "unsupported",
                    errors: [{ code: 131051, title: "Unsupported message type" }]
                  },
                  {
                    from: "918923119603",
                    id: "wamid.incoming.reaction.1",
                    timestamp: "1783934408",
                    type: "reaction",
                    reaction: { message_id: "wamid.incoming.dup.1", emoji: "❤️" }
                  }
                ]
              }
            }
          ]
        }
      ]
    };
    const rawJson = JSON.stringify(webhookPayload);

    // Invalid signature rejected
    const badSig = await request(runtime.app)
      .post("/api/webhooks/whatsapp")
      .set("Content-Type", "application/json")
      .set("X-Hub-Signature-256", "sha256=" + "0".repeat(64))
      .send(rawJson);
    expect(badSig.status).toBe(401);

    // Valid signature accepted and persisted
    const validSig = await request(runtime.app)
      .post("/api/webhooks/whatsapp")
      .set("Content-Type", "application/json")
      .set("X-Hub-Signature-256", signMeta(rawJson, config.metaAppSecret!))
      .send(rawJson);
    expect(validSig.status).toBe(200);

    // Forwarded Apps Script duplicate of exact same payload
    const fwdSig = await request(runtime.app)
      .post("/api/webhooks/whatsapp/forward")
      .set("Content-Type", "application/json")
      .set("X-Forwarding-Signature", signMeta(rawJson, config.appsScriptForwardSecret!))
      .send(rawJson);
    expect(fwdSig.status).toBe(200);

    await runtime.webhooks.drainPendingEvents();

    const raviMsgs = await handle.db
      .select()
      .from(messages)
      .where(eq(messages.whatsappMessageId, "wamid.incoming.dup.1"));
    expect(raviMsgs.length).toBe(1);
    expect(raviMsgs[0].bodyText).toBe("Table for 2 at 7 PM?");

    const unsupportedMsgs = await handle.db
      .select()
      .from(messages)
      .where(eq(messages.whatsappMessageId, "wamid.incoming.unsupported.1"));
    expect(unsupportedMsgs.length).toBe(1);
    expect(unsupportedMsgs[0].messageType).toBe("unsupported");

    const reactionMsgs = await handle.db
      .select()
      .from(messages)
      .where(eq(messages.whatsappMessageId, "wamid.incoming.reaction.1"));
    expect(reactionMsgs.length).toBe(1);
    expect(reactionMsgs[0].bodyText).toBe("Reacted ❤️");
    expect(reactionMsgs[0].replyToMessageId).toBe(raviMsgs[0].id);

    const outReact = await request(runtime.app)
      .post("/api/messages/reaction")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({
        conversationId: raviMsgs[0].conversationId,
        targetMessageId: raviMsgs[0].id,
        emoji: "☕"
      });
    expect(outReact.status).toBe(201);
    expect(outReact.body.message.bodyText).toBe("Reacted ☕");
  });

  it("4. Outgoing message send (test mode), delivery status progression, and failed status error capture", async () => {
    const sendRes = await request(runtime.app)
      .post("/api/messages/text")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({
        phone: "918923119603",
        text: "Yes Ravi, reserved for 7 PM!"
      });
    expect(sendRes.status).toBe(201);
    expect(sendRes.body.simulated).toBe(true);
    const wamid = sendRes.body.message.whatsappMessageId as string;
    expect(wamid).toContain("wamid.test.");

    // Send status webhooks: read arrives, then out-of-order delivered must NOT downgrade read
    const readWebhook = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "WABA_1",
          changes: [
            {
              field: "messages",
              value: {
                statuses: [
                  { id: wamid, status: "read", timestamp: "1783934500", recipient_id: "918923119603" }
                ]
              }
            }
          ]
        }
      ]
    });
    await request(runtime.app)
      .post("/api/webhooks/whatsapp")
      .set("Content-Type", "application/json")
      .set("X-Hub-Signature-256", signMeta(readWebhook, config.metaAppSecret!))
      .send(readWebhook);
    await runtime.webhooks.drainPendingEvents();

    const deliveredLate = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "WABA_1",
          changes: [
            {
              field: "messages",
              value: {
                statuses: [
                  { id: wamid, status: "delivered", timestamp: "1783934450", recipient_id: "918923119603" }
                ]
              }
            }
          ]
        }
      ]
    });
    await request(runtime.app)
      .post("/api/webhooks/whatsapp")
      .set("Content-Type", "application/json")
      .set("X-Hub-Signature-256", signMeta(deliveredLate, config.metaAppSecret!))
      .send(deliveredLate);
    await runtime.webhooks.drainPendingEvents();

    const [msgRow] = await handle.db
      .select()
      .from(messages)
      .where(eq(messages.whatsappMessageId, wamid));
    expect(msgRow.status).toBe("read");

    // Failed webhook status stores error reason
    const send2 = await request(runtime.app)
      .post("/api/messages/text")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ phone: "918923119603", text: "Follow-up message" });
    const wamid2 = send2.body.message.whatsappMessageId as string;

    const failWebhook = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "WABA_1",
          changes: [
            {
              field: "messages",
              value: {
                statuses: [
                  {
                    id: wamid2,
                    status: "failed",
                    timestamp: "1783934600",
                    recipient_id: "918923119603",
                    errors: [{ code: 131047, title: "Re-engagement message", message: "24h window closed" }]
                  }
                ]
              }
            }
          ]
        }
      ]
    });
    await request(runtime.app)
      .post("/api/webhooks/whatsapp")
      .set("Content-Type", "application/json")
      .set("X-Hub-Signature-256", signMeta(failWebhook, config.metaAppSecret!))
      .send(failWebhook);
    await runtime.webhooks.drainPendingEvents();

    const [failedMsg] = await handle.db
      .select()
      .from(messages)
      .where(eq(messages.whatsappMessageId, wamid2));
    expect(failedMsg.status).toBe("failed");
    expect(failedMsg.failureReason).toBe("24h window closed");
  });

  it("5. Media upload validation, storage, and retrieval", async () => {
    // Reject unsupported MIME for image
    const badUpload = await request(runtime.app)
      .post("/api/media/upload")
      .set("Authorization", `Bearer ${agentToken}`)
      .field("kind", "image")
      .attach("file", Buffer.from("not-an-image"), {
        filename: "malware.exe",
        contentType: "application/x-msdownload"
      });
    expect(badUpload.status).toBe(422);

    // Accept valid PNG image
    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
    const okUpload = await request(runtime.app)
      .post("/api/media/upload")
      .set("Authorization", `Bearer ${agentToken}`)
      .field("kind", "image")
      .attach("file", pngBytes, { filename: "menu.png", contentType: "image/png" });
    expect(okUpload.status).toBe(201);
    const attId = okUpload.body.attachment.id as string;

    // Send media message
    const mediaSend = await request(runtime.app)
      .post("/api/messages/media")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({
        phone: "918923119603",
        mediaKind: "image",
        attachmentId: attId,
        caption: "Today's cold brew menu"
      });
    expect(mediaSend.status).toBe(201);

    // Retrieve stored bytes
    const download = await request(runtime.app)
      .get(`/api/media/${attId}`)
      .set("Authorization", `Bearer ${viewerToken}`);
    expect(download.status).toBe(200);
    expect(download.headers["content-type"]).toContain("image/png");
  });

  it("6. Templates: blocks unapproved template, sends approved template with variables", async () => {
    const [pendingTpl] = await handle.db
      .insert(whatsappTemplates)
      .values({
        name: "pending_promo",
        language: "en",
        category: "MARKETING",
        status: "PENDING",
        bodyText: "Hello {{1}}",
        variables: ["1"]
      })
      .returning();

    const [approvedTpl] = await handle.db
      .insert(whatsappTemplates)
      .values({
        name: "coupon_offer",
        language: "en",
        category: "MARKETING",
        status: "APPROVED",
        bodyText: "Hello {{1}}, enjoy {{2}} at Chapter One Cafe!",
        variables: ["1", "2"]
      })
      .returning();

    const blocked = await request(runtime.app)
      .post("/api/messages/template")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({
        phone: "918923119603",
        templateId: pendingTpl.id,
        variables: { "1": "Ravi" }
      });
    expect(blocked.status).toBe(422);

    const allowed = await request(runtime.app)
      .post("/api/messages/template")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({
        phone: "918923119603",
        templateId: approvedTpl.id,
        variables: { "1": "Ravi", "2": "CHAPTERONE10" }
      });
    expect(allowed.status).toBe(201);
    expect(allowed.body.message.bodyText).toBe("Hello Ravi, enjoy CHAPTERONE10 at Chapter One Cafe!");

    const [imageHeaderTpl] = await handle.db
      .insert(whatsappTemplates)
      .values({
        name: "coupon_offer_banner",
        language: "en",
        category: "MARKETING",
        status: "APPROVED",
        headerType: "IMAGE",
        bodyText: "Hello {{1}}, claim {{2}}!",
        variables: ["1", "2"]
      })
      .returning();

    const missingHeader = await request(runtime.app)
      .post("/api/messages/template")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({
        phone: "918923119603",
        templateId: imageHeaderTpl.id,
        variables: { "1": "Ravi", "2": "Free Coffee" }
      });
    expect(missingHeader.status).toBe(400);
    expect(typeof missingHeader.body.error).toBe("string");

    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
    const headerUpload = await request(runtime.app)
      .post("/api/media/upload")
      .set("Authorization", `Bearer ${agentToken}`)
      .field("kind", "image")
      .attach("file", pngBytes, { filename: "banner.png", contentType: "image/png" });
    expect(headerUpload.status).toBe(201);

    const withHeaderAttachment = await request(runtime.app)
      .post("/api/messages/template")
      .set("Authorization", `Bearer ${agentToken}`)
      .send({
        phone: "918923119603",
        templateId: imageHeaderTpl.id,
        variables: { "1": "Ravi", "2": "Free Coffee" },
        headerAttachmentId: headerUpload.body.attachment.id
      });
    expect(withHeaderAttachment.status).toBe(201);
  });

  it("7. Historical XLSX import: inspection, dry-run, duplicate detection, and chronological ordering", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("WHATSAPP_MESSAGES");
    ws.addRow([
      "conversationId", "customerId", "customerName", "phone", "direction",
      "messageType", "templateName", "messageText", "mediaType", "mediaUrl",
      "billNumber", "whatsappMessageId", "deliveryStatus", "timestamp", "staffName", "failureReason"
    ]);
    ws.addRow([
      8588087711, "crm_8588087711", "Honey Tyagi", 8588087711, "outgoing",
      "template", "invoice_receipt", "Invoice #B-1153", "application/pdf", "27076854485350262",
      "B-1153", "wamid.hist.1", "read", "2026-07-13T09:40:48.542Z", "System", null
    ]);
    ws.addRow([
      918588087711, "crm_8588087711", "Honey Tyagi", 918588087711, "incoming",
      "text", null, "Thanks for the coffee!", null, null,
      null, "wamid.hist.2", "read", "2026-07-13T09:45:00.000Z", null, null
    ]);
    // Duplicate wamid inside same workbook
    ws.addRow([
      918588087711, "crm_8588087711", "Honey Tyagi", 918588087711, "incoming",
      "text", null, "Thanks for the coffee!", null, null,
      null, "wamid.hist.2", "read", "2026-07-13T09:45:00.000Z", null, null
    ]);
    // Invalid row (missing phone)
    ws.addRow([
      null, null, "Broken", "", "incoming", "text", null, "Bad row", null, null,
      null, "wamid.hist.bad", "read", "2026-07-13T09:50:00.000Z", null, null
    ]);

    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const inspectRes = await request(runtime.app)
      .post("/api/imports/inspect-file")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("file", xlsxBuf, {
        filename: "meta_export.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
    expect(inspectRes.status).toBe(200);
    const { sessionId, inspection } = inspectRes.body;
    expect(inspection.worksheets[0].name).toBe("WHATSAPP_MESSAGES");
    const mapping = inspection.worksheets[0].suggestedMapping;

    // Dry run
    const dryRes = await request(runtime.app)
      .post(`/api/imports/run/${sessionId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        sheetName: "WHATSAPP_MESSAGES",
        importKind: "messages",
        columnMapping: mapping,
        dryRun: true
      });
    expect(dryRes.status).toBe(200);
    expect(dryRes.body.summary.totalRows).toBe(4);
    expect(dryRes.body.summary.validRows).toBe(2);
    expect(dryRes.body.summary.duplicateRows).toBe(1);
    expect(dryRes.body.summary.invalidRows).toBe(1);
    expect(dryRes.body.summary.unrecoverableMediaCount).toBe(1);

    // Commit import
    const commitRes = await request(runtime.app)
      .post(`/api/imports/run/${sessionId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        sheetName: "WHATSAPP_MESSAGES",
        importKind: "messages",
        columnMapping: mapping,
        dryRun: false
      });
    expect(commitRes.status).toBe(200);
    expect(commitRes.body.summary.messagesToImport).toBe(2);

    // Re-running dry-run after commit must detect existing DB duplicates
    const secondDry = await request(runtime.app)
      .post(`/api/imports/run/${sessionId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        sheetName: "WHATSAPP_MESSAGES",
        importKind: "messages",
        columnMapping: mapping,
        dryRun: true
      });
    expect(secondDry.body.summary.duplicateRows).toBe(3);
    expect(secondDry.body.summary.messagesToImport).toBe(0);

    // Verify chronological ordering & isHistorical flag
    const searchRes = await request(runtime.app)
      .get("/api/conversations?search=Honey%20Tyagi")
      .set("Authorization", `Bearer ${viewerToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.conversations.length).toBe(1);
    const convId = searchRes.body.conversations[0].id;

    const msgsRes = await request(runtime.app)
      .get(`/api/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${viewerToken}`);
    expect(msgsRes.body.messages.length).toBe(2);
    expect(msgsRes.body.messages[0].isHistorical).toBe(true);
    expect(msgsRes.body.messages[0].whatsappMessageId).toBe("wamid.hist.1");
    expect(msgsRes.body.messages[1].whatsappMessageId).toBe("wamid.hist.2");
    expect(msgsRes.body.messages[0].attachments[0].downloadStatus).toBe("legacy_unrecovered");
  });

  it("8. Campaigns: STOP opt-out suppression, explicit confirmation gate, and queue execution", async () => {
    // Customer 918588087711 replies STOP -> must be suppressed from campaigns
    const stopWebhook = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "WABA_1",
          changes: [
            {
              field: "messages",
              value: {
                messages: [
                  {
                    from: "918588087711",
                    id: "wamid.stop.1",
                    timestamp: "1783935000",
                    type: "text",
                    text: { body: "STOP" }
                  }
                ]
              }
            }
          ]
        }
      ]
    });
    await request(runtime.app)
      .post("/api/webhooks/whatsapp")
      .set("Content-Type", "application/json")
      .set("X-Hub-Signature-256", signMeta(stopWebhook, config.metaAppSecret!))
      .send(stopWebhook);
    await runtime.webhooks.drainPendingEvents();

    const [honey] = await handle.db
      .select()
      .from(customers)
      .where(eq(customers.phone, "918588087711"));
    expect(honey.whatsappOptIn).toBe(false);

    const [approvedTpl] = await handle.db
      .select()
      .from(whatsappTemplates)
      .where(eq(whatsappTemplates.name, "coupon_offer"));

    // Create campaign targeting both opted-out Honey and opted-in Ravi
    const campRes = await request(runtime.app)
      .post("/api/campaigns")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Coffee Weekend",
        templateId: approvedTpl.id,
        variables: { "2": "CAFE15" },
        csvPhones: ["918588087711", "918923119603"],
        onlyOptedIn: true
      });
    expect(campRes.status).toBe(201);
    expect(campRes.body.campaign.eligibleCount).toBe(1);
    expect(campRes.body.campaign.suppressedCount).toBe(1);

    const campId = campRes.body.campaign.id as string;

    // Launch without explicit confirmation must fail
    const unconfirmed = await request(runtime.app)
      .post(`/api/campaigns/${campId}/launch`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ confirmed: false });
    expect(unconfirmed.status).toBe(422);

    // Confirmed launch + run campaign worker
    const confirmed = await request(runtime.app)
      .post(`/api/campaigns/${campId}/launch`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ confirmed: true });
    expect(confirmed.status).toBe(200);

    await runtime.campaigns.processDueCampaigns();

    const listRes = await request(runtime.app)
      .get("/api/campaigns")
      .set("Authorization", `Bearer ${adminToken}`);
    const updatedCamp = listRes.body.campaigns.find((c: { id: string }) => c.id === campId);
    expect(updatedCamp.status).toBe("completed");
    expect(updatedCamp.sentCount).toBe(1);
    expect(updatedCamp.suppressedCount).toBe(1);
  });

  it("9. Global search and verified database backup creation", async () => {
    const globalSearch = await request(runtime.app)
      .get("/api/search?q=cold%20brew")
      .set("Authorization", `Bearer ${viewerToken}`);
    expect(globalSearch.status).toBe(200);
    expect(globalSearch.body.messages.length).toBeGreaterThanOrEqual(1);

    const backupRes = await request(runtime.app)
      .post("/api/backups")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(backupRes.status).toBe(201);
    expect(backupRes.body.backup.verified).toBe(true);

    const downloadRes = await request(runtime.app)
      .get(`/api/backups/${backupRes.body.backup.id}/download`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.text).toContain("Chapter One Cafe");
  });
});

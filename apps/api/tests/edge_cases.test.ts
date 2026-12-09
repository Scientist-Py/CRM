import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, type AppConfig } from "../src/config/env.js";
import { createDbHandle, type DbHandle } from "../src/db/index.js";
import { runMigrations } from "../src/db/migrate.js";
import { seedDatabase } from "../src/db/seed.js";
import { createCrmApp, type AppRuntime } from "../src/app.js";

describe("CRM Edge Cases — Notes, Labels, Exports, Retries, 24h Window & Timeline Import", () => {
  let tmpDir: string;
  let config: AppConfig;
  let handle: DbHandle;
  let runtime: AppRuntime;
  let adminToken = "";

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-edge-"));
    config = loadConfig({
      NODE_ENV: "test",
      PORT: "4101",
      DATABASE_URL: "pglite://memory",
      JWT_SECRET: "edge-test-jwt-secret-key-at-least-32-chars",
      META_APP_SECRET: "edge-app-secret",
      META_WEBHOOK_VERIFY_TOKEN: "edge-verify",
      WHATSAPP_TEST_MODE: "false",
      META_ACCESS_TOKEN: "",
      META_PHONE_NUMBER_ID: "",
      STORAGE_DRIVER: "local",
      LOCAL_STORAGE_DIR: path.join(tmpDir, "storage"),
      BACKUP_DIR: path.join(tmpDir, "backups")
    });

    handle = await createDbHandle(config);
    await runMigrations(handle);
    await seedDatabase(handle.db, config);
    runtime = createCrmApp(handle, config);

    const setup = await request(runtime.app).post("/api/auth/setup").send({
      email: "admin@chapteronecafe.com",
      name: "Admin",
      password: "Password123!"
    });
    adminToken = setup.body.token;
  });

  afterAll(async () => {
    runtime?.stopWorkers();
    await handle?.close();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("1. Enforces 24h customer service window when WHATSAPP_TEST_MODE=false", async () => {
    const custRes = await request(runtime.app)
      .post("/api/customers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ phone: "919111222333", name: "Closed Window Guest" });
    expect(custRes.status).toBe(201);

    const blockedRes = await request(runtime.app)
      .post("/api/messages/text")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        conversationId: custRes.body.conversation.id,
        text: "Free-form message outside 24h window"
      });
    expect(blockedRes.status).toBe(422);
    expect(blockedRes.body.error).toContain("24-hour");
  });

  it("2. Customer notes, labels, CSV export, transcript export, and audit logs", async () => {
    const custRes = await request(runtime.app)
      .post("/api/customers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ phone: "919222333444", name: "Ananya" });
    const customerId = custRes.body.customer.id as string;
    const convId = custRes.body.conversation.id as string;

    const noteRes = await request(runtime.app)
      .post(`/api/customers/${customerId}/notes`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ content: "Prefers oat milk latte" });
    expect(noteRes.status).toBe(201);

    const labelRes = await request(runtime.app)
      .post(`/api/customers/${customerId}/labels`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "VIP" });
    expect(labelRes.status).toBe(200);
    expect(labelRes.body.labels.some((l: { name: string }) => l.name === "VIP")).toBe(true);

    const csvRes = await request(runtime.app)
      .get("/api/customers/export/csv")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("Ananya");
    expect(csvRes.text).toContain("VIP");

    // Simulate incoming via webhook simulator & verify transcript export
    const simRes = await request(runtime.app)
      .post("/api/webhooks/whatsapp/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        kind: "incoming_text",
        phone: "919222333444",
        name: "Ananya",
        text: "Can I pre-order 2 croissants?"
      });
    expect(simRes.status).toBe(200);

    const exportJson = await request(runtime.app)
      .get(`/api/conversations/${convId}/export?format=json`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(exportJson.status).toBe(200);
    expect(exportJson.text).toContain("Can I pre-order 2 croissants?");

    const auditRes = await request(runtime.app)
      .get("/api/audit-logs")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.logs.some((l: { action: string }) => l.action === "customers.exported_csv")).toBe(true);
  });

  it("3. CustomerMaster & CustomerTimeline supplemental deduplication import", async () => {
    const wb = new ExcelJS.Workbook();
    const cm = wb.addWorksheet("CustomerMaster");
    cm.addRow([
      "customerId", "name", "phone", "created", "lastVisit",
      "visitCount", "totalLifetimeSpend", "loyaltyPoints", "whatsappOptIn", "lastInvoice"
    ]);
    cm.addRow(["crm_07302424886", "Maliaka", "07302424886", "2026-07-11T10:00:00Z", "2026-07-11", 3, 750, 7, true, "B-1200"]);
    cm.addRow(["crm_07302424886", "Maliaka", 7302424886, "2026-07-11T10:00:00Z", "2026-07-12", 4, 950, 9, true, "B-1205"]);

    const ct = wb.addWorksheet("CustomerTimeline");
    ct.addRow(["id", "phone", "timestamp", "eventType", "description"]);
    ct.addRow(["incoming_wamid.ct.1", 917302424886, "2026-07-12T11:00:00.000Z", "Incoming Message", 'Message body: "Loved the tiramisu!"']);
    ct.addRow(["incoming_wamid.ct.1", 917302424886, "2026-07-12T11:00:00.000Z", "Incoming Message", 'Message body: "Loved the tiramisu!"']);
    ct.addRow(["webhook_status_wamid.ct.1_read", 917302424886, "2026-07-12T11:01:00.000Z", "Invoice Read", "status changed to READ"]);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const insp = await request(runtime.app)
      .post("/api/imports/inspect-file")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("file", buf, {
        filename: "cm_ct.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
    expect(insp.status).toBe(200);
    const { sessionId, inspection } = insp.body;

    const cmSheet = inspection.worksheets.find((w: { name: string }) => w.name === "CustomerMaster");
    const ctSheet = inspection.worksheets.find((w: { name: string }) => w.name === "CustomerTimeline");

    const cmCommit = await request(runtime.app)
      .post(`/api/imports/run/${sessionId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        sheetName: "CustomerMaster",
        importKind: "customers",
        columnMapping: cmSheet.suggestedMapping,
        dryRun: false
      });
    expect(cmCommit.status).toBe(200);
    expect(cmCommit.body.summary.validRows).toBe(1);
    expect(cmCommit.body.summary.duplicateRows).toBe(1);

    const ctCommit = await request(runtime.app)
      .post(`/api/imports/run/${sessionId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        sheetName: "CustomerTimeline",
        importKind: "timeline_supplement",
        columnMapping: ctSheet.suggestedMapping,
        dryRun: false
      });
    expect(ctCommit.status).toBe(200);
    expect(ctCommit.body.summary.messagesToImport).toBe(1);
    expect(ctCommit.body.summary.duplicateRows).toBe(1);

    const searchRes = await request(runtime.app)
      .get("/api/search?q=tiramisu")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.messages.length).toBe(1);
    expect(searchRes.body.messages[0].bodyText).toBe("Loved the tiramisu!");
  });

  it("4. Disabling a staff user revokes session access immediately", async () => {
    const createRes = await request(runtime.app)
      .post("/api/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        email: "tempstaff@chapteronecafe.com",
        name: "Temp Staff",
        password: "TempPassword123!",
        role: "agent"
      });
    const staffId = createRes.body.user.id as string;

    const loginRes = await request(runtime.app).post("/api/auth/login").send({
      email: "tempstaff@chapteronecafe.com",
      password: "TempPassword123!"
    });
    const staffToken = loginRes.body.token as string;

    await request(runtime.app)
      .patch(`/api/users/${staffId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false });

    const blockedMe = await request(runtime.app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${staffToken}`);
    expect(blockedMe.status).toBe(401);
  });
});

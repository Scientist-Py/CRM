import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { loadConfig } from "../config/env.js";
import { createDbHandle } from "./index.js";
import { runMigrations } from "./migrate.js";
import { seedDatabase } from "./seed.js";
import { customers, conversations, messages } from "./schema.js";
import { RealtimeBus } from "../services/realtime.service.js";
import { ImportService } from "../services/import.service.js";
import { WhatsAppService } from "../services/whatsapp.service.js";
import { StorageService } from "../services/storage.service.js";

async function main() {
  const xlsxArg = process.argv[2];
  if (!xlsxArg) {
    console.error("Usage: tsx src/db/import-xlsx.ts <path-to-xlsx>");
    process.exit(1);
  }

  const cfg = loadConfig();
  const handle = await createDbHandle(cfg);
  await runMigrations(handle);
  await seedDatabase(handle.db, cfg);

  const [{ cnt: existingMsgs }] = await handle.db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(messages);

  if (existingMsgs === 0) {
    const buf = fs.readFileSync(path.resolve(xlsxArg));
    const importer = new ImportService(handle.db, cfg, new RealtimeBus());
    const wb = await importer.parseUploadedFile(buf, path.basename(xlsxArg));
    const insp = importer.inspectWorkbook(wb);

    for (const [sheetName, kind] of [
      ["CustomerMaster", "customers"],
      ["WHATSAPP_MESSAGES", "messages"],
      ["CustomerTimeline", "timeline_supplement"]
    ] as const) {
      const ws = insp.worksheets.find((w) => w.name === sheetName);
      if (!ws) continue;
      const res = await importer.executeImport({
        workbook: wb,
        sheetName,
        importKind: kind,
        columnMapping: ws.suggestedMapping,
        dryRun: false
      });
      console.log(`Imported ${sheetName}:`, {
        valid: res.validRows,
        duplicates: res.duplicateRows,
        invalid: res.invalidRows,
        imported: res.messagesToImport
      });
    }
  } else {
    console.log("Database already populated with messages:", existingMsgs);
  }

  const [{ cnt: custCount }] = await handle.db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(customers);
  const [{ cnt: convCount }] = await handle.db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(conversations);
  const [{ cnt: msgCount }] = await handle.db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(messages);

  const wa = new WhatsAppService(handle.db, cfg, new StorageService(cfg));
  const waStatus = await wa.verifyMetaConnection();

  console.log("LOCAL DB TOTALS:", { custCount, convCount, msgCount });
  console.log("WHATSAPP CONFIG STATUS:", waStatus);

  await handle.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

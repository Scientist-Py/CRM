import { loadConfig } from "./config/env.js";
import { createDbHandle } from "./db/index.js";
import { runMigrations } from "./db/migrate.js";
import { seedDatabase } from "./db/seed.js";
import { createCrmApp } from "./app.js";
import { logError, logInfo } from "./utils/logger.js";

async function main() {
  const config = loadConfig();
  const handle = await createDbHandle(config);
  await runMigrations(handle);
  await seedDatabase(handle.db, config);

  const runtime = createCrmApp(handle, config);
  runtime.startWorkers();

  const server = runtime.app.listen(config.port, () => {
    logInfo("crm_api_started", {
      port: config.port,
      driver: handle.driver,
      testMode: config.whatsappTestMode,
      graphVersion: config.metaGraphApiVersion
    });
  });

  const shutdown = async () => {
    runtime.stopWorkers();
    server.close();
    await handle.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  logError("crm_api_fatal", err);
  process.exit(1);
});

import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzleNodePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";
import type { AppConfig } from "../config/env.js";

export type AppDb =
  | PgliteDatabase<typeof schema>
  | NodePgDatabase<typeof schema>;

export interface DbHandle {
  db: AppDb;
  driver: "pglite" | "postgres";
  execSql: (sql: string) => Promise<void>;
  close: () => Promise<void>;
}

export async function createDbHandle(config: AppConfig): Promise<DbHandle> {
  if (config.databaseUrl.startsWith("pglite://")) {
    const target = config.databaseUrl.slice("pglite://".length);
    let client: PGlite;
    if (target === "memory" || target === ":memory:") {
      client = new PGlite();
    } else {
      const resolvedDir = path.resolve(process.cwd(), target);
      fs.mkdirSync(resolvedDir, { recursive: true });
      client = new PGlite(resolvedDir);
    }
    await client.waitReady;
    const db = drizzlePglite(client, { schema });
    return {
      db,
      driver: "pglite",
      execSql: async (sql: string) => {
        await client.exec(sql);
      },
      close: async () => {
        await client.close();
      }
    };
  }

  const pool = new Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
    max: 15
  });
  const db = drizzleNodePg(pool, { schema });
  return {
    db,
    driver: "postgres",
    execSql: async (sql: string) => {
      await pool.query(sql);
    },
    close: async () => {
      await pool.end();
    }
  };
}

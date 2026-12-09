import { eq, count } from "drizzle-orm";
import {
  PERMISSIONS,
  ROLE_NAMES,
  ROLE_PERMISSION_MAP,
  SUGGESTED_CUSTOMER_LABELS,
  type RoleName
} from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "./index.js";
import {
  appSettings,
  customerLabels,
  permissions,
  rolePermissions,
  roles,
  users
} from "./schema.js";
import { hashPassword } from "../utils/crypto.js";

const ROLE_DESCRIPTIONS: Record<RoleName, string> = {
  admin: "Full system administration, team management, WhatsApp config, backups, campaigns, and messaging",
  manager: "Manage messaging, customer profiles, templates, campaigns, historical imports, and backups",
  agent: "Handle customer conversations, send messages/templates, and manage customer notes/labels",
  viewer: "Read-only access to conversations, customer profiles, templates, and campaigns"
};

export async function seedDatabase(db: AppDb, config: AppConfig): Promise<void> {
  // 1. Roles
  const roleIdByName = new Map<string, string>();
  for (const roleName of ROLE_NAMES) {
    const existing = await db.select().from(roles).where(eq(roles.name, roleName)).limit(1);
    if (existing[0]) {
      roleIdByName.set(roleName, existing[0].id);
    } else {
      const [inserted] = await db
        .insert(roles)
        .values({ name: roleName, description: ROLE_DESCRIPTIONS[roleName] })
        .returning();
      roleIdByName.set(roleName, inserted.id);
    }
  }

  // 2. Permissions
  const permIdByCode = new Map<string, string>();
  for (const code of PERMISSIONS) {
    const existing = await db.select().from(permissions).where(eq(permissions.code, code)).limit(1);
    if (existing[0]) {
      permIdByCode.set(code, existing[0].id);
    } else {
      const [inserted] = await db
        .insert(permissions)
        .values({ code, description: code })
        .returning();
      permIdByCode.set(code, inserted.id);
    }
  }

  // 3. Role <-> Permission assignments
  const existingAssignments = await db.select().from(rolePermissions);
  const pairSet = new Set(existingAssignments.map((a) => `${a.roleId}:${a.permissionId}`));

  for (const roleName of ROLE_NAMES) {
    const roleId = roleIdByName.get(roleName)!;
    for (const permCode of ROLE_PERMISSION_MAP[roleName]) {
      const permId = permIdByCode.get(permCode)!;
      const key = `${roleId}:${permId}`;
      if (!pairSet.has(key)) {
        await db.insert(rolePermissions).values({ roleId, permissionId: permId });
        pairSet.add(key);
      }
    }
  }

  // 4. Suggested Customer Labels
  for (const label of SUGGESTED_CUSTOMER_LABELS) {
    const existing = await db
      .select()
      .from(customerLabels)
      .where(eq(customerLabels.name, label.name))
      .limit(1);
    if (!existing[0]) {
      await db.insert(customerLabels).values({ name: label.name, color: label.color });
    }
  }

  // 5. Default app settings
  const existingSettings = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, "default"))
    .limit(1);
  if (!existingSettings[0]) {
    await db.insert(appSettings).values({
      id: "default",
      businessName: "Chapter One Cafe",
      businessProfile: "Specialty coffee, artisanal food & warm hospitality",
      timezone: config.appTimezone,
      language: config.appDefaultLanguage,
      themeMode: "light",
      soundNotifications: true,
      desktopNotifications: true
    });
  }

  // 6. Optional bootstrap admin user ONLY if users table is empty AND BOOTSTRAP_ADMIN_PASSWORD is set
  const [{ value: userCount }] = await db.select({ value: count() }).from(users);
  if (userCount === 0 && config.bootstrapAdminPassword) {
    const adminRoleId = roleIdByName.get("admin")!;
    const passwordHash = await hashPassword(config.bootstrapAdminPassword);
    await db.insert(users).values({
      email: config.bootstrapAdminEmail,
      name: config.bootstrapAdminName,
      passwordHash,
      roleId: adminRoleId,
      isActive: true
    });
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("seed.ts")) {
  import("../config/env.js").then(async ({ loadConfig }) => {
    const { createDbHandle } = await import("./index.js");
    const { runMigrations } = await import("./migrate.js");
    const cfg = loadConfig();
    const handle = await createDbHandle(cfg);
    await runMigrations(handle);
    await seedDatabase(handle.db, cfg);
    await handle.close();
    console.log("Database seeded.");
  });
}

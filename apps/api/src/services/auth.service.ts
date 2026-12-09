import { count, eq } from "drizzle-orm";
import { ROLE_PERMISSION_MAP, type AuthUser, type PermissionCode, type RoleName } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { permissions, rolePermissions, roles, users } from "../db/schema.js";
import { hashPassword, signAccessToken, verifyPassword } from "../utils/crypto.js";

export class AuthError extends Error {
  constructor(message: string, public readonly statusCode = 401) {
    super(message);
  }
}

export async function needsInitialSetup(db: AppDb): Promise<boolean> {
  const [{ value }] = await db.select({ value: count() }).from(users);
  return value === 0;
}

export async function getAuthUserById(db: AppDb, userId: string): Promise<AuthUser | null> {
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      isActive: users.isActive,
      roleId: roles.id,
      roleName: roles.name
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) return null;

  const permRows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, row.roleId));

  const perms = (
    permRows.length > 0
      ? permRows.map((p) => p.code)
      : ROLE_PERMISSION_MAP[row.roleName as RoleName] ?? []
  ) as PermissionCode[];

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.roleName as RoleName,
    permissions: perms,
    isActive: row.isActive
  };
}

export async function setupInitialAdmin(
  db: AppDb,
  config: AppConfig,
  input: { email: string; name: string; password: string }
): Promise<{ user: AuthUser; token: string }> {
  const isEmpty = await needsInitialSetup(db);
  if (!isEmpty) {
    throw new AuthError("Initial admin setup has already been completed.", 409);
  }

  const [adminRole] = await db.select().from(roles).where(eq(roles.name, "admin")).limit(1);
  if (!adminRole) {
    throw new Error("Admin role not seeded.");
  }

  const passwordHash = await hashPassword(input.password);
  const [created] = await db
    .insert(users)
    .values({
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      passwordHash,
      roleId: adminRole.id,
      isActive: true,
      lastLoginAt: new Date()
    })
    .returning();

  const authUser = await getAuthUserById(db, created.id);
  if (!authUser) throw new Error("Failed to load created admin user.");

  const token = await signAccessToken(
    { sub: authUser.id, email: authUser.email, role: authUser.role },
    config.jwtSecret,
    config.jwtExpiresIn
  );
  return { user: authUser, token };
}

export async function loginWithPassword(
  db: AppDb,
  config: AppConfig,
  email: string,
  password: string
): Promise<{ user: AuthUser; token: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  const user = rows[0];
  if (!user) {
    throw new AuthError("Invalid email or password", 401);
  }
  if (!user.isActive) {
    throw new AuthError("Account is disabled. Contact an administrator.", 403);
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    throw new AuthError("Invalid email or password", 401);
  }

  await db
    .update(users)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, user.id));

  const authUser = await getAuthUserById(db, user.id);
  if (!authUser) {
    throw new AuthError("User role permissions unavailable", 403);
  }

  const token = await signAccessToken(
    { sub: authUser.id, email: authUser.email, role: authUser.role },
    config.jwtSecret,
    config.jwtExpiresIn
  );

  return { user: authUser, token };
}

export async function listStaffUsers(db: AppDb) {
  return db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: roles.name,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id));
}

export async function createStaffUser(
  db: AppDb,
  input: { email: string; name: string; password: string; role: RoleName }
) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);
  if (existing[0]) {
    throw new AuthError("A user with this email already exists.", 409);
  }

  const [roleRow] = await db.select().from(roles).where(eq(roles.name, input.role)).limit(1);
  if (!roleRow) {
    throw new AuthError("Invalid role specified.", 400);
  }

  const passwordHash = await hashPassword(input.password);
  const [created] = await db
    .insert(users)
    .values({
      email: normalizedEmail,
      name: input.name.trim(),
      passwordHash,
      roleId: roleRow.id,
      isActive: true
    })
    .returning();

  return getAuthUserById(db, created.id);
}

export async function updateStaffUser(
  db: AppDb,
  targetUserId: string,
  patch: { name?: string; role?: RoleName; isActive?: boolean; password?: string }
) {
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.name !== undefined) updates.name = patch.name.trim();
  if (patch.isActive !== undefined) updates.isActive = patch.isActive;
  if (patch.password) updates.passwordHash = await hashPassword(patch.password);
  if (patch.role) {
    const [roleRow] = await db.select().from(roles).where(eq(roles.name, patch.role)).limit(1);
    if (!roleRow) throw new AuthError("Invalid role", 400);
    updates.roleId = roleRow.id;
  }

  await db.update(users).set(updates).where(eq(users.id, targetUserId));
  return getAuthUserById(db, targetUserId);
}

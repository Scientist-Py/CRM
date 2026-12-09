import { Router } from "express";
import { createUserSchema, loginSchema, updateUserSchema } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { createAuthMiddleware, requirePermission, type AuthenticatedRequest } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import {
  AuthError,
  createStaffUser,
  listStaffUsers,
  loginWithPassword,
  needsInitialSetup,
  setupInitialAdmin,
  updateStaffUser
} from "../services/auth.service.js";
import { recordAuditLog } from "../services/audit.service.js";
import { z } from "zod";

const setupSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(120),
  password: z.string().min(8).max(128)
});

export function createAuthRouter(db: AppDb, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);
  const authRateLimit = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: "auth" });

  const cookieSameSite: "none" | "lax" = config.cookieSecure ? "none" : "lax";

  const setAuthCookie = (res: import("express").Response, token: string) => {
    res.cookie("crm_token", token, {
      httpOnly: true,
      sameSite: cookieSameSite,
      secure: config.cookieSecure,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/"
    });
  };

  router.get("/auth/status", async (_req, res) => {
    const setupRequired = await needsInitialSetup(db);
    res.json({ setupRequired });
  });

  router.post("/auth/setup", authRateLimit, async (req, res) => {
    const parsed = setupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid setup payload", issues: parsed.error.issues });
      return;
    }
    try {
      const { user, token } = await setupInitialAdmin(db, config, parsed.data);
      await recordAuditLog(db, {
        actorUserId: user.id,
        actorEmail: user.email,
        action: "auth.initial_admin_setup",
        resourceType: "user",
        resourceId: user.id,
        ipAddress: req.ip
      });
      setAuthCookie(res, token);
      res.status(201).json({ user, token });
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  router.post("/auth/login", authRateLimit, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid login payload", issues: parsed.error.issues });
      return;
    }
    try {
      const { user, token } = await loginWithPassword(
        db,
        config,
        parsed.data.email,
        parsed.data.password
      );
      await recordAuditLog(db, {
        actorUserId: user.id,
        actorEmail: user.email,
        action: "auth.login",
        resourceType: "user",
        resourceId: user.id,
        ipAddress: req.ip
      });
      setAuthCookie(res, token);
      res.json({ user, token });
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  router.post("/auth/logout", (_req, res) => {
    res.clearCookie("crm_token", {
      httpOnly: true,
      sameSite: cookieSameSite,
      secure: config.cookieSecure,
      path: "/"
    });
    res.json({ ok: true });
  });

  router.get("/auth/me", requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  router.get("/users", requireAuth, requirePermission("users:manage"), async (_req, res) => {
    const list = await listStaffUsers(db);
    res.json({ users: list });
  });

  router.post(
    "/users",
    requireAuth,
    requirePermission("users:manage"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid user input", issues: parsed.error.issues });
        return;
      }
      try {
        const created = await createStaffUser(db, parsed.data);
        await recordAuditLog(db, {
          actorUserId: req.user!.id,
          actorEmail: req.user!.email,
          action: "user.created",
          resourceType: "user",
          resourceId: created?.id ?? null,
          details: { targetEmail: parsed.data.email, role: parsed.data.role },
          ipAddress: req.ip
        });
        res.status(201).json({ user: created });
      } catch (err) {
        if (err instanceof AuthError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        throw err;
      }
    }
  );

  router.patch(
    "/users/:id",
    requireAuth,
    requirePermission("users:manage"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = updateUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid user update", issues: parsed.error.issues });
        return;
      }
      const updated = await updateStaffUser(db, String(req.params.id), parsed.data);
      if (!updated) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      await recordAuditLog(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: "user.updated",
        resourceType: "user",
        resourceId: String(req.params.id),
        details: { role: parsed.data.role, isActive: parsed.data.isActive },
        ipAddress: req.ip
      });
      res.json({ user: updated });
    }
  );

  return router;
}

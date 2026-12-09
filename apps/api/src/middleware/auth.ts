import type { NextFunction, Request, Response } from "express";
import type { AuthUser, PermissionCode } from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { verifyAccessToken } from "../utils/crypto.js";
import { getAuthUserById } from "../services/auth.service.js";

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function extractTokenFromRequest(req: Request): string | null {
  const cookieToken = req.cookies?.crm_token;
  if (typeof cookieToken === "string" && cookieToken.length > 0) {
    return cookieToken;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export function createAuthMiddleware(db: AppDb, config: AppConfig) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const token = extractTokenFromRequest(req);
    if (!token) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    try {
      const claims = await verifyAccessToken(token, config.jwtSecret);
      const user = await getAuthUserById(db, claims.sub);
      if (!user) {
        res.status(401).json({ error: "Session invalid or user inactive" });
        return;
      }
      req.user = user;
      next();
    } catch {
      res.status(401).json({ error: "Invalid or expired session token" });
    }
  };
}

export function requirePermission(permission: PermissionCode) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    if (!req.user.permissions.includes(permission)) {
      res.status(403).json({ error: `Forbidden: missing permission '${permission}'` });
      return;
    }
    next();
  };
}

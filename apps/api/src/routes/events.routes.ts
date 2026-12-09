import { Router } from "express";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import type { RealtimeBus } from "../services/realtime.service.js";

export function createEventsRouter(
  db: AppDb,
  config: AppConfig,
  realtime: RealtimeBus
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.get("/events/stream", requireAuth, (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: new Date().toISOString() })}\n\n`);
    const cleanup = realtime.addClient(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: keep-alive\n\n`);
      } catch {
        cleanup();
        clearInterval(heartbeat);
      }
    }, 20_000);
    heartbeat.unref();

    req.on("close", () => {
      cleanup();
      clearInterval(heartbeat);
    });
  });

  return router;
}

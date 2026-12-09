import { Router } from "express";
import { desc, eq } from "drizzle-orm";
import {
  assignLabelSchema,
  createCustomerNoteSchema,
  createCustomerSchema,
  updateCustomerSchema
} from "@crm/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  conversations,
  customerNotes,
  customerOptOuts,
  customers
} from "../db/schema.js";
import {
  createAuthMiddleware,
  requirePermission,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { recordAuditLog } from "../services/audit.service.js";
import {
  assignLabelToCustomer,
  ensureCustomerAndConversation,
  exportCustomersToCsv,
  getAllLabels,
  getCustomerDetails,
  listCustomers,
  removeLabelFromCustomer,
  setPhoneOptInStatus
} from "../services/customer.service.js";
import type { RealtimeBus } from "../services/realtime.service.js";

export function createCustomersRouter(
  db: AppDb,
  config: AppConfig,
  realtime: RealtimeBus
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.get(
    "/customers",
    requireAuth,
    requirePermission("customers:read"),
    async (req, res) => {
      const search = typeof req.query.search === "string" ? req.query.search : undefined;
      const labelId = typeof req.query.labelId === "string" ? req.query.labelId : undefined;
      const optInOnly = req.query.optInOnly === "true";
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const offset = req.query.offset ? Number(req.query.offset) : 0;

      const result = await listCustomers(db, { search, labelId, optInOnly, limit, offset });
      res.json(result);
    }
  );

  router.post(
    "/customers",
    requireAuth,
    requirePermission("customers:write"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = createCustomerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid customer payload", issues: parsed.error.issues });
        return;
      }
      try {
        const { customer, conversation } = await ensureCustomerAndConversation(db, {
          phone: parsed.data.phone,
          name: parsed.data.name,
          category: parsed.data.category,
          whatsappOptIn: parsed.data.whatsappOptIn
        });
        if (parsed.data.isImportant !== undefined || parsed.data.isArchived !== undefined) {
          await db
            .update(customers)
            .set({
              isImportant: parsed.data.isImportant ?? customer.isImportant,
              isArchived: parsed.data.isArchived ?? customer.isArchived,
              updatedAt: new Date()
            })
            .where(eq(customers.id, customer.id));
        }
        realtime.emit("customer.updated", { customerId: customer.id });
        res.status(201).json({ customer, conversation });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Failed to create customer" });
      }
    }
  );

  router.get(
    "/customers/export/csv",
    requireAuth,
    requirePermission("customers:export"),
    async (req: AuthenticatedRequest, res) => {
      const csv = await exportCustomersToCsv(db);
      await recordAuditLog(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: "customers.exported_csv",
        resourceType: "customer",
        ipAddress: req.ip
      });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="chapter-one-customers.csv"');
      res.send(csv);
    }
  );

  router.get(
    "/customers/:id",
    requireAuth,
    requirePermission("customers:read"),
    async (req, res) => {
      const details = await getCustomerDetails(db, String(req.params.id));
      if (!details) {
        res.status(404).json({ error: "Customer not found" });
        return;
      }
      res.json(details);
    }
  );

  router.patch(
    "/customers/:id",
    requireAuth,
    requirePermission("customers:write"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = updateCustomerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid customer update", issues: parsed.error.issues });
        return;
      }
      const id = String(req.params.id);
      const [existing] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: "Customer not found" });
        return;
      }

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (parsed.data.name !== undefined) patch.name = parsed.data.name.trim();
      if (parsed.data.category !== undefined) patch.category = parsed.data.category;
      if (parsed.data.isImportant !== undefined) patch.isImportant = parsed.data.isImportant;
      if (parsed.data.isArchived !== undefined) patch.isArchived = parsed.data.isArchived;

      await db.update(customers).set(patch).where(eq(customers.id, id));

      if (parsed.data.isArchived !== undefined || parsed.data.isImportant !== undefined) {
        const convPatch: Record<string, unknown> = { updatedAt: new Date() };
        if (parsed.data.isArchived !== undefined) convPatch.isArchived = parsed.data.isArchived;
        if (parsed.data.isImportant !== undefined) convPatch.isStarred = parsed.data.isImportant;
        await db.update(conversations).set(convPatch).where(eq(conversations.customerId, id));
      }

      if (parsed.data.whatsappOptIn !== undefined) {
        await setPhoneOptInStatus(
          db,
          existing.phone,
          parsed.data.whatsappOptIn,
          parsed.data.optOutReason ?? "Updated by staff in CRM",
          "staff_crm"
        );
      }

      realtime.emit("customer.updated", { customerId: id });
      realtime.emit("conversation.updated", { customerId: id });

      const updated = await getCustomerDetails(db, id);
      res.json(updated);
    }
  );

  router.post(
    "/customers/:id/notes",
    requireAuth,
    requirePermission("customers:write"),
    async (req: AuthenticatedRequest, res) => {
      const parsed = createCustomerNoteSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid note", issues: parsed.error.issues });
        return;
      }
      const [note] = await db
        .insert(customerNotes)
        .values({
          customerId: String(req.params.id),
          authorUserId: req.user!.id,
          authorName: req.user!.name,
          content: parsed.data.content.trim()
        })
        .returning();
      realtime.emit("customer.updated", { customerId: req.params.id });
      res.status(201).json({
        note: {
          id: note.id,
          content: note.content,
          authorName: note.authorName,
          createdAt: note.createdAt.toISOString()
        }
      });
    }
  );

  router.post(
    "/customers/:id/labels",
    requireAuth,
    requirePermission("customers:write"),
    async (req, res) => {
      const parsed = assignLabelSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid label payload", issues: parsed.error.issues });
        return;
      }
      const labels = await assignLabelToCustomer(db, String(req.params.id), parsed.data);
      realtime.emit("customer.updated", { customerId: req.params.id });
      realtime.emit("conversation.updated", { customerId: req.params.id });
      res.json({ labels });
    }
  );

  router.delete(
    "/customers/:id/labels/:labelId",
    requireAuth,
    requirePermission("customers:write"),
    async (req, res) => {
      const labels = await removeLabelFromCustomer(
        db,
        String(req.params.id),
        String(req.params.labelId)
      );
      realtime.emit("customer.updated", { customerId: req.params.id });
      realtime.emit("conversation.updated", { customerId: req.params.id });
      res.json({ labels });
    }
  );

  router.get(
    "/labels",
    requireAuth,
    requirePermission("customers:read"),
    async (_req, res) => {
      const labels = await getAllLabels(db);
      res.json({ labels });
    }
  );

  router.get(
    "/opt-outs",
    requireAuth,
    requirePermission("customers:read"),
    async (_req, res) => {
      const rows = await db
        .select()
        .from(customerOptOuts)
        .orderBy(desc(customerOptOuts.optedOutAt))
        .limit(500);
      res.json({ optOuts: rows });
    }
  );

  return router;
}

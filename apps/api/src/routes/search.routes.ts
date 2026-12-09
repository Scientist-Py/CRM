import { Router } from "express";
import { and, desc, eq, gte, ilike, inArray, lte, or } from "drizzle-orm";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/index.js";
import {
  customerLabelAssignments,
  customers,
  messages
} from "../db/schema.js";
import { createAuthMiddleware, requirePermission } from "../middleware/auth.js";

export function createSearchRouter(db: AppDb, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db, config);

  router.get(
    "/search",
    requireAuth,
    requirePermission("conversations:read"),
    async (req, res) => {
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const dateFrom = typeof req.query.dateFrom === "string" ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === "string" ? req.query.dateTo : undefined;
      const messageType = typeof req.query.messageType === "string" ? req.query.messageType : undefined;
      const labelId = typeof req.query.labelId === "string" ? req.query.labelId : undefined;

      let labelCustomerIds: string[] | null = null;
      if (labelId) {
        const rows = await db
          .select({ customerId: customerLabelAssignments.customerId })
          .from(customerLabelAssignments)
          .where(eq(customerLabelAssignments.labelId, labelId));
        labelCustomerIds = rows.map((r) => r.customerId);
        if (labelCustomerIds.length === 0) {
          res.json({ customers: [], messages: [] });
          return;
        }
      }

      const custConds = [];
      if (labelCustomerIds) custConds.push(inArray(customers.id, labelCustomerIds));
      if (q) {
        const digits = q.replace(/\D/g, "");
        custConds.push(
          digits
            ? or(ilike(customers.name, `%${q}%`), ilike(customers.phone, `%${digits}%`))
            : ilike(customers.name, `%${q}%`)
        );
      }

      const matchingCustomers =
        q || labelCustomerIds
          ? await db
              .select()
              .from(customers)
              .where(custConds.length > 0 ? and(...custConds) : undefined)
              .limit(30)
          : [];

      const msgConds = [];
      if (labelCustomerIds) msgConds.push(inArray(messages.customerId, labelCustomerIds));
      if (q) {
        const digits = q.replace(/\D/g, "");
        const subOr = [ilike(messages.bodyText, `%${q}%`)];
        if (digits) subOr.push(ilike(customers.phone, `%${digits}%`));
        subOr.push(ilike(customers.name, `%${q}%`));
        msgConds.push(or(...subOr));
      }
      if (messageType) msgConds.push(eq(messages.messageType, messageType));
      if (dateFrom) msgConds.push(gte(messages.originalTimestamp, new Date(dateFrom)));
      if (dateTo) msgConds.push(lte(messages.originalTimestamp, new Date(dateTo)));

      const matchingMessages =
        msgConds.length > 0
          ? await db
              .select({
                id: messages.id,
                conversationId: messages.conversationId,
                customerId: messages.customerId,
                customerName: customers.name,
                customerPhone: customers.phone,
                direction: messages.direction,
                messageType: messages.messageType,
                bodyText: messages.bodyText,
                status: messages.status,
                isHistorical: messages.isHistorical,
                originalTimestamp: messages.originalTimestamp
              })
              .from(messages)
              .innerJoin(customers, eq(messages.customerId, customers.id))
              .where(and(...msgConds))
              .orderBy(desc(messages.originalTimestamp))
              .limit(60)
          : [];

      res.json({
        customers: matchingCustomers,
        messages: matchingMessages
      });
    }
  );

  return router;
}

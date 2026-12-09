import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { CustomerCategory, CustomerDTO, LabelDTO } from "@crm/shared";
import type { AppDb } from "../db/index.js";
import {
  conversations,
  customerLabelAssignments,
  customerLabels,
  customerNotes,
  customerOptOuts,
  customers,
  messages
} from "../db/schema.js";
import { normalizePhone } from "../utils/phone.js";

function isPhoneLikeName(name: string, phone: string): boolean {
  const cleanName = name.replace(/\D/g, "");
  return !name.trim() || cleanName === phone || cleanName === phone.replace(/^91/, "");
}

export async function ensureCustomerAndConversation(
  db: AppDb,
  input: {
    phone: string;
    name?: string | null;
    legacyCustomerId?: string | null;
    category?: CustomerCategory;
    whatsappOptIn?: boolean;
    metadata?: Record<string, unknown>;
  }
) {
  const normalized = normalizePhone(input.phone);
  if (!normalized) {
    throw new Error(`Invalid phone number: ${input.phone}`);
  }

  const existing = await db
    .select()
    .from(customers)
    .where(eq(customers.phone, normalized))
    .limit(1);

  let customer = existing[0];
  let isNew = false;

  if (!customer) {
    isNew = true;
    const displayName = input.name?.trim() || normalized;
    const [inserted] = await db
      .insert(customers)
      .values({
        phone: normalized,
        name: displayName,
        legacyCustomerId: input.legacyCustomerId ?? null,
        category: input.category ?? "personal",
        whatsappOptIn: input.whatsappOptIn ?? true,
        metadata: input.metadata ?? {}
      })
      .returning();
    customer = inserted;
  } else {
    const patch: Record<string, unknown> = {};
    if (input.name?.trim() && isPhoneLikeName(customer.name, normalized)) {
      patch.name = input.name.trim();
    }
    if (input.legacyCustomerId && !customer.legacyCustomerId) {
      patch.legacyCustomerId = input.legacyCustomerId;
    }
    if (input.metadata && Object.keys(input.metadata).length > 0) {
      patch.metadata = { ...(customer.metadata ?? {}), ...input.metadata };
    }
    if (Object.keys(patch).length > 0) {
      patch.updatedAt = new Date();
      const [updated] = await db
        .update(customers)
        .set(patch)
        .where(eq(customers.id, customer.id))
        .returning();
      customer = updated;
    }
  }

  const existingConv = await db
    .select()
    .from(conversations)
    .where(eq(conversations.customerId, customer.id))
    .limit(1);

  let conversation = existingConv[0];
  if (!conversation) {
    const [createdConv] = await db
      .insert(conversations)
      .values({
        customerId: customer.id
      })
      .returning();
    conversation = createdConv;
  }

  return { customer, conversation, isNew };
}

export async function recalculateCustomerAndConversationStats(
  db: AppDb,
  customerId: string
): Promise<void> {
  const msgStats = await db
    .select({
      total: sql<number>`count(*)::int`,
      incoming: sql<number>`count(*) filter (where ${messages.direction} = 'incoming')::int`,
      outgoing: sql<number>`count(*) filter (where ${messages.direction} = 'outgoing')::int`,
      firstTs: sql<Date | null>`min(${messages.originalTimestamp})`,
      lastTs: sql<Date | null>`max(${messages.originalTimestamp})`,
      lastInTs: sql<Date | null>`max(${messages.originalTimestamp}) filter (where ${messages.direction} = 'incoming')`
    })
    .from(messages)
    .where(eq(messages.customerId, customerId));

  const s = msgStats[0];

  await db
    .update(customers)
    .set({
      totalMessages: s?.total ?? 0,
      totalIncomingMessages: s?.incoming ?? 0,
      totalOutgoingMessages: s?.outgoing ?? 0,
      firstConversationAt: s?.firstTs ? new Date(s.firstTs) : null,
      lastConversationAt: s?.lastTs ? new Date(s.lastTs) : null,
      updatedAt: new Date()
    })
    .where(eq(customers.id, customerId));

  const latest = await db
    .select()
    .from(messages)
    .where(eq(messages.customerId, customerId))
    .orderBy(desc(messages.originalTimestamp), desc(messages.createdAt))
    .limit(1);

  const lastMsg = latest[0];
  const preview = lastMsg
    ? lastMsg.bodyText?.trim() ||
      (lastMsg.templateName ? `[Template: ${lastMsg.templateName}]` : `[${lastMsg.messageType}]`)
    : null;

  await db
    .update(conversations)
    .set({
      lastMessagePreview: preview ? preview.slice(0, 180) : null,
      lastMessageDirection: lastMsg?.direction ?? null,
      lastMessageStatus: lastMsg?.status ?? null,
      lastMessageType: lastMsg?.messageType ?? null,
      lastMessageAt: lastMsg ? new Date(lastMsg.originalTimestamp) : null,
      lastIncomingAt: s?.lastInTs ? new Date(s.lastInTs) : null,
      updatedAt: new Date()
    })
    .where(eq(conversations.customerId, customerId));
}

export async function getLabelsByCustomerIds(
  db: AppDb,
  customerIds: string[]
): Promise<Map<string, LabelDTO[]>> {
  const map = new Map<string, LabelDTO[]>();
  if (customerIds.length === 0) return map;

  const rows = await db
    .select({
      customerId: customerLabelAssignments.customerId,
      id: customerLabels.id,
      name: customerLabels.name,
      color: customerLabels.color
    })
    .from(customerLabelAssignments)
    .innerJoin(customerLabels, eq(customerLabelAssignments.labelId, customerLabels.id))
    .where(inArray(customerLabelAssignments.customerId, customerIds));

  for (const r of rows) {
    const arr = map.get(r.customerId) ?? [];
    arr.push({ id: r.id, name: r.name, color: r.color });
    map.set(r.customerId, arr);
  }
  return map;
}

export async function listCustomers(
  db: AppDb,
  params: { search?: string; labelId?: string; optInOnly?: boolean; limit?: number; offset?: number }
) {
  const conditions = [];
  if (params.search?.trim()) {
    const q = `%${params.search.trim()}%`;
    const digits = params.search.replace(/\D/g, "");
    if (digits) {
      conditions.push(or(ilike(customers.name, q), ilike(customers.phone, `%${digits}%`)));
    } else {
      conditions.push(ilike(customers.name, q));
    }
  }
  if (params.optInOnly) {
    conditions.push(eq(customers.whatsappOptIn, true));
  }

  let customerIdsByLabel: string[] | null = null;
  if (params.labelId) {
    const rows = await db
      .select({ customerId: customerLabelAssignments.customerId })
      .from(customerLabelAssignments)
      .where(eq(customerLabelAssignments.labelId, params.labelId));
    customerIdsByLabel = rows.map((r) => r.customerId);
    if (customerIdsByLabel.length === 0) {
      return { items: [], total: 0 };
    }
    conditions.push(inArray(customers.id, customerIdsByLabel));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const limit = Math.min(params.limit ?? 100, 500);
  const offset = params.offset ?? 0;

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(customers)
    .where(whereClause);

  const rows = await db
    .select()
    .from(customers)
    .where(whereClause)
    .orderBy(desc(customers.lastConversationAt), desc(customers.createdAt))
    .limit(limit)
    .offset(offset);

  const labelMap = await getLabelsByCustomerIds(
    db,
    rows.map((r) => r.id)
  );

  const items: CustomerDTO[] = rows.map((c) => ({
    id: c.id,
    legacyCustomerId: c.legacyCustomerId,
    name: c.name,
    phone: c.phone,
    profileImageUrl: c.profileImageUrl,
    category: c.category as CustomerCategory,
    isImportant: c.isImportant,
    isArchived: c.isArchived,
    whatsappOptIn: c.whatsappOptIn,
    optedOutAt: c.optedOutAt?.toISOString() ?? null,
    optOutReason: c.optOutReason ?? null,
    firstConversationAt: c.firstConversationAt?.toISOString() ?? null,
    lastConversationAt: c.lastConversationAt?.toISOString() ?? null,
    totalMessages: c.totalMessages,
    totalIncomingMessages: c.totalIncomingMessages,
    totalOutgoingMessages: c.totalOutgoingMessages,
    labels: labelMap.get(c.id) ?? [],
    metadata: c.metadata,
    createdAt: c.createdAt.toISOString()
  }));

  return { items, total: countRow?.total ?? items.length };
}

export async function getCustomerDetails(db: AppDb, customerId: string) {
  const rows = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
  const c = rows[0];
  if (!c) return null;

  const labelMap = await getLabelsByCustomerIds(db, [c.id]);
  const notes = await db
    .select()
    .from(customerNotes)
    .where(eq(customerNotes.customerId, c.id))
    .orderBy(desc(customerNotes.createdAt));

  const conv = await db
    .select()
    .from(conversations)
    .where(eq(conversations.customerId, c.id))
    .limit(1);

  return {
    customer: {
      id: c.id,
      legacyCustomerId: c.legacyCustomerId,
      name: c.name,
      phone: c.phone,
      profileImageUrl: c.profileImageUrl,
      category: c.category as CustomerCategory,
      isImportant: c.isImportant,
      isArchived: c.isArchived,
      whatsappOptIn: c.whatsappOptIn,
      optedOutAt: c.optedOutAt?.toISOString() ?? null,
      optOutReason: c.optOutReason ?? null,
      firstConversationAt: c.firstConversationAt?.toISOString() ?? null,
      lastConversationAt: c.lastConversationAt?.toISOString() ?? null,
      totalMessages: c.totalMessages,
      totalIncomingMessages: c.totalIncomingMessages,
      totalOutgoingMessages: c.totalOutgoingMessages,
      labels: labelMap.get(c.id) ?? [],
      notesCount: notes.length,
      metadata: c.metadata,
      createdAt: c.createdAt.toISOString()
    } satisfies CustomerDTO,
    conversationId: conv[0]?.id ?? null,
    notes: notes.map((n) => ({
      id: n.id,
      content: n.content,
      authorName: n.authorName,
      createdAt: n.createdAt.toISOString()
    }))
  };
}

export async function setPhoneOptInStatus(
  db: AppDb,
  phone: string,
  optIn: boolean,
  reason: string,
  source: string
): Promise<void> {
  const normalized = normalizePhone(phone);
  if (!normalized) return;

  const existingCust = await db
    .select()
    .from(customers)
    .where(eq(customers.phone, normalized))
    .limit(1);
  const cust = existingCust[0];

  if (optIn) {
    if (cust) {
      await db
        .update(customers)
        .set({
          whatsappOptIn: true,
          optedOutAt: null,
          optOutReason: null,
          updatedAt: new Date()
        })
        .where(eq(customers.id, cust.id));
    }
    await db
      .update(customerOptOuts)
      .set({ resubscribedAt: new Date() })
      .where(eq(customerOptOuts.phone, normalized));
  } else {
    if (cust) {
      await db
        .update(customers)
        .set({
          whatsappOptIn: false,
          optedOutAt: new Date(),
          optOutReason: reason,
          updatedAt: new Date()
        })
        .where(eq(customers.id, cust.id));
    }

    const existingOpt = await db
      .select()
      .from(customerOptOuts)
      .where(eq(customerOptOuts.phone, normalized))
      .limit(1);

    if (existingOpt[0]) {
      await db
        .update(customerOptOuts)
        .set({
          customerId: cust?.id ?? existingOpt[0].customerId,
          reason,
          source,
          optedOutAt: new Date(),
          resubscribedAt: null
        })
        .where(eq(customerOptOuts.id, existingOpt[0].id));
    } else {
      await db.insert(customerOptOuts).values({
        customerId: cust?.id ?? null,
        phone: normalized,
        reason,
        source
      });
    }
  }
}

export async function getAllLabels(db: AppDb): Promise<LabelDTO[]> {
  const rows = await db.select().from(customerLabels).orderBy(customerLabels.name);
  return rows.map((r) => ({ id: r.id, name: r.name, color: r.color }));
}

export async function assignLabelToCustomer(
  db: AppDb,
  customerId: string,
  input: { labelId?: string; name?: string; color?: string }
): Promise<LabelDTO[]> {
  let labelId = input.labelId;
  if (!labelId && input.name) {
    const trimmed = input.name.trim();
    const existing = await db
      .select()
      .from(customerLabels)
      .where(eq(customerLabels.name, trimmed))
      .limit(1);
    if (existing[0]) {
      labelId = existing[0].id;
    } else {
      const [created] = await db
        .insert(customerLabels)
        .values({ name: trimmed, color: input.color ?? "#008069" })
        .returning();
      labelId = created.id;
    }
  }

  if (labelId) {
    const existingPair = await db
      .select()
      .from(customerLabelAssignments)
      .where(
        and(
          eq(customerLabelAssignments.customerId, customerId),
          eq(customerLabelAssignments.labelId, labelId)
        )
      )
      .limit(1);
    if (!existingPair[0]) {
      await db.insert(customerLabelAssignments).values({ customerId, labelId });
    }
  }

  const map = await getLabelsByCustomerIds(db, [customerId]);
  return map.get(customerId) ?? [];
}

export async function removeLabelFromCustomer(
  db: AppDb,
  customerId: string,
  labelId: string
): Promise<LabelDTO[]> {
  await db
    .delete(customerLabelAssignments)
    .where(
      and(
        eq(customerLabelAssignments.customerId, customerId),
        eq(customerLabelAssignments.labelId, labelId)
      )
    );
  const map = await getLabelsByCustomerIds(db, [customerId]);
  return map.get(customerId) ?? [];
}

export async function exportCustomersToCsv(db: AppDb): Promise<string> {
  const { items } = await listCustomers(db, { limit: 10000, offset: 0 });
  const header = [
    "id",
    "legacyCustomerId",
    "name",
    "phone",
    "category",
    "whatsappOptIn",
    "isImportant",
    "isArchived",
    "totalMessages",
    "totalIncomingMessages",
    "totalOutgoingMessages",
    "firstConversationAt",
    "lastConversationAt",
    "labels"
  ];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [header.join(",")];
  for (const c of items) {
    lines.push(
      [
        c.id,
        c.legacyCustomerId ?? "",
        c.name,
        c.phone,
        c.category,
        c.whatsappOptIn,
        c.isImportant,
        c.isArchived,
        c.totalMessages,
        c.totalIncomingMessages,
        c.totalOutgoingMessages,
        c.firstConversationAt ?? "",
        c.lastConversationAt ?? "",
        c.labels.map((l) => l.name).join("; ")
      ]
        .map(esc)
        .join(",")
    );
  }
  return lines.join("\n");
}

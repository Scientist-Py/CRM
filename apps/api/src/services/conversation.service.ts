import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import type {
  AttachmentDTO,
  ConversationSummaryDTO,
  CustomerCategory,
  MessageDTO,
  MessageDirection,
  MessageSource,
  MessageStatus,
  MessageType
} from "@crm/shared";
import type { AppDb } from "../db/index.js";
import {
  conversations,
  customerLabelAssignments,
  customers,
  messageAttachments,
  messages
} from "../db/schema.js";
import { getLabelsByCustomerIds } from "./customer.service.js";

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export function computeServiceWindow(lastIncomingAt: Date | null): {
  open: boolean;
  expiresAt: string | null;
} {
  if (!lastIncomingAt) return { open: false, expiresAt: null };
  const expiresMs = lastIncomingAt.getTime() + TWENTY_FOUR_HOURS_MS;
  return {
    open: Date.now() < expiresMs,
    expiresAt: new Date(expiresMs).toISOString()
  };
}

export async function listConversations(
  db: AppDb,
  params: {
    filter?: "all" | "unread" | "personal" | "business_inquiry" | "orders" | "archived" | "starred";
    search?: string;
    labelId?: string;
    messageType?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
  }
): Promise<ConversationSummaryDTO[]> {
  const filter = params.filter ?? "all";
  const conditions = [];

  if (filter === "archived") {
    conditions.push(eq(conversations.isArchived, true));
  } else {
    conditions.push(eq(conversations.isArchived, false));
  }

  if (filter === "unread") {
    conditions.push(sql`${conversations.unreadCount} > 0`);
  } else if (filter === "starred") {
    conditions.push(eq(conversations.isStarred, true));
  } else if (filter === "personal" || filter === "business_inquiry" || filter === "orders") {
    conditions.push(eq(customers.category, filter));
  }

  if (params.labelId) {
    const assigned = await db
      .select({ customerId: customerLabelAssignments.customerId })
      .from(customerLabelAssignments)
      .where(eq(customerLabelAssignments.labelId, params.labelId));
    const ids = assigned.map((a) => a.customerId);
    if (ids.length === 0) return [];
    conditions.push(inArray(customers.id, ids));
  }

  if (params.messageType || params.dateFrom || params.dateTo) {
    const msgConds = [];
    if (params.messageType) msgConds.push(eq(messages.messageType, params.messageType));
    if (params.dateFrom) msgConds.push(gte(messages.originalTimestamp, new Date(params.dateFrom)));
    if (params.dateTo) msgConds.push(lte(messages.originalTimestamp, new Date(params.dateTo)));
    const matchingConvs = await db
      .selectDistinct({ conversationId: messages.conversationId })
      .from(messages)
      .where(and(...msgConds));
    const convIds = matchingConvs.map((m) => m.conversationId);
    if (convIds.length === 0) return [];
    conditions.push(inArray(conversations.id, convIds));
  }

  if (params.search?.trim()) {
    const term = params.search.trim();
    const pattern = `%${term}%`;
    const digits = term.replace(/\D/g, "");

    const msgMatches = await db
      .selectDistinct({ conversationId: messages.conversationId })
      .from(messages)
      .where(ilike(messages.bodyText, pattern));
    const msgConvIds = msgMatches.map((m) => m.conversationId);

    const searchOrs = [ilike(customers.name, pattern)];
    if (digits) searchOrs.push(ilike(customers.phone, `%${digits}%`));
    if (msgConvIds.length > 0) searchOrs.push(inArray(conversations.id, msgConvIds));
    conditions.push(or(...searchOrs));
  }

  const rows = await db
    .select({
      conv: conversations,
      cust: customers
    })
    .from(conversations)
    .innerJoin(customers, eq(conversations.customerId, customers.id))
    .where(and(...conditions))
    .orderBy(
      desc(conversations.isPinned),
      desc(sql`coalesce(${conversations.lastMessageAt}, ${conversations.createdAt})`)
    )
    .limit(Math.min(params.limit ?? 200, 500));

  const labelMap = await getLabelsByCustomerIds(
    db,
    rows.map((r) => r.cust.id)
  );

  return rows.map(({ conv, cust }) => {
    const win = computeServiceWindow(conv.lastIncomingAt);
    return {
      id: conv.id,
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone,
      profileImageUrl: cust.profileImageUrl,
      category: cust.category as CustomerCategory,
      whatsappOptIn: cust.whatsappOptIn,
      labels: labelMap.get(cust.id) ?? [],
      unreadCount: conv.unreadCount,
      isPinned: conv.isPinned,
      isMuted: conv.isMuted,
      isArchived: conv.isArchived,
      isStarred: conv.isStarred,
      lastMessagePreview: conv.lastMessagePreview,
      lastMessageDirection: (conv.lastMessageDirection as MessageDirection | null) ?? null,
      lastMessageStatus: (conv.lastMessageStatus as MessageStatus | null) ?? null,
      lastMessageType: (conv.lastMessageType as MessageType | null) ?? null,
      lastMessageAt: conv.lastMessageAt?.toISOString() ?? null,
      lastIncomingAt: conv.lastIncomingAt?.toISOString() ?? null,
      serviceWindowOpen: win.open,
      serviceWindowExpiresAt: win.expiresAt
    };
  });
}

export async function getConversationMessages(
  db: AppDb,
  conversationId: string,
  params?: { search?: string; limit?: number }
): Promise<MessageDTO[]> {
  const conds = [eq(messages.conversationId, conversationId)];
  if (params?.search?.trim()) {
    conds.push(ilike(messages.bodyText, `%${params.search.trim()}%`));
  }

  const rows = await db
    .select()
    .from(messages)
    .where(and(...conds))
    .orderBy(asc(messages.originalTimestamp), asc(messages.createdAt))
    .limit(Math.min(params?.limit ?? 1000, 5000));

  if (rows.length === 0) return [];

  const msgIds = rows.map((r) => r.id);
  const attachRows = await db
    .select()
    .from(messageAttachments)
    .where(inArray(messageAttachments.messageId, msgIds));

  const attachMap = new Map<string, AttachmentDTO[]>();
  for (const a of attachRows) {
    if (!a.messageId) continue;
    const arr = attachMap.get(a.messageId) ?? [];
    arr.push({
      id: a.id,
      kind: a.kind,
      mimeType: a.mimeType,
      fileName: a.fileName,
      fileSize: a.fileSize,
      storageKey: a.storageKey,
      downloadUrl: a.downloadStatus === "stored" ? `/api/media/${a.id}` : null,
      metaMediaId: a.metaMediaId,
      downloadStatus: a.downloadStatus as AttachmentDTO["downloadStatus"],
      errorMessage: a.errorMessage
    });
    attachMap.set(a.messageId, arr);
  }

  const byId = new Map(rows.map((r) => [r.id, r]));

  return rows.map((m) => {
    const parent = m.replyToMessageId ? byId.get(m.replyToMessageId) : undefined;
    return {
      id: m.id,
      conversationId: m.conversationId,
      customerId: m.customerId,
      whatsappMessageId: m.whatsappMessageId,
      direction: m.direction as MessageDirection,
      messageType: m.messageType as MessageType,
      source: m.source as MessageSource,
      isHistorical: m.isHistorical,
      bodyText: m.bodyText,
      templateName: m.templateName,
      status: m.status as MessageStatus,
      failureReason: m.failureReason,
      failureCode: m.failureCode,
      replyToMessageId: m.replyToMessageId,
      replyToSnippet: parent
        ? {
            id: parent.id,
            bodyText: parent.bodyText,
            direction: parent.direction as MessageDirection,
            messageType: parent.messageType as MessageType
          }
        : null,
      isForwarded: m.isForwarded,
      frequentlyForwarded: m.frequentlyForwarded,
      staffName: m.staffName,
      billNumber: m.billNumber,
      originalTimestamp: m.originalTimestamp.toISOString(),
      createdAt: m.createdAt.toISOString(),
      attachments: attachMap.get(m.id) ?? [],
      rawMetadata: m.rawMetadata ?? null
    };
  });
}

export async function markConversationRead(db: AppDb, conversationId: string): Promise<void> {
  await db
    .update(conversations)
    .set({ unreadCount: 0, updatedAt: new Date() })
    .where(eq(conversations.id, conversationId));
}

export async function exportConversationTranscript(
  db: AppDb,
  conversationId: string
): Promise<{ conversation: Record<string, unknown>; messages: MessageDTO[] } | null> {
  const convRows = await db
    .select({ conv: conversations, cust: customers })
    .from(conversations)
    .innerJoin(customers, eq(conversations.customerId, customers.id))
    .where(eq(conversations.id, conversationId))
    .limit(1);

  if (!convRows[0]) return null;
  const msgs = await getConversationMessages(db, conversationId, { limit: 5000 });
  return {
    conversation: {
      id: convRows[0].conv.id,
      customerId: convRows[0].cust.id,
      customerName: convRows[0].cust.name,
      customerPhone: convRows[0].cust.phone,
      exportedAt: new Date().toISOString()
    },
    messages: msgs
  };
}

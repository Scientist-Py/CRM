import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex("roles_name_uq").on(t.name)]
);

export const permissions = pgTable(
  "permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex("permissions_code_uq").on(t.code)]
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" })
  },
  (t) => [uniqueIndex("role_permissions_pair_uq").on(t.roleId, t.permissionId)]
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id),
    isActive: boolean("is_active").default(true).notNull(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)]
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacyCustomerId: text("legacy_customer_id"),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    profileImageUrl: text("profile_image_url"),
    category: text("category").default("personal").notNull(),
    isImportant: boolean("is_important").default(false).notNull(),
    isArchived: boolean("is_archived").default(false).notNull(),
    whatsappOptIn: boolean("whatsapp_opt_in").default(true).notNull(),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
    optOutReason: text("opt_out_reason"),
    firstConversationAt: timestamp("first_conversation_at", { withTimezone: true }),
    lastConversationAt: timestamp("last_conversation_at", { withTimezone: true }),
    totalMessages: integer("total_messages").default(0).notNull(),
    totalIncomingMessages: integer("total_incoming_messages").default(0).notNull(),
    totalOutgoingMessages: integer("total_outgoing_messages").default(0).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    uniqueIndex("customers_phone_uq").on(t.phone),
    index("customers_name_idx").on(t.name),
    index("customers_category_idx").on(t.category),
    index("customers_last_conv_idx").on(t.lastConversationAt)
  ]
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    unreadCount: integer("unread_count").default(0).notNull(),
    isPinned: boolean("is_pinned").default(false).notNull(),
    isMuted: boolean("is_muted").default(false).notNull(),
    isArchived: boolean("is_archived").default(false).notNull(),
    isStarred: boolean("is_starred").default(false).notNull(),
    lastMessagePreview: text("last_message_preview"),
    lastMessageDirection: text("last_message_direction"),
    lastMessageStatus: text("last_message_status"),
    lastMessageType: text("last_message_type"),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    lastIncomingAt: timestamp("last_incoming_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    uniqueIndex("conversations_customer_uq").on(t.customerId),
    index("conversations_list_idx").on(t.isArchived, t.isPinned, t.lastMessageAt)
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    whatsappMessageId: text("whatsapp_message_id"),
    direction: text("direction").notNull(),
    messageType: text("message_type").notNull(),
    source: text("source").default("crm_outbound").notNull(),
    isHistorical: boolean("is_historical").default(false).notNull(),
    importJobId: uuid("import_job_id"),
    bodyText: text("body_text"),
    templateName: text("template_name"),
    templateLanguage: text("template_language"),
    status: text("status").default("accepted").notNull(),
    failureReason: text("failure_reason"),
    failureCode: text("failure_code"),
    replyToMessageId: uuid("reply_to_message_id"),
    replyToWamid: text("reply_to_wamid"),
    isForwarded: boolean("is_forwarded").default(false).notNull(),
    frequentlyForwarded: boolean("frequently_forwarded").default(false).notNull(),
    staffUserId: uuid("staff_user_id").references(() => users.id, { onDelete: "set null" }),
    staffName: text("staff_name"),
    billNumber: text("bill_number"),
    rawMetadata: jsonb("raw_metadata").$type<Record<string, unknown>>(),
    originalTimestamp: timestamp("original_timestamp", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    uniqueIndex("messages_wamid_uq").on(t.whatsappMessageId),
    index("messages_conv_ts_idx").on(t.conversationId, t.originalTimestamp),
    index("messages_customer_ts_idx").on(t.customerId, t.originalTimestamp),
    index("messages_type_idx").on(t.messageType),
    index("messages_status_idx").on(t.status)
  ]
);

export const messageStatusEvents = pgTable(
  "message_status_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "cascade" }),
    whatsappMessageId: text("whatsapp_message_id").notNull(),
    status: text("status").notNull(),
    errorCode: text("error_code"),
    errorTitle: text("error_title"),
    errorMessage: text("error_message"),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>(),
    eventTimestamp: timestamp("event_timestamp", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    uniqueIndex("msg_status_dedup_uq").on(t.whatsappMessageId, t.status, t.eventTimestamp),
    index("msg_status_wamid_idx").on(t.whatsappMessageId)
  ]
);

export const messageAttachments = pgTable(
  "message_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    mimeType: text("mime_type"),
    fileName: text("file_name"),
    fileSize: integer("file_size"),
    storageDriver: text("storage_driver").default("local").notNull(),
    storageKey: text("storage_key"),
    metaMediaId: text("meta_media_id"),
    sha256: text("sha256"),
    downloadStatus: text("download_status").default("pending").notNull(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    index("attachments_msg_idx").on(t.messageId),
    index("attachments_meta_id_idx").on(t.metaMediaId)
  ]
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    source: text("source").default("meta_direct").notNull(),
    eventType: text("event_type").default("whatsapp_business_account").notNull(),
    payloadHash: text("payload_hash").notNull(),
    signatureValid: boolean("signature_valid").default(false).notNull(),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().notNull(),
    status: text("status").default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    lastError: text("last_error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    retainUntil: timestamp("retain_until", { withTimezone: true }).notNull()
  },
  (t) => [
    index("webhook_events_status_idx").on(t.status, t.receivedAt),
    index("webhook_events_hash_idx").on(t.payloadHash)
  ]
);

export const whatsappTemplates = pgTable(
  "whatsapp_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    metaTemplateId: text("meta_template_id"),
    name: text("name").notNull(),
    language: text("language").default("en").notNull(),
    category: text("category").notNull(),
    status: text("status").notNull(),
    headerType: text("header_type"),
    headerText: text("header_text"),
    bodyText: text("body_text").notNull(),
    footerText: text("footer_text"),
    buttons: jsonb("buttons")
      .$type<Array<{ type: string; text: string; url?: string; phone_number?: string }>>()
      .default([])
      .notNull(),
    variables: jsonb("variables").$type<string[]>().default([]).notNull(),
    rawComponents: jsonb("raw_components").$type<Array<Record<string, unknown>>>().default([]).notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex("templates_name_lang_uq").on(t.name, t.language)]
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => whatsappTemplates.id),
    templateVariables: jsonb("template_variables").$type<Record<string, string>>().default({}).notNull(),
    audienceFilter: jsonb("audience_filter").$type<Record<string, unknown>>().default({}).notNull(),
    status: text("status").default("draft").notNull(),
    totalRecipients: integer("total_recipients").default(0).notNull(),
    eligibleCount: integer("eligible_count").default(0).notNull(),
    suppressedCount: integer("suppressed_count").default(0).notNull(),
    sentCount: integer("sent_count").default(0).notNull(),
    deliveredCount: integer("delivered_count").default(0).notNull(),
    readCount: integer("read_count").default(0).notNull(),
    failedCount: integer("failed_count").default(0).notNull(),
    confirmedByUserId: uuid("confirmed_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [index("campaigns_status_idx").on(t.status, t.scheduledAt)]
);

export const campaignRecipients = pgTable(
  "campaign_recipients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    phone: text("phone").notNull(),
    customerName: text("customer_name"),
    status: text("status").default("pending").notNull(),
    suppressionReason: text("suppression_reason"),
    messageId: uuid("message_id").references(() => messages.id, { onDelete: "set null" }),
    whatsappMessageId: text("whatsapp_message_id"),
    errorMessage: text("error_message"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    uniqueIndex("campaign_recipient_phone_uq").on(t.campaignId, t.phone),
    index("campaign_recipient_status_idx").on(t.campaignId, t.status)
  ]
);

export const customerLabels = pgTable(
  "customer_labels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    color: text("color").default("#008069").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex("customer_labels_name_uq").on(t.name)]
);

export const customerLabelAssignments = pgTable(
  "customer_label_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    labelId: uuid("label_id")
      .notNull()
      .references(() => customerLabels.id, { onDelete: "cascade" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex("cust_label_pair_uq").on(t.customerId, t.labelId)]
);

export const customerNotes = pgTable(
  "customer_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    authorName: text("author_name"),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [index("customer_notes_cust_idx").on(t.customerId, t.createdAt)]
);

export const customerOptOuts = pgTable(
  "customer_opt_outs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    phone: text("phone").notNull(),
    reason: text("reason").default("STOP keyword").notNull(),
    source: text("source").default("whatsapp_keyword").notNull(),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true }).defaultNow().notNull(),
    resubscribedAt: timestamp("resubscribed_at", { withTimezone: true })
  },
  (t) => [uniqueIndex("customer_opt_outs_phone_uq").on(t.phone)]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorEmail: text("actor_email"),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    details: jsonb("details").$type<Record<string, unknown>>().default({}).notNull(),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    index("audit_logs_created_idx").on(t.createdAt),
    index("audit_logs_actor_idx").on(t.actorUserId)
  ]
);

export const importJobs = pgTable(
  "import_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceType: text("source_type").notNull(),
    sourceName: text("source_name").notNull(),
    sheetName: text("sheet_name").notNull(),
    importKind: text("import_kind").notNull(),
    dryRun: boolean("dry_run").default(true).notNull(),
    status: text("status").default("pending").notNull(),
    columnMapping: jsonb("column_mapping").$type<Record<string, string | null>>().notNull(),
    totalRows: integer("total_rows").default(0).notNull(),
    validRows: integer("valid_rows").default(0).notNull(),
    invalidRows: integer("invalid_rows").default(0).notNull(),
    duplicateRows: integer("duplicate_rows").default(0).notNull(),
    existingCustomers: integer("existing_customers").default(0).notNull(),
    newCustomers: integer("new_customers").default(0).notNull(),
    messagesImported: integer("messages_imported").default(0).notNull(),
    summary: jsonb("summary").$type<Record<string, unknown>>().default({}).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true })
  },
  (t) => [index("import_jobs_created_idx").on(t.createdAt)]
);

export const importRecords = pgTable(
  "import_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    importJobId: uuid("import_job_id")
      .notNull()
      .references(() => importJobs.id, { onDelete: "cascade" }),
    rowNumber: integer("row_number").notNull(),
    status: text("status").notNull(),
    reason: text("reason"),
    phone: text("phone"),
    whatsappMessageId: text("whatsapp_message_id"),
    rawData: jsonb("raw_data").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [index("import_records_job_idx").on(t.importJobId, t.status)]
);

export const backupRecords = pgTable(
  "backup_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    triggerType: text("trigger_type").default("manual").notNull(),
    status: text("status").default("completed").notNull(),
    filePath: text("file_path").notNull(),
    fileSizeBytes: integer("file_size_bytes").default(0).notNull(),
    sha256: text("sha256").notNull(),
    verified: boolean("verified").default(false).notNull(),
    counts: jsonb("counts").$type<Record<string, number>>().default({}).notNull(),
    errorMessage: text("error_message"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [index("backup_records_created_idx").on(t.createdAt)]
);

export const appSettings = pgTable("app_settings", {
  id: text("id").primaryKey(),
  businessName: text("business_name").default("Chapter One Cafe").notNull(),
  businessProfile: text("business_profile").default("Specialty coffee, artisanal food & warm hospitality").notNull(),
  timezone: text("timezone").default("Asia/Kolkata").notNull(),
  language: text("language").default("en").notNull(),
  themeMode: text("theme_mode").default("light").notNull(),
  soundNotifications: boolean("sound_notifications").default(true).notNull(),
  desktopNotifications: boolean("desktop_notifications").default(true).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});

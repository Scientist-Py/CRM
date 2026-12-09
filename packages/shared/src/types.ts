import type {
  CustomerCategory,
  MessageDirection,
  MessageSource,
  MessageStatus,
  MessageType,
  PermissionCode,
  RoleName
} from "./constants.js";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: RoleName;
  permissions: PermissionCode[];
  isActive: boolean;
}

export interface LabelDTO {
  id: string;
  name: string;
  color: string;
}

export interface CustomerNoteDTO {
  id: string;
  content: string;
  authorName: string | null;
  createdAt: string;
}

export interface CustomerDTO {
  id: string;
  legacyCustomerId: string | null;
  name: string;
  phone: string;
  profileImageUrl: string | null;
  category: CustomerCategory;
  isImportant: boolean;
  isArchived: boolean;
  whatsappOptIn: boolean;
  optedOutAt: string | null;
  optOutReason: string | null;
  firstConversationAt: string | null;
  lastConversationAt: string | null;
  totalMessages: number;
  totalIncomingMessages: number;
  totalOutgoingMessages: number;
  labels: LabelDTO[];
  notesCount?: number;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface AttachmentDTO {
  id: string;
  kind: string;
  mimeType: string | null;
  fileName: string | null;
  fileSize: number | null;
  storageKey: string | null;
  downloadUrl: string | null;
  metaMediaId: string | null;
  downloadStatus: "stored" | "pending" | "expired_or_unavailable" | "legacy_unrecovered";
  errorMessage: string | null;
}

export interface MessageDTO {
  id: string;
  conversationId: string;
  customerId: string;
  whatsappMessageId: string | null;
  direction: MessageDirection;
  messageType: MessageType;
  source: MessageSource;
  isHistorical: boolean;
  bodyText: string | null;
  templateName: string | null;
  status: MessageStatus;
  failureReason: string | null;
  failureCode: string | null;
  replyToMessageId: string | null;
  replyToSnippet?: {
    id: string;
    bodyText: string | null;
    direction: MessageDirection;
    messageType: MessageType;
  } | null;
  isForwarded: boolean;
  frequentlyForwarded: boolean;
  staffName: string | null;
  billNumber: string | null;
  originalTimestamp: string;
  createdAt: string;
  attachments: AttachmentDTO[];
  rawMetadata?: Record<string, unknown> | null;
}

export interface ConversationSummaryDTO {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  profileImageUrl: string | null;
  category: CustomerCategory;
  whatsappOptIn: boolean;
  labels: LabelDTO[];
  unreadCount: number;
  isPinned: boolean;
  isMuted: boolean;
  isArchived: boolean;
  isStarred: boolean;
  lastMessagePreview: string | null;
  lastMessageDirection: MessageDirection | null;
  lastMessageStatus: MessageStatus | null;
  lastMessageType: MessageType | null;
  lastMessageAt: string | null;
  lastIncomingAt: string | null;
  serviceWindowOpen: boolean;
  serviceWindowExpiresAt: string | null;
}

export interface WhatsAppTemplateDTO {
  id: string;
  metaTemplateId: string | null;
  name: string;
  language: string;
  category: string;
  status: string;
  headerType: string | null;
  headerText: string | null;
  bodyText: string;
  footerText: string | null;
  buttons: Array<{ type: string; text: string; url?: string; phone_number?: string }>;
  variables: string[];
  lastSyncedAt: string | null;
}

export interface CampaignDTO {
  id: string;
  name: string;
  templateId: string;
  templateName: string;
  status: "draft" | "scheduled" | "running" | "paused" | "completed" | "failed";
  totalRecipients: number;
  eligibleCount: number;
  suppressedCount: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ImportInspectionResult {
  sourceType: "google_sheets" | "xlsx" | "csv";
  sourceLabel: string;
  worksheets: Array<{
    name: string;
    rowCount: number;
    headers: string[];
    sampleRows: Array<Record<string, unknown>>;
    suggestedKind: "messages" | "customers" | "timeline_supplement";
    suggestedMapping: Record<string, string | null>;
    notes: string[];
  }>;
}

export interface ImportDryRunSummary {
  jobId: string;
  sheetName: string;
  importKind: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  existingCustomers: number;
  newCustomers: number;
  messagesToImport: number;
  unrecoverableMediaCount: number;
  limitations: string[];
  previewRows: Array<{
    rowNumber: number;
    status: "valid" | "duplicate" | "invalid";
    reason?: string;
    phone?: string;
    customerName?: string;
    direction?: string;
    timestamp?: string;
    messagePreview?: string;
  }>;
}

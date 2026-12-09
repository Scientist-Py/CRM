export const APP_BRAND_NAME = "Chapter One Cafe";

export const SUGGESTED_CUSTOMER_LABELS = [
  { name: "Regular Customer", color: "#008069" },
  { name: "New Customer", color: "#0D9488" },
  { name: "Student", color: "#4F46E5" },
  { name: "VIP", color: "#B45309" },
  { name: "Complaint", color: "#DC2626" },
  { name: "Order Inquiry", color: "#0284C7" },
  { name: "Promotion", color: "#7C3AED" },
  { name: "Follow-up Required", color: "#EA580C" }
] as const;

export const CUSTOMER_CATEGORIES = [
  "personal",
  "business_inquiry",
  "orders",
  "other"
] as const;
export type CustomerCategory = (typeof CUSTOMER_CATEGORIES)[number];

export const MESSAGE_DIRECTIONS = ["incoming", "outgoing"] as const;
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

export const MESSAGE_STATUSES = [
  "scheduled",
  "accepted",
  "sent",
  "delivered",
  "read",
  "failed"
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export const MESSAGE_TYPES = [
  "text",
  "image",
  "video",
  "audio",
  "voice",
  "document",
  "sticker",
  "location",
  "contacts",
  "interactive",
  "button",
  "reaction",
  "template",
  "unsupported"
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const MESSAGE_SOURCES = [
  "meta_webhook",
  "apps_script_forward",
  "crm_outbound",
  "campaign",
  "historical_import",
  "test_simulator"
] as const;
export type MessageSource = (typeof MESSAGE_SOURCES)[number];

export const ROLE_NAMES = ["admin", "manager", "agent", "viewer"] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

export const PERMISSIONS = [
  "conversations:read",
  "messages:send",
  "customers:read",
  "customers:write",
  "customers:export",
  "templates:read",
  "templates:sync",
  "campaigns:read",
  "campaigns:manage",
  "imports:execute",
  "settings:read",
  "settings:manage",
  "users:manage",
  "backups:manage",
  "audit:read"
] as const;
export type PermissionCode = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSION_MAP: Record<RoleName, PermissionCode[]> = {
  admin: [...PERMISSIONS],
  manager: [
    "conversations:read",
    "messages:send",
    "customers:read",
    "customers:write",
    "customers:export",
    "templates:read",
    "templates:sync",
    "campaigns:read",
    "campaigns:manage",
    "imports:execute",
    "settings:read",
    "backups:manage",
    "audit:read"
  ],
  agent: [
    "conversations:read",
    "messages:send",
    "customers:read",
    "customers:write",
    "templates:read",
    "campaigns:read"
  ],
  viewer: [
    "conversations:read",
    "customers:read",
    "templates:read",
    "campaigns:read"
  ]
};

/**
 * Meta WhatsApp Cloud API officially supported upload media specs.
 * Source: Meta WhatsApp Cloud API Media documentation.
 */
export const META_MEDIA_LIMITS: Record<
  "image" | "video" | "audio" | "document" | "sticker",
  { maxBytes: number; mimeTypes: readonly string[]; label: string }
> = {
  image: {
    maxBytes: 5 * 1024 * 1024, // 5 MB
    mimeTypes: ["image/jpeg", "image/png"],
    label: "Image (JPEG/PNG up to 5 MB)"
  },
  video: {
    maxBytes: 16 * 1024 * 1024, // 16 MB
    mimeTypes: ["video/mp4", "video/3gpp"],
    label: "Video (MP4/3GPP up to 16 MB)"
  },
  audio: {
    maxBytes: 16 * 1024 * 1024, // 16 MB
    mimeTypes: ["audio/aac", "audio/mp4", "audio/mpeg", "audio/amr", "audio/ogg"],
    label: "Audio / Voice Note (AAC/MP4/MPEG/AMR/OGG Opus up to 16 MB)"
  },
  document: {
    maxBytes: 100 * 1024 * 1024, // 100 MB
    mimeTypes: [
      "text/plain",
      "application/pdf",
      "application/vnd.ms-powerpoint",
      "application/msword",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ],
    label: "Document (PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT up to 100 MB)"
  },
  sticker: {
    maxBytes: 500 * 1024, // 100 KB static, 500 KB animated
    mimeTypes: ["image/webp"],
    label: "Sticker (WebP up to 100 KB static / 500 KB animated)"
  }
};

export const CRM_IMPORT_TARGET_FIELDS = [
  { key: "phone", label: "Customer Phone Number", required: true },
  { key: "customerName", label: "Customer Name", required: false },
  { key: "messageText", label: "Message Text / Body", required: false },
  { key: "direction", label: "Direction (incoming/outgoing)", required: false },
  { key: "timestamp", label: "Original Timestamp", required: true },
  { key: "messageType", label: "Message Type", required: false },
  { key: "whatsappMessageId", label: "Meta Message ID (wamid)", required: false },
  { key: "deliveryStatus", label: "Delivery Status", required: false },
  { key: "templateName", label: "Template Name", required: false },
  { key: "mediaType", label: "Media MIME Type", required: false },
  { key: "mediaUrl", label: "Media URL / Meta Media ID", required: false },
  { key: "billNumber", label: "Reference / Bill Number", required: false },
  { key: "staffName", label: "Staff Name", required: false },
  { key: "failureReason", label: "Failure Reason", required: false },
  { key: "customerId", label: "Legacy Customer ID", required: false },
  { key: "conversationId", label: "Legacy Conversation ID", required: false },
  { key: "whatsappOptIn", label: "WhatsApp Opt-In", required: false },
  { key: "notes", label: "Customer Notes", required: false },
  { key: "tags", label: "Tags / Labels", required: false }
] as const;

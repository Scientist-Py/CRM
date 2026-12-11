import { z } from "zod";
import {
  CUSTOMER_CATEGORIES,
  MESSAGE_DIRECTIONS,
  MESSAGE_STATUSES,
  MESSAGE_TYPES,
  ROLE_NAMES
} from "./constants.js";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

export const createUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(120),
  password: z.string().min(8).max(128),
  role: z.enum(ROLE_NAMES)
});

export const updateUserSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  role: z.enum(ROLE_NAMES).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).max(128).optional()
});

export const createCustomerSchema = z.object({
  phone: z.string().min(7).max(24),
  name: z.string().min(1).max(160).optional(),
  category: z.enum(CUSTOMER_CATEGORIES).optional(),
  isImportant: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  whatsappOptIn: z.boolean().optional()
});

export const updateCustomerSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  category: z.enum(CUSTOMER_CATEGORIES).optional(),
  isImportant: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  whatsappOptIn: z.boolean().optional(),
  optOutReason: z.string().max(300).optional()
});

export const createCustomerNoteSchema = z.object({
  content: z.string().min(1).max(4000)
});

export const assignLabelSchema = z.object({
  labelId: z.string().uuid().optional(),
  name: z.string().min(1).max(60).optional(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional()
});

export const updateConversationSchema = z.object({
  isPinned: z.boolean().optional(),
  isMuted: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  isStarred: z.boolean().optional(),
  markRead: z.boolean().optional()
});

export const sendTextMessageSchema = z.object({
  conversationId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  phone: z.string().optional(),
  text: z.string().min(1).max(4096),
  replyToMessageId: z.string().uuid().optional()
});

export const sendMediaMessageSchema = z.object({
  conversationId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  phone: z.string().optional(),
  mediaKind: z.enum(["image", "video", "audio", "document", "sticker"]),
  attachmentId: z.string().uuid(),
  caption: z.string().max(1024).optional(),
  replyToMessageId: z.string().uuid().optional(),
  isVoiceNote: z.boolean().optional()
});

export const sendTemplateMessageSchema = z.object({
  conversationId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  phone: z.string().optional(),
  templateId: z.string().uuid(),
  variables: z.record(z.string(), z.string()).default({}),
  headerMediaUrl: z.string().url().optional(),
  headerAttachmentId: z.string().uuid().optional()
});

export const sendReactionMessageSchema = z.object({
  conversationId: z.string().uuid(),
  targetMessageId: z.string().uuid(),
  emoji: z.string().max(16)
});

export const createCampaignSchema = z.object({
  name: z.string().min(1).max(160),
  templateId: z.string().uuid(),
  variables: z.record(z.string(), z.string()).default({}),
  labelIds: z.array(z.string().uuid()).default([]),
  customerIds: z.array(z.string().uuid()).default([]),
  csvPhones: z.array(z.string()).default([]),
  onlyOptedIn: z.boolean().default(true),
  scheduledAt: z.string().datetime().nullable().optional()
});

export const importColumnMappingSchema = z.record(z.string(), z.string().nullable());

export const runImportSchema = z.object({
  sheetName: z.string().min(1),
  importKind: z.enum(["messages", "customers", "timeline_supplement"]).default("messages"),
  columnMapping: importColumnMappingSchema,
  dryRun: z.boolean().default(true)
});

export const updateSettingsSchema = z.object({
  businessName: z.string().min(1).max(160).optional(),
  businessProfile: z.string().max(1000).optional(),
  timezone: z.string().min(1).max(80).optional(),
  language: z.string().min(2).max(20).optional(),
  themeMode: z.enum(["light", "dark"]).optional(),
  soundNotifications: z.boolean().optional(),
  desktopNotifications: z.boolean().optional()
});

export const conversationFilterSchema = z.object({
  filter: z
    .enum(["all", "unread", "personal", "business_inquiry", "orders", "archived", "starred"])
    .default("all"),
  search: z.string().optional(),
  labelId: z.string().uuid().optional(),
  messageType: z.enum(MESSAGE_TYPES).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional()
});

export const messageRowSchema = z.object({
  direction: z.enum(MESSAGE_DIRECTIONS),
  status: z.enum(MESSAGE_STATUSES),
  type: z.enum(MESSAGE_TYPES)
});

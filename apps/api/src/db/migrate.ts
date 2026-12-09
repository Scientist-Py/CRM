import type { DbHandle } from "./index.js";

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS roles_name_uq ON roles(name);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS permissions_code_uq ON permissions(code);

CREATE TABLE IF NOT EXISTS role_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS role_permissions_pair_uq ON role_permissions(role_id, permission_id);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role_id UUID NOT NULL REFERENCES roles(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users(email);

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_customer_id TEXT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  profile_image_url TEXT,
  category TEXT NOT NULL DEFAULT 'personal',
  is_important BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  opted_out_at TIMESTAMPTZ,
  opt_out_reason TEXT,
  first_conversation_at TIMESTAMPTZ,
  last_conversation_at TIMESTAMPTZ,
  total_messages INTEGER NOT NULL DEFAULT 0,
  total_incoming_messages INTEGER NOT NULL DEFAULT 0,
  total_outgoing_messages INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone_uq ON customers(phone);
CREATE INDEX IF NOT EXISTS customers_name_idx ON customers(name);
CREATE INDEX IF NOT EXISTS customers_category_idx ON customers(category);
CREATE INDEX IF NOT EXISTS customers_last_conv_idx ON customers(last_conversation_at);

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  unread_count INTEGER NOT NULL DEFAULT 0,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  is_muted BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  is_starred BOOLEAN NOT NULL DEFAULT FALSE,
  last_message_preview TEXT,
  last_message_direction TEXT,
  last_message_status TEXT,
  last_message_type TEXT,
  last_message_at TIMESTAMPTZ,
  last_incoming_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_customer_uq ON conversations(customer_id);
CREATE INDEX IF NOT EXISTS conversations_list_idx ON conversations(is_archived, is_pinned, last_message_at);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  whatsapp_message_id TEXT,
  direction TEXT NOT NULL,
  message_type TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'crm_outbound',
  is_historical BOOLEAN NOT NULL DEFAULT FALSE,
  import_job_id UUID,
  body_text TEXT,
  template_name TEXT,
  template_language TEXT,
  status TEXT NOT NULL DEFAULT 'accepted',
  failure_reason TEXT,
  failure_code TEXT,
  reply_to_message_id UUID,
  reply_to_wamid TEXT,
  is_forwarded BOOLEAN NOT NULL DEFAULT FALSE,
  frequently_forwarded BOOLEAN NOT NULL DEFAULT FALSE,
  staff_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  staff_name TEXT,
  bill_number TEXT,
  raw_metadata JSONB,
  original_timestamp TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS messages_wamid_uq ON messages(whatsapp_message_id);
CREATE INDEX IF NOT EXISTS messages_conv_ts_idx ON messages(conversation_id, original_timestamp);
CREATE INDEX IF NOT EXISTS messages_customer_ts_idx ON messages(customer_id, original_timestamp);
CREATE INDEX IF NOT EXISTS messages_type_idx ON messages(message_type);
CREATE INDEX IF NOT EXISTS messages_status_idx ON messages(status);

CREATE TABLE IF NOT EXISTS message_status_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID REFERENCES messages(id) ON DELETE CASCADE,
  whatsapp_message_id TEXT NOT NULL,
  status TEXT NOT NULL,
  error_code TEXT,
  error_title TEXT,
  error_message TEXT,
  raw_payload JSONB,
  event_timestamp TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS msg_status_dedup_uq ON message_status_events(whatsapp_message_id, status, event_timestamp);
CREATE INDEX IF NOT EXISTS msg_status_wamid_idx ON message_status_events(whatsapp_message_id);

CREATE TABLE IF NOT EXISTS message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID REFERENCES messages(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  mime_type TEXT,
  file_name TEXT,
  file_size INTEGER,
  storage_driver TEXT NOT NULL DEFAULT 'local',
  storage_key TEXT,
  meta_media_id TEXT,
  sha256 TEXT,
  download_status TEXT NOT NULL DEFAULT 'pending',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS attachments_msg_idx ON message_attachments(message_id);
CREATE INDEX IF NOT EXISTS attachments_meta_id_idx ON message_attachments(meta_media_id);

CREATE TABLE IF NOT EXISTS webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL DEFAULT 'meta_direct',
  event_type TEXT NOT NULL DEFAULT 'whatsapp_business_account',
  payload_hash TEXT NOT NULL,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  raw_payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  retain_until TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS webhook_events_status_idx ON webhook_events(status, received_at);
CREATE INDEX IF NOT EXISTS webhook_events_hash_idx ON webhook_events(payload_hash);

CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meta_template_id TEXT,
  name TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  category TEXT NOT NULL,
  status TEXT NOT NULL,
  header_type TEXT,
  header_text TEXT,
  body_text TEXT NOT NULL,
  footer_text TEXT,
  buttons JSONB NOT NULL DEFAULT '[]'::jsonb,
  variables JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_components JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS templates_name_lang_uq ON whatsapp_templates(name, language);

CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  template_id UUID NOT NULL REFERENCES whatsapp_templates(id),
  template_variables JSONB NOT NULL DEFAULT '{}'::jsonb,
  audience_filter JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',
  total_recipients INTEGER NOT NULL DEFAULT 0,
  eligible_count INTEGER NOT NULL DEFAULT 0,
  suppressed_count INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  read_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  confirmed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  scheduled_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS campaigns_status_idx ON campaigns(status, scheduled_at);

CREATE TABLE IF NOT EXISTS campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  customer_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  suppression_reason TEXT,
  message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  whatsapp_message_id TEXT,
  error_message TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS campaign_recipient_phone_uq ON campaign_recipients(campaign_id, phone);
CREATE INDEX IF NOT EXISTS campaign_recipient_status_idx ON campaign_recipients(campaign_id, status);

CREATE TABLE IF NOT EXISTS customer_labels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#008069',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_labels_name_uq ON customer_labels(name);

CREATE TABLE IF NOT EXISTS customer_label_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label_id UUID NOT NULL REFERENCES customer_labels(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS cust_label_pair_uq ON customer_label_assignments(customer_id, label_id);

CREATE TABLE IF NOT EXISTS customer_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS customer_notes_cust_idx ON customer_notes(customer_id, created_at);

CREATE TABLE IF NOT EXISTS customer_opt_outs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'STOP keyword',
  source TEXT NOT NULL DEFAULT 'whatsapp_keyword',
  opted_out_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resubscribed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_opt_outs_phone_uq ON customer_opt_outs(phone);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON audit_logs(actor_user_id);

CREATE TABLE IF NOT EXISTS import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type TEXT NOT NULL,
  source_name TEXT NOT NULL,
  sheet_name TEXT NOT NULL,
  import_kind TEXT NOT NULL,
  dry_run BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'pending',
  column_mapping JSONB NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  valid_rows INTEGER NOT NULL DEFAULT 0,
  invalid_rows INTEGER NOT NULL DEFAULT 0,
  duplicate_rows INTEGER NOT NULL DEFAULT 0,
  existing_customers INTEGER NOT NULL DEFAULT 0,
  new_customers INTEGER NOT NULL DEFAULT 0,
  messages_imported INTEGER NOT NULL DEFAULT 0,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS import_jobs_created_idx ON import_jobs(created_at);

CREATE TABLE IF NOT EXISTS import_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_job_id UUID NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  phone TEXT,
  whatsapp_message_id TEXT,
  raw_data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS import_records_job_idx ON import_records(import_job_id, status);

CREATE TABLE IF NOT EXISTS backup_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'completed',
  file_path TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS backup_records_created_idx ON backup_records(created_at);

CREATE TABLE IF NOT EXISTS app_settings (
  id TEXT PRIMARY KEY,
  business_name TEXT NOT NULL DEFAULT 'Chapter One Cafe',
  business_profile TEXT NOT NULL DEFAULT 'Specialty coffee, artisanal food & warm hospitality',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  language TEXT NOT NULL DEFAULT 'en',
  theme_mode TEXT NOT NULL DEFAULT 'light',
  sound_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  desktop_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export async function runMigrations(handle: DbHandle): Promise<void> {
  await handle.execSql(SCHEMA_SQL);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("migrate.ts")) {
  import("../config/env.js").then(async ({ loadConfig }) => {
    const { createDbHandle } = await import("./index.js");
    const cfg = loadConfig();
    const handle = await createDbHandle(cfg);
    await runMigrations(handle);
    await handle.close();
    console.log(`Migrations applied via ${handle.driver}.`);
  });
}

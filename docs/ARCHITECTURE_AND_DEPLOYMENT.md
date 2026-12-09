# Chapter One Cafe — Architecture & Production Deployment Guide

## 1. System Architecture

- **Frontend (`apps/web`)**: Next.js (App Router), TypeScript, Tailwind CSS. WhatsApp Desktop-inspired 3-pane layout (`LeftSidebar`, `ConversationList`, `ChatWindow`, plus slide-over `CustomerDrawer` and dedicated `Contacts`, `Templates`, `Campaigns`, `Settings` views). Hosted on **Vercel** over HTTPS.
- **Backend (`apps/api`)**: Node.js, TypeScript, Express, Drizzle ORM, SSE real-time stream (`/api/events/stream`), background workers for webhook event processing, campaign delivery throttling, webhook retention cleanup, and scheduled daily backups. Hosted on **Render** or **Railway** (or Docker container) over HTTPS.
- **Database**: **PostgreSQL** (Supabase PostgreSQL in production; `@electric-sql/pglite` real embedded PostgreSQL for zero-dependency local development & automated tests). 22 relational tables with UUID primary keys, foreign keys, UTC timestamps, `original_timestamp` preservation, and search indexes.
- **Object Storage**: Supabase Storage (`STORAGE_DRIVER=supabase`), S3/R2 (`STORAGE_DRIVER=s3`), or local disk (`STORAGE_DRIVER=local` for dev).
- **POS Isolation**: Completely independent from Chapter One Cafe's POS system; communicates exclusively with PostgreSQL, object storage, Meta WhatsApp Cloud API, and read-only Google Sheets import.

## 2. Production Deployment Steps

### Step A — Database & Storage (Supabase)
1. Create a Supabase project and copy the PostgreSQL Transaction/Session URI into `DATABASE_URL` with `DATABASE_SSL=true`.
2. Create a private storage bucket named `whatsapp-media` in Supabase Storage.
3. Set `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET=whatsapp-media`.

### Step B — Backend API (Render / Railway)
1. Deploy `apps/api` using `deployment/render.yaml` or `deployment/Dockerfile.api`.
2. Configure all secrets in Render/Railway environment variables (see `.env.example`):
   - `JWT_SECRET` (generate 48+ random hex bytes)
   - `COOKIE_SECURE=true`, `CORS_ORIGINS=https://<your-vercel-domain>`
   - `META_GRAPH_API_VERSION=v22.0`, `META_PHONE_NUMBER_ID`, `META_WABA_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`
   - `APPS_SCRIPT_FORWARD_SECRET` (shared secret for parallel migration)
   - `GOOGLE_SERVICE_ACCOUNT_JSON` (read-only Sheets access for historical imports)
   - Keep `WHATSAPP_TEST_MODE=true` + `TEST_RECIPIENT_ALLOWLIST=<your-test-number>` during initial staging tests; switch to `WHATSAPP_TEST_MODE=false` only after verification.

### Step C — Frontend (Vercel)
1. Connect repository to Vercel with Root Directory at repo root (using `deployment/vercel.json`) or `apps/web`.
2. Set `NEXT_PUBLIC_API_URL=https://<your-api-domain>`.
3. Open the deployed site to complete the one-time **Initial Administrator Setup** screen (no hardcoded credentials).

### Step D — Safe Parallel Migration & Cutover
1. Keep Meta Developer Console webhook pointed at your existing Apps Script URL (`.../exec`) initially.
2. Add `forwardPayloadToNewCrm()` from `docs/legacy-apps-script/Code.with-forwarder.gs` to your Apps Script and set `CRM_FORWARD_URL` & `CRM_FORWARD_SECRET` in Script Properties.
3. Verify incoming messages & status updates arrive in both Google Sheets and the new CRM without duplicates.
4. Run Historical Import in **Settings -> Historical Import** (Dry Run first, then commit `CustomerMaster`, `WHATSAPP_MESSAGES`, and `CustomerTimeline` supplemental incoming records).
5. Only after explicit approval and end-to-end verification, update Meta Developer Console Webhook Callback URL to `https://<your-api-domain>/api/webhooks/whatsapp` with your verify token.

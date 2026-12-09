# Phase 1 — Existing System Inspection & Safe Migration Report

**Project:** Chapter One Cafe — WhatsApp CRM & Messaging Desktop  
**Spreadsheet Inspected:** `Meta` (`1YsldIAFd4omHPY4PXyNN9JboQdzHMGW_ng4Rgbsx0as`)  
**Spreadsheet Locale / Time Zone:** `en_GB` / `Asia/Calcutta`  
**Apps Script Callback URL:** `https://script.google.com/macros/s/AKfycbzWWX1Ny43igx_Z1ml2nLE80W8ktKsuQIkiEO1EN1HHTgM74_mb6Ag25rxUwgEqiGF7/exec`

---

## 1. Existing Google Apps Script Architecture

The current Apps Script is deployed as a Google Apps Script Web App (`Execute as: Me`, `Access: Anyone`) bound to the `Meta` spreadsheet. It acts as a **passive webhook receiver and Google Sheets CRUD endpoint** rather than a message sender:

- **Webhook Verification Token:** `chapterone_crm_webhook_token` (hardcoded in `WEBHOOK_VERIFY_TOKEN`).
- **Outbound Sending:** The Apps Script contains **no** `UrlFetchApp.fetch` calls to Meta Graph API and **no** time-driven triggers. Outgoing invoice PDFs (`invoice_receipt`), review requests (`google_review_request`), coupon campaigns (`coupon_offer`), and retry-queued messages are sent by external POS / admin processes, which then log rows back into the Apps Script via `doPost`.
- **`doGet(e)` Endpoints:**
  - Meta verification (`hub.mode=subscribe`, `hub.verify_token`, returns `hub.challenge`).
  - `GET_PROFILES`: returns all rows from `CustomerMaster`.
  - `GET_TIMELINE`: returns `CustomerTimeline` rows (optional `phone` filter).
  - `GET_WHATSAPP_MESSAGES`: returns `WHATSAPP_MESSAGES` rows (optional `phone` filter).
- **`doPost(e)` Endpoints:**
  - Meta Webhook (`payload.object === "whatsapp_business_account" && payload.entry`):
    - Status updates (`val.statuses`): writes `webhook_status_<wamid>_<status>` to `CustomerTimeline` (`Invoice Sent`, `Invoice Delivered`, `Invoice Read`, `Invoice Failed`) and updates `deliveryStatus` / `failureReason` in `WHATSAPP_MESSAGES`.
    - Incoming messages (`val.messages`): parses `text`, `image`, `document` (other types fall back to `[Received <type> message]`), writes `incoming_<wamid>` to `CustomerTimeline`, resolves `customerName` from `CustomerMaster` or `val.contacts[0].profile.name`, appends/updates `WHATSAPP_MESSAGES`, and runs keyword opt-in/opt-out checks (`STOP`, `UNSUBSCRIBE`, `START`, `SUBSCRIBE`, `OPTIN`).
  - POS / Legacy Admin Actions: `UPSERT_CUSTOMER`, `ADD_TIMELINE_EVENT`, `ADD_WHATSAPP_MESSAGE`, `MARK_MESSAGES_AS_READ`, `DELETE_CONVERSATION`.

---

## 2. Inspected Google Sheets Structure & Data Findings

Six worksheets exist in the `Meta` workbook:

1. **`Sheet1`** — Empty (`0` data rows).
2. **`WHATSAPP_MESSAGES`** (`1,993` data rows, `2026-07-13T09:21:49.744Z` to `2026-11-24T11:31:16.000Z`):
   - **Columns (16):** `conversationId`, `customerId`, `customerName`, `phone`, `direction`, `messageType`, `templateName`, `messageText`, `mediaType`, `mediaUrl`, `billNumber`, `whatsappMessageId`, `deliveryStatus`, `timestamp`, `staffName`, `failureReason`.
   - **Both outgoing & incoming messages are recorded:** `1,904` outgoing (`1,852` template, `52` text) and `89` incoming (`42` text, `23` reaction, `17` unsupported, `4` image, `1` sticker, `1` audio, `1` location).
   - **Templates observed:** `google_review_request` (`858`), `invoice_receipt` (`847`), `coupon_offer` (`147`).
   - **Delivery statuses observed:** `read` (`1,035`), `failed` (`556`), `sent` (`248`), `delivered` (`141`), `scheduled` (`13`).
   - **Failure reasons populated (`89` rows):** e.g., `Message undeliverable` (`33`), `This message was not delivered to maintain healthy ecosystem engagement.` (`21`), `Business eligibility payment issue` (`19`), `Re-engagement message` (`10`), `Media upload error` (`2`), `Spam Rate limit hit` (`2`), `User's number is part of an experiment` (`2`).
   - **Media storage:** `mediaUrl` (`995` rows) stores **Meta Media IDs** rather than permanent HTTP URLs. Because Sheets stored some IDs numerically, `132` end with `.0` and at least one (`2.8968509119502e+16`) suffered floating-point scientific-notation truncation.
   - **Duplicates:** `4` `whatsappMessageId` values are duplicated across `9` rows (`5` duplicate rows).
3. **`CustomerMaster`** (`536` data rows -> `523` unique normalized phones):
   - **Columns (25):** `customerId`, `name`, `phone`, `created`, `lastVisit`, `visitCount`, `totalLifetimeSpend`, `averageBill`, `favouriteItems`, `favouriteCategory`, `recentOrders`, `orderFrequency`, `whatsappHistory`, `deliveryStatusHistory`, `readStatus`, `googleReviewStatus`, `loyaltyPoints`, `tags`, `customLabels`, `whatsappOptIn`, `preferredPayment`, `lastInvoice`, `vipTier`, `notes`, `birthday`.
   - **Populated fields:** `customerId`, `name`, `phone`, `created`, `lastVisit`, `visitCount`, `totalLifetimeSpend`, `averageBill` (`0`), `loyaltyPoints`, `whatsappOptIn` (all `True`), `preferredPayment`, `lastInvoice`.
   - **Unpopulated fields (`0` non-empty rows):** `favouriteItems`, `favouriteCategory`, `recentOrders`, `orderFrequency`, `whatsappHistory`, `deliveryStatusHistory`, `readStatus`, `googleReviewStatus`, `tags`, `customLabels`, `vipTier`, `notes`, `birthday`.
   - **Duplicate customer bug:** `crm_07302424886` (`Maliaka`, phone `7302424886`) appears **14 times** because `cleanPhoneNumber("07302424886")` retained the leading zero (`11` digits) while Sheets returned `7302424886` -> `917302424886`.
   - **Missing from `CustomerMaster`:** `10` normalized phones present in `WHATSAPP_MESSAGES` (mostly inbound-only numbers such as `18882081967`, `919966022284`, `919160001281`, etc.) do not have `CustomerMaster` rows.
4. **`CustomerTimeline`** (`36,473` data rows, `2017-09-08T20:36:28.000Z` to `2026-12-08T12:37:49.000Z`):
   - **Columns (5):** `id`, `phone`, `timestamp`, `eventType`, `description`.
   - **Heavy duplication:** `36,473` rows correspond to only `8,127` unique `id` values (some `incoming_<wamid>` rows appear up to `93` times due to Meta webhook retries).
   - **Gap vs `WHATSAPP_MESSAGES`:** `WHATSAPP_MESSAGES` stops at `2026-11-24`, whereas `CustomerTimeline` continues recording status events through `2026-12-07` and includes `21` incoming `wamid`s, `92` `wa_sent`/`wa_retry` outgoing `wamid`s, and `800` `webhook_status` `wamid`s not present in `WHATSAPP_MESSAGES`.
5. **`Customer_Monitor`** & **`Message Summary`**: Read-only `QUERY(...)` formula views over `CustomerMaster` and `WHATSAPP_MESSAGES`.

---

## 3. Defects & Migration Risks in the Legacy Apps Script

1. **No Webhook Signature Verification:** `doPost` does not verify `X-Hub-Signature-256` (and Google Apps Script `doPost(e)` does not expose HTTP request headers anyway).
2. **Webhook Retry Amplification & Partial Failure:** Apps Script lacks fast durable ACK and idempotency on `CustomerTimeline`. Repeated Meta retries caused 36k+ timeline rows; once sheet scans slowed down or errored, `WHATSAPP_MESSAGES` stopped updating after `2026-11-24`.
3. **Runtime Bug in `updateCustomerOptIn`:** `sheet.getCell(i + 1, optInColIdx + 1)` is invalid in Google Apps Script (`getRange` is required), meaning `STOP`/`UNSUBSCRIBE`/`START`/`OPTIN` messages throw a TypeError and prevent a clean `200` ACK.
4. **Column Name Mismatch in `upsertCustomer`:** Checks `header === "totalSpend"` instead of `"totalLifetimeSpend"`.
5. **Phone Normalization & Numeric Cell Corruption:** Leading zeroes (`07302424886`), 10-digit vs `91`-prefixed phones, and numeric storage of 16-digit Meta Media IDs (`e+16`, `.0`) cause duplicate records and truncated IDs.
6. **POS Coexistence Requirement:** Automated billing (`invoice_receipt`) and review/coupon workflows in the POS still call this Apps Script URL. Switching Meta's callback prematurely or modifying sheet schemas would break POS history sync.

---

## 4. Safe Migration Strategy

1. **Keep Existing Apps Script Active:** Do not change Meta's callback URL or Google Sheet structure during development and parallel verification.
2. **Fail-Safe Forwarding Patch (Optional Step Before Cutover):** Add a non-blocking `UrlFetchApp.fetch` forwarder in `handleWhatsAppWebhook` that sends incoming Meta webhook payloads to `POST /api/webhooks/whatsapp/forward` signed with a shared HMAC (`X-Forwarding-Signature`) inside a `try/catch` block so Google Sheets writes never fail even if the new backend is temporarily unreachable.
3. **Idempotent Deduplication Across Both Paths:** Deduplicate all incoming messages and status updates by Meta `whatsappMessageId` (`wamid`) + event type so historical imports, forwarded events, and direct Meta webhooks never create duplicate records.
4. **Historical Import Strategy:** Import `CustomerMaster`, `WHATSAPP_MESSAGES`, and optionally `CustomerTimeline` (supplemental messages/status events) with explicit dry-run validation, phone canonicalization, duplicate reporting, historical record tagging (`isHistorical = true`), and honest flagging of expired/precision-corrupted legacy Meta media IDs.
5. **Cutover Only After Approval:** Switch Meta Developer Console webhook URL to `https://<your-api-domain>/api/webhooks/whatsapp` only after testing direct webhooks, media download, outgoing sends, and forwarding parity, and receiving explicit user approval.

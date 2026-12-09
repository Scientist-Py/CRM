"use client";

import React, { useState } from "react";
import { RefreshCw, Send } from "lucide-react";
import type { CustomerDTO, WhatsAppTemplateDTO } from "@crm/shared";
import { apiFetch, formatPhoneClean } from "@/lib/api";

interface TemplatesViewProps {
  templates: WhatsAppTemplateDTO[];
  canSync: boolean;
  canSend: boolean;
  onSyncComplete: () => Promise<void>;
  onMessageSent: () => Promise<void>;
}

export function TemplatesView({
  templates,
  canSync,
  canSend,
  onSyncComplete,
  onMessageSent
}: TemplatesViewProps) {
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<WhatsAppTemplateDTO | null>(templates[0] ?? null);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [customerPhone, setCustomerPhone] = useState("");
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  async function handleSync() {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await apiFetch<{ synced: number }>("/templates/sync", { method: "POST" });
      setSyncNotice(`Synced ${res.synced} template(s) from Meta WhatsApp Business Account.`);
      await onSyncComplete();
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  async function loadCustomersOnce() {
    if (customers.length > 0) return;
    const res = await apiFetch<{ items: CustomerDTO[] }>("/customers?limit=200");
    setCustomers(res.items);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !customerPhone.trim()) return;
    setSending(true);
    setSyncNotice(null);
    try {
      await apiFetch("/messages/template", {
        method: "POST",
        body: JSON.stringify({
          phone: customerPhone,
          templateId: selected.id,
          variables
        })
      });
      setSyncNotice(`Template "${selected.name}" sent to ${customerPhone}.`);
      await onMessageSent();
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : "Failed to send template");
    } finally {
      setSending(false);
    }
  }

  const activeTpl = selected ?? templates[0] ?? null;
  const previewBody = activeTpl
    ? activeTpl.bodyText.replace(/\{\{([^}]+)\}\}/g, (_, k: string) => {
        const key = k.trim();
        return variables[key] ? variables[key] : `{{${key}}}`;
      })
    : "";

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white dark:bg-[#111b21]">
      <div className="flex h-[59px] shrink-0 items-center justify-between border-b border-[#e9edef] bg-[#f0f2f5] px-6 dark:border-[#222e35] dark:bg-[#202c33]">
        <div>
          <h2 className="text-base font-semibold">WhatsApp Templates ({templates.length})</h2>
          <p className="text-xs text-[#667781] dark:text-[#8696a0]">
            Synced directly from Meta WABA — only APPROVED templates can be dispatched
          </p>
        </div>
        {canSync && (
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            className="inline-flex items-center gap-1.5 rounded bg-[#008069] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#017561] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync from Meta"}
          </button>
        )}
      </div>

      {syncNotice && (
        <div className="border-b border-[#e9edef] bg-[#f8f9fa] px-6 py-2 text-xs text-[#111b21] dark:border-[#222e35] dark:bg-[#202c33] dark:text-[#e9edef]">
          {syncNotice}
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Left Template List */}
        <div className="w-[340px] shrink-0 overflow-y-auto border-r border-[#e9edef] dark:border-[#222e35]">
          {templates.length === 0 ? (
            <div className="p-6 text-xs text-[#667781]">
              No templates found. Configure `META_WABA_ID` &amp; `META_ACCESS_TOKEN` and click{" "}
              <strong>Sync from Meta</strong> to pull your existing approved templates (`invoice_receipt`,
              `google_review_request`, `coupon_offer`, etc.).
            </div>
          ) : (
            templates.map((t) => {
              const isSelected = activeTpl?.id === t.id;
              const approved = t.status.toUpperCase() === "APPROVED";
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelected(t);
                    setVariables({});
                  }}
                  className={`w-full border-b border-[#f0f2f5] px-4 py-3 text-left dark:border-[#202c33] ${
                    isSelected
                      ? "bg-[#f0f2f5] dark:bg-[#2a3942]"
                      : "hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold">{t.name}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        approved
                          ? "bg-[#e7fce3] text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#667781]">
                    {t.language} · {t.category}
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs text-[#54656f] dark:text-[#8696a0]">
                    {t.bodyText}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Template Details & Send Test/Customer */}
        <div className="flex-1 overflow-y-auto p-6">
          {!activeTpl ? (
            <div className="text-xs text-[#667781]">Select a template to inspect and preview.</div>
          ) : (
            <div className="max-w-xl space-y-5">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-mono text-lg font-semibold">{activeTpl.name}</h3>
                  <span className="rounded bg-[#f0f2f5] px-2 py-0.5 text-xs dark:bg-[#202c33]">
                    {activeTpl.language}
                  </span>
                  <span className="rounded bg-[#f0f2f5] px-2 py-0.5 text-xs dark:bg-[#202c33]">
                    {activeTpl.category}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#667781]">
                  Approval Status: <strong>{activeTpl.status}</strong>
                  {activeTpl.lastSyncedAt &&
                    ` · Last synced ${new Date(activeTpl.lastSyncedAt).toLocaleString()}`}
                </p>
              </div>

              <div className="rounded-lg border border-[#e9edef] bg-[#efeae2] p-4 dark:border-[#222e35] dark:bg-[#0b141a]">
                <div className="mb-2 text-[10px] font-semibold uppercase text-[#667781]">
                  WhatsApp Preview
                </div>
                <div className="max-w-md rounded-lg bg-[#d9fdd3] p-3 text-sm whitespace-pre-wrap text-[#111b21] shadow-xs dark:bg-[#005c4b] dark:text-[#e9edef]">
                  {activeTpl.headerText && (
                    <div className="mb-1.5 font-semibold">{activeTpl.headerText}</div>
                  )}
                  <div>{previewBody}</div>
                  {activeTpl.footerText && (
                    <div className="mt-2 text-xs opacity-75">{activeTpl.footerText}</div>
                  )}
                  {activeTpl.buttons.length > 0 && (
                    <div className="mt-2.5 space-y-1 border-t border-black/10 pt-2">
                      {activeTpl.buttons.map((b, i) => (
                        <div
                          key={i}
                          className="rounded bg-white/70 py-1 text-center text-xs font-medium text-[#008069] dark:bg-black/20 dark:text-[#00a884]"
                        >
                          {b.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {canSend && (
                <form
                  onSubmit={handleSend}
                  className="space-y-3 rounded-lg border border-[#e9edef] p-4 dark:border-[#222e35]"
                >
                  <div className="text-sm font-medium">Send Template to Customer</div>
                  <div>
                    <label className="mb-1 block text-xs text-[#667781]">
                      Customer Phone Number (or select existing)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={customerPhone}
                        onFocus={() => void loadCustomersOnce()}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="919876543210"
                        className="flex-1 rounded border border-[#d1d7db] px-3 py-1.5 text-sm dark:border-[#2a3942] dark:bg-[#202c33]"
                      />
                      <select
                        value=""
                        onFocus={() => void loadCustomersOnce()}
                        onChange={(e) => {
                          if (e.target.value) setCustomerPhone(e.target.value);
                        }}
                        className="w-48 rounded border border-[#d1d7db] bg-white px-2 py-1.5 text-xs dark:border-[#2a3942] dark:bg-[#202c33]"
                      >
                        <option value="">Pick customer...</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.phone}>
                            {c.name} ({formatPhoneClean(c.phone)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {activeTpl.variables.map((v) => (
                    <div key={v} className="flex items-center gap-2">
                      <span className="w-20 font-mono text-xs text-[#667781]">{`{{${v}}}`}</span>
                      <input
                        type="text"
                        required
                        value={variables[v] ?? ""}
                        onChange={(e) =>
                          setVariables((prev) => ({ ...prev, [v]: e.target.value }))
                        }
                        placeholder={`Variable {{${v}}}`}
                        className="flex-1 rounded border border-[#d1d7db] px-2.5 py-1.5 text-sm dark:border-[#2a3942] dark:bg-[#202c33]"
                      />
                    </div>
                  ))}

                  <button
                    type="submit"
                    disabled={sending || activeTpl.status.toUpperCase() !== "APPROVED"}
                    className="inline-flex items-center gap-1.5 rounded bg-[#008069] px-4 py-2 text-xs font-medium text-white hover:bg-[#017561] disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {activeTpl.status.toUpperCase() !== "APPROVED"
                      ? `Blocked (${activeTpl.status})`
                      : sending
                        ? "Sending..."
                        : "Send Template"}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

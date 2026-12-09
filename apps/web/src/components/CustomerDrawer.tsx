"use client";

import React, { useEffect, useState } from "react";
import { Archive, Check, Plus, Star, Tag, X } from "lucide-react";
import type { CustomerCategory, CustomerDTO, CustomerNoteDTO, LabelDTO } from "@crm/shared";
import { apiFetch, formatPhoneClean, getInitials } from "@/lib/api";

interface CustomerDrawerProps {
  customerId: string | null;
  allLabels: LabelDTO[];
  canWrite: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

export function CustomerDrawer({
  customerId,
  allLabels,
  canWrite,
  onClose,
  onUpdated
}: CustomerDrawerProps) {
  const [customer, setCustomer] = useState<CustomerDTO | null>(null);
  const [notes, setNotes] = useState<CustomerNoteDTO[]>([]);
  const [loading, setLoading] = useState(false);

  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [customLabelName, setCustomLabelName] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadDetails(id: string) {
    setLoading(true);
    try {
      const res = await apiFetch<{ customer: CustomerDTO; notes: CustomerNoteDTO[] }>(
        `/customers/${id}`
      );
      setCustomer(res.customer);
      setNameInput(res.customer.name);
      setNotes(res.notes);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (customerId) {
      void loadDetails(customerId);
    }
  }, [customerId]);

  if (!customerId) return null;

  async function patchCustomer(patch: Record<string, unknown>) {
    if (!customer) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ customer: CustomerDTO; notes: CustomerNoteDTO[] }>(
        `/customers/${customer.id}`,
        {
          method: "PATCH",
          body: JSON.stringify(patch)
        }
      );
      setCustomer(res.customer);
      setNotes(res.notes);
      await onUpdated();
    } finally {
      setSaving(false);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!customer || !noteInput.trim()) return;
    await apiFetch(`/customers/${customer.id}/notes`, {
      method: "POST",
      body: JSON.stringify({ content: noteInput.trim() })
    });
    setNoteInput("");
    await loadDetails(customer.id);
  }

  async function handleAssignLabel(payload: { labelId?: string; name?: string }) {
    if (!customer) return;
    await apiFetch(`/customers/${customer.id}/labels`, {
      method: "POST",
      body: JSON.stringify(payload)
    });
    setCustomLabelName("");
    await loadDetails(customer.id);
    await onUpdated();
  }

  async function handleRemoveLabel(labelId: string) {
    if (!customer) return;
    await apiFetch(`/customers/${customer.id}/labels/${labelId}`, {
      method: "DELETE"
    });
    await loadDetails(customer.id);
    await onUpdated();
  }

  const assignedIds = new Set(customer?.labels.map((l) => l.id) ?? []);
  const legacyMeta = customer?.metadata ?? {};

  return (
    <aside className="flex h-full w-[320px] shrink-0 flex-col border-l border-[#e9edef] bg-white dark:border-[#222e35] dark:bg-[#111b21]">
      <div className="flex h-[59px] shrink-0 items-center justify-between border-b border-[#e9edef] bg-[#f0f2f5] px-4 dark:border-[#222e35] dark:bg-[#202c33]">
        <h3 className="text-sm font-semibold text-[#111b21] dark:text-[#e9edef]">
          Customer Profile
        </h3>
        <button type="button" onClick={onClose} className="text-[#667781] hover:text-[#111b21]">
          <X className="h-4 w-4" />
        </button>
      </div>

      {loading || !customer ? (
        <div className="p-6 text-xs text-[#667781]">Loading customer profile...</div>
      ) : (
        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-sm">
          {/* Header Identity */}
          <div className="flex flex-col items-center border-b border-[#e9edef] pb-4 text-center dark:border-[#222e35]">
            <div className="mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-[#dfe5e7] text-lg font-semibold text-[#54656f] dark:bg-[#2a3942] dark:text-[#e9edef]">
              {getInitials(customer.name)}
            </div>

            {editingName && canWrite ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="rounded border border-[#008069] px-2 py-1 text-sm outline-none dark:bg-[#202c33]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await patchCustomer({ name: nameInput });
                    setEditingName(false);
                  }}
                  className="rounded bg-[#008069] p-1 text-white"
                >
                  <Check className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="text-base font-semibold">{customer.name}</span>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => setEditingName(true)}
                    className="text-xs text-[#008069] hover:underline"
                  >
                    Edit
                  </button>
                )}
              </div>
            )}

            <div className="text-xs text-[#667781] dark:text-[#8696a0]">
              {formatPhoneClean(customer.phone)}
            </div>

            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={!canWrite || saving}
                onClick={() => void patchCustomer({ isImportant: !customer.isImportant })}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${
                  customer.isImportant
                    ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                    : "border-[#d1d7db] text-[#667781] dark:border-[#2a3942]"
                }`}
              >
                <Star className="h-3 w-3" />
                {customer.isImportant ? "Important" : "Mark Important"}
              </button>

              <button
                type="button"
                disabled={!canWrite || saving}
                onClick={() => void patchCustomer({ isArchived: !customer.isArchived })}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${
                  customer.isArchived
                    ? "border-slate-500 bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                    : "border-[#d1d7db] text-[#667781] dark:border-[#2a3942]"
                }`}
              >
                <Archive className="h-3 w-3" />
                {customer.isArchived ? "Archived" : "Archive"}
              </button>
            </div>
          </div>

          {/* Category & Opt-in */}
          <div className="space-y-3 border-b border-[#e9edef] pb-4 text-xs dark:border-[#222e35]">
            <div>
              <label className="mb-1 block font-medium text-[#667781]">Customer Category</label>
              <select
                value={customer.category}
                disabled={!canWrite || saving}
                onChange={(e) =>
                  void patchCustomer({ category: e.target.value as CustomerCategory })
                }
                className="w-full rounded border border-[#d1d7db] bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3942] dark:bg-[#202c33]"
              >
                <option value="personal">Personal</option>
                <option value="business_inquiry">Business Inquiry</option>
                <option value="orders">Orders</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium">Promotional Opt-In</div>
                <div className="text-[11px] text-[#667781]">
                  {customer.whatsappOptIn
                    ? "Eligible for approved campaigns"
                    : `Suppressed (${customer.optOutReason ?? "opted out"})`}
                </div>
              </div>
              <button
                type="button"
                disabled={!canWrite || saving}
                onClick={() => void patchCustomer({ whatsappOptIn: !customer.whatsappOptIn })}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                  customer.whatsappOptIn
                    ? "bg-[#e7fce3] text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]"
                    : "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                }`}
              >
                {customer.whatsappOptIn ? "Opted In" : "Opted Out"}
              </button>
            </div>
          </div>

          {/* Conversation Stats */}
          <div className="grid grid-cols-3 gap-2 border-b border-[#e9edef] pb-4 text-center text-xs dark:border-[#222e35]">
            <div className="rounded bg-[#f0f2f5] p-2 dark:bg-[#202c33]">
              <div className="text-base font-semibold">{customer.totalMessages}</div>
              <div className="text-[10px] text-[#667781]">Total</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2 dark:bg-[#202c33]">
              <div className="text-base font-semibold">{customer.totalIncomingMessages}</div>
              <div className="text-[10px] text-[#667781]">Incoming</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2 dark:bg-[#202c33]">
              <div className="text-base font-semibold">{customer.totalOutgoingMessages}</div>
              <div className="text-[10px] text-[#667781]">Outgoing</div>
            </div>
            <div className="col-span-3 flex justify-between pt-1 text-[11px] text-[#667781]">
              <span>
                First:{" "}
                {customer.firstConversationAt
                  ? new Date(customer.firstConversationAt).toLocaleDateString()
                  : "—"}
              </span>
              <span>
                Last:{" "}
                {customer.lastConversationAt
                  ? new Date(customer.lastConversationAt).toLocaleDateString()
                  : "—"}
              </span>
            </div>
          </div>

          {/* Imported CustomerMaster Read-Only Context (if present) */}
          {Object.keys(legacyMeta).length > 0 && (
            <div className="space-y-1 border-b border-[#e9edef] pb-4 text-xs dark:border-[#222e35]">
              <div className="font-medium text-[#667781]">Imported Profile History</div>
              <div className="grid grid-cols-2 gap-1.5 rounded bg-[#f8f9fa] p-2.5 text-[11px] dark:bg-[#202c33]">
                {legacyMeta.visitCount !== undefined && (
                  <div>Visits: {String(legacyMeta.visitCount)}</div>
                )}
                {legacyMeta.totalLifetimeSpend !== undefined && (
                  <div>Spend: ₹{String(legacyMeta.totalLifetimeSpend)}</div>
                )}
                {legacyMeta.loyaltyPoints !== undefined && (
                  <div>Loyalty Pts: {String(legacyMeta.loyaltyPoints)}</div>
                )}
                {legacyMeta.lastInvoice !== undefined && (
                  <div>Last Invoice: {String(legacyMeta.lastInvoice)}</div>
                )}
              </div>
            </div>
          )}

          {/* Labels */}
          <div className="space-y-2 border-b border-[#e9edef] pb-4 text-xs dark:border-[#222e35]">
            <div className="flex items-center gap-1.5 font-medium text-[#667781]">
              <Tag className="h-3.5 w-3.5" /> Labels
            </div>

            <div className="flex flex-wrap gap-1.5">
              {customer.labels.map((lbl) => (
                <span
                  key={lbl.id}
                  style={{ borderColor: lbl.color, color: lbl.color }}
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                >
                  {lbl.name}
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveLabel(lbl.id)}
                      className="hover:opacity-70"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>

            {canWrite && (
              <div className="space-y-2 pt-1">
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) void handleAssignLabel({ labelId: e.target.value });
                  }}
                  className="w-full rounded border border-[#d1d7db] bg-white px-2 py-1 text-xs dark:border-[#2a3942] dark:bg-[#202c33]"
                >
                  <option value="">+ Add label...</option>
                  {allLabels
                    .filter((l) => !assignedIds.has(l.id))
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={customLabelName}
                    onChange={(e) => setCustomLabelName(e.target.value)}
                    placeholder="Or create custom label"
                    className="flex-1 rounded border border-[#d1d7db] px-2 py-1 text-xs outline-none dark:border-[#2a3942] dark:bg-[#202c33]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customLabelName.trim()) {
                        void handleAssignLabel({ name: customLabelName.trim() });
                      }
                    }}
                    className="rounded bg-[#008069] px-2 py-1 text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Notes */}
          <div className="space-y-2 text-xs">
            <div className="font-medium text-[#667781]">Customer Notes</div>
            {canWrite && (
              <form onSubmit={handleAddNote} className="space-y-1.5">
                <textarea
                  rows={2}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Add note about preferences, order issues, VIP requests..."
                  className="w-full rounded border border-[#d1d7db] bg-white p-2 text-xs outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#202c33]"
                />
                <button
                  type="submit"
                  className="rounded bg-[#008069] px-3 py-1 text-xs font-medium text-white hover:bg-[#017561]"
                >
                  Save Note
                </button>
              </form>
            )}
            <div className="space-y-2 pt-1">
              {notes.length === 0 ? (
                <div className="text-[11px] text-[#667781]">No notes yet.</div>
              ) : (
                notes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded border border-[#e9edef] bg-[#f8f9fa] p-2.5 dark:border-[#222e35] dark:bg-[#202c33]"
                  >
                    <div className="whitespace-pre-wrap">{n.content}</div>
                    <div className="mt-1 text-[10px] text-[#667781]">
                      {n.authorName ?? "Staff"} · {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

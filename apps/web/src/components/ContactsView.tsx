"use client";

import React, { useEffect, useState } from "react";
import { Download, MessageSquare, Plus, Search, Star, X } from "lucide-react";
import type { CustomerDTO, LabelDTO } from "@crm/shared";
import { API_BASE, apiFetch, formatPhoneClean, getInitials } from "@/lib/api";

interface ContactsViewProps {
  labels: LabelDTO[];
  canWrite: boolean;
  canExport: boolean;
  onOpenChatByPhone: (phone: string, name?: string) => Promise<void>;
}

export function ContactsView({
  labels,
  canWrite,
  canExport,
  onOpenChatByPhone
}: ContactsViewProps) {
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [labelId, setLabelId] = useState("");
  const [loading, setLoading] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");

  async function loadCustomers() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (labelId) qs.set("labelId", labelId);
      const res = await apiFetch<{ items: CustomerDTO[]; total: number }>(
        `/customers?${qs.toString()}`
      );
      setCustomers(res.items);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCustomers();
  }, [search, labelId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/customers", {
      method: "POST",
      body: JSON.stringify({ phone, name: name || undefined })
    });
    setPhone("");
    setName("");
    setShowAdd(false);
    await loadCustomers();
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white dark:bg-[#111b21]">
      <div className="flex h-[59px] shrink-0 items-center justify-between border-b border-[#e9edef] bg-[#f0f2f5] px-6 dark:border-[#222e35] dark:bg-[#202c33]">
        <div>
          <h2 className="text-base font-semibold">Contacts ({total})</h2>
          <p className="text-xs text-[#667781] dark:text-[#8696a0]">
            Customer profiles, labels, opt-in status &amp; conversation history
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canExport && (
            <a
              href={`${API_BASE}/api/customers/export/csv`}
              className="inline-flex items-center gap-1.5 rounded border border-[#d1d7db] bg-white px-3 py-1.5 text-xs font-medium text-[#111b21] hover:bg-[#f5f6f6] dark:border-[#2a3942] dark:bg-[#111b21] dark:text-[#e9edef]"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
          )}
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1.5 rounded bg-[#008069] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#017561]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Contact
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3 border-b border-[#e9edef] px-6 py-3 dark:border-[#222e35]">
        <div className="flex flex-1 items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 py-1.5 dark:bg-[#202c33]">
          <Search className="h-4 w-4 text-[#667781]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customers by name or phone..."
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>
        <select
          value={labelId}
          onChange={(e) => setLabelId(e.target.value)}
          className="rounded border border-[#d1d7db] bg-white px-3 py-1.5 text-xs dark:border-[#2a3942] dark:bg-[#202c33]"
        >
          <option value="">All Labels</option>
          {labels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 border-b border-[#e9edef] bg-[#f8f9fa] text-xs text-[#667781] dark:border-[#222e35] dark:bg-[#202c33]">
            <tr>
              <th className="px-6 py-2.5 font-medium">Customer</th>
              <th className="px-4 py-2.5 font-medium">Phone</th>
              <th className="px-4 py-2.5 font-medium">Messages</th>
              <th className="px-4 py-2.5 font-medium">Opt-In</th>
              <th className="px-4 py-2.5 font-medium">Labels</th>
              <th className="px-6 py-2.5 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-6 py-8 text-center text-xs text-[#667781]">
                  Loading contacts...
                </td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-8 text-center text-xs text-[#667781]">
                  No contacts found.
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr
                  key={c.id}
                  className="border-b border-[#f0f2f5] hover:bg-[#f5f6f6] dark:border-[#202c33] dark:hover:bg-[#202c33]"
                >
                  <td className="px-6 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#dfe5e7] text-xs font-semibold text-[#54656f] dark:bg-[#2a3942] dark:text-[#e9edef]">
                        {getInitials(c.name)}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 font-medium">
                          {c.name}
                          {c.isImportant && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                        </div>
                        <div className="text-[11px] capitalize text-[#667781]">
                          {c.category.replace("_", " ")}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono">
                    {formatPhoneClean(c.phone)}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#667781]">
                    {c.totalMessages} ({c.totalIncomingMessages} in / {c.totalOutgoingMessages} out)
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        c.whatsappOptIn
                          ? "bg-[#e7fce3] text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]"
                          : "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                      }`}
                    >
                      {c.whatsappOptIn ? "Opted In" : "Opted Out"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.labels.map((l) => (
                        <span
                          key={l.id}
                          style={{ borderColor: l.color, color: l.color }}
                          className="rounded border px-1.5 py-0.5 text-[10px]"
                        >
                          {l.name}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-6 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void onOpenChatByPhone(c.phone, c.name)}
                      className="inline-flex items-center gap-1 rounded bg-[#008069] px-3 py-1 text-xs font-medium text-white hover:bg-[#017561]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Open Chat
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-lg dark:bg-[#202c33]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold">Add Customer</h3>
              <button type="button" onClick={() => setShowAdd(false)}>
                <X className="h-4 w-4 text-[#667781]" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="WhatsApp number (e.g. 919876543210)"
                className="w-full rounded border border-[#d1d7db] px-3 py-2 text-sm dark:border-[#2a3942] dark:bg-[#111b21]"
              />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Customer Name"
                className="w-full rounded border border-[#d1d7db] px-3 py-2 text-sm dark:border-[#2a3942] dark:bg-[#111b21]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="rounded px-3 py-1.5 text-xs text-[#667781]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded bg-[#008069] px-4 py-1.5 text-xs font-medium text-white"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

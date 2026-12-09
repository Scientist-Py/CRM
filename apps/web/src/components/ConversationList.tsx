"use client";

import React, { useState } from "react";
import {
  BellOff,
  Check,
  CheckCheck,
  Clock,
  Filter,
  MessageSquarePlus,
  Pin,
  Search,
  Star,
  X,
  AlertCircle
} from "lucide-react";
import type { ConversationSummaryDTO, LabelDTO } from "@crm/shared";
import { formatPhoneClean, formatTimeShort, getInitials } from "@/lib/api";
import type { ChatFilter } from "@/lib/types";
import { CafeBrandMark } from "./CafeBrandMark";

interface ConversationListProps {
  conversations: ConversationSummaryDTO[];
  selectedId: string | null;
  onSelect: (conv: ConversationSummaryDTO) => void;
  filter: ChatFilter;
  onFilterChange: (filter: ChatFilter) => void;
  search: string;
  onSearchChange: (q: string) => void;
  labels: LabelDTO[];
  selectedLabelId: string;
  onLabelFilterChange: (id: string) => void;
  messageTypeFilter: string;
  onMessageTypeFilterChange: (type: string) => void;
  dateFrom: string;
  onDateFromChange: (d: string) => void;
  dateTo: string;
  onDateToChange: (d: string) => void;
  onStartNewConversation: (phone: string, name?: string) => Promise<void>;
  timezone: string;
  testMode: boolean;
}

const FILTER_OPTIONS: Array<{ id: ChatFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "personal", label: "Personal" },
  { id: "business_inquiry", label: "Business" },
  { id: "orders", label: "Orders" },
  { id: "archived", label: "Archived" },
  { id: "starred", label: "Starred" }
];

function StatusTick({ status }: { status: string | null }) {
  if (!status) return null;
  if (status === "read") {
    return <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#53bdeb]" />;
  }
  if (status === "delivered") {
    return <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#667781] dark:text-[#8696a0]" />;
  }
  if (status === "sent") {
    return <Check className="h-3.5 w-3.5 shrink-0 text-[#667781] dark:text-[#8696a0]" />;
  }
  if (status === "failed") {
    return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />;
  }
  return <Clock className="h-3.5 w-3.5 shrink-0 text-[#667781]" />;
}

export function ConversationList({
  conversations,
  selectedId,
  onSelect,
  filter,
  onFilterChange,
  search,
  onSearchChange,
  labels,
  selectedLabelId,
  onLabelFilterChange,
  messageTypeFilter,
  onMessageTypeFilterChange,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  onStartNewConversation,
  timezone,
  testMode
}: ConversationListProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showNewChat, setShowNewChat] = useState(false);
  const [newPhone, setNewPhone] = useState("");
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  async function handleNewChatSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCreateErr(null);
    setCreating(true);
    try {
      await onStartNewConversation(newPhone, newName || undefined);
      setNewPhone("");
      setNewName("");
      setShowNewChat(false);
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : "Could not start chat");
    } finally {
      setCreating(false);
    }
  }

  return (
    <section
      aria-label="Conversations"
      className="flex h-full w-[340px] shrink-0 flex-col border-r border-[#e9edef] bg-white lg:w-[370px] dark:border-[#222e35] dark:bg-[#111b21]"
    >
      {/* Top Header: Cafe Identity & New Conversation */}
      <div className="flex h-[59px] items-center justify-between border-b border-[#e9edef] bg-[#f0f2f5] px-4 dark:border-[#222e35] dark:bg-[#202c33]">
        <div className="flex items-center gap-2.5">
          <CafeBrandMark size={30} />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold text-[#111b21] dark:text-[#e9edef]">
                Chapter One Cafe
              </span>
              {testMode && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  TEST MODE
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#667781] dark:text-[#8696a0]">
              {conversations.length} conversations
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Advanced search filters"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              showAdvanced || selectedLabelId || messageTypeFilter || dateFrom || dateTo
                ? "bg-[#d9fdd3] text-[#008069] dark:bg-[#005c4b] dark:text-[#e9edef]"
                : "text-[#54656f] hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
            }`}
          >
            <Filter className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="New conversation"
            onClick={() => setShowNewChat(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] transition-colors hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <MessageSquarePlus className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="border-b border-[#e9edef] px-3 py-2 dark:border-[#222e35]">
        <div className="flex items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 py-1.5 dark:bg-[#202c33]">
          <Search className="h-4 w-4 shrink-0 text-[#54656f] dark:text-[#aebac1]" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search name, phone, or message..."
            className="w-full bg-transparent text-sm text-[#111b21] outline-none placeholder:text-[#667781] dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="text-[#667781] hover:text-[#111b21] dark:text-[#8696a0]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Filter Chips */}
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onFilterChange(opt.id)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#e7fce3] text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]"
                    : "bg-[#f0f2f5] text-[#54656f] hover:bg-[#e4e6e9] dark:bg-[#202c33] dark:text-[#8696a0] dark:hover:bg-[#2a3942]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Advanced Global Search Filters */}
        {showAdvanced && (
          <div className="mt-2 space-y-2 rounded-md border border-[#e9edef] bg-[#f8f9fa] p-2.5 text-xs dark:border-[#222e35] dark:bg-[#202c33]">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={selectedLabelId}
                onChange={(e) => onLabelFilterChange(e.target.value)}
                className="rounded border border-[#d1d7db] bg-white px-2 py-1 text-xs dark:border-[#2a3942] dark:bg-[#111b21]"
              >
                <option value="">All Labels</option>
                {labels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <select
                value={messageTypeFilter}
                onChange={(e) => onMessageTypeFilterChange(e.target.value)}
                className="rounded border border-[#d1d7db] bg-white px-2 py-1 text-xs dark:border-[#2a3942] dark:bg-[#111b21]"
              >
                <option value="">All Message Types</option>
                <option value="text">Text</option>
                <option value="template">Template</option>
                <option value="image">Image</option>
                <option value="video">Video</option>
                <option value="document">Document</option>
                <option value="audio">Audio</option>
                <option value="voice">Voice Note</option>
                <option value="sticker">Sticker</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => onDateFromChange(e.target.value)}
                aria-label="From date"
                className="rounded border border-[#d1d7db] bg-white px-2 py-1 text-xs dark:border-[#2a3942] dark:bg-[#111b21]"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => onDateToChange(e.target.value)}
                aria-label="To date"
                className="rounded border border-[#d1d7db] bg-white px-2 py-1 text-xs dark:border-[#2a3942] dark:bg-[#111b21]"
              />
            </div>
            {(selectedLabelId || messageTypeFilter || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  onLabelFilterChange("");
                  onMessageTypeFilterChange("");
                  onDateFromChange("");
                  onDateToChange("");
                }}
                className="text-[11px] font-medium text-[#008069] hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Conversation List Items */}
      <div className="flex-1 overflow-y-auto">
        {conversations.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center px-6 text-center text-xs text-[#667781] dark:text-[#8696a0]">
            <p className="font-medium">No conversations found</p>
            <p className="mt-1">
              Import historical Google Sheets data in Settings or start a new WhatsApp chat.
            </p>
          </div>
        ) : (
          conversations.map((c) => {
            const isSelected = c.id === selectedId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelect(c)}
                className={`flex w-full items-start gap-3 border-b border-[#f0f2f5] px-3 py-3 text-left transition-colors dark:border-[#202c33] ${
                  isSelected
                    ? "bg-[#f0f2f5] dark:bg-[#2a3942]"
                    : "hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
                }`}
              >
                {/* Avatar */}
                <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#dfe5e7] text-sm font-semibold text-[#54656f] dark:bg-[#2a3942] dark:text-[#e9edef]">
                  {c.profileImageUrl ? (
                    <img
                      src={c.profileImageUrl}
                      alt={c.customerName}
                      className="h-12 w-12 rounded-full object-cover"
                    />
                  ) : (
                    getInitials(c.customerName)
                  )}
                </div>

                {/* Main Row Info */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[15px] font-medium text-[#111b21] dark:text-[#e9edef]">
                      {c.customerName}
                    </span>
                    <span
                      className={`shrink-0 text-[11px] ${
                        c.unreadCount > 0
                          ? "font-semibold text-[#00a884]"
                          : "text-[#667781] dark:text-[#8696a0]"
                      }`}
                    >
                      {formatTimeShort(c.lastMessageAt, timezone)}
                    </span>
                  </div>

                  <div className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                    {formatPhoneClean(c.customerPhone)}
                  </div>

                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1 text-[13px] text-[#667781] dark:text-[#8696a0]">
                      {c.lastMessageDirection === "outgoing" && (
                        <StatusTick status={c.lastMessageStatus} />
                      )}
                      <span className="truncate">
                        {c.lastMessagePreview || "No messages yet"}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {c.isStarred && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                      {c.isMuted && <BellOff className="h-3.5 w-3.5 text-[#8696a0]" />}
                      {c.isPinned && <Pin className="h-3.5 w-3.5 text-[#8696a0]" />}
                      {c.unreadCount > 0 && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#00a884] px-1.5 text-[11px] font-semibold text-white">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>

                  {c.labels.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {c.labels.slice(0, 3).map((lbl) => (
                        <span
                          key={lbl.id}
                          style={{ borderColor: lbl.color, color: lbl.color }}
                          className="rounded border px-1.5 py-0.2 text-[10px] font-medium"
                        >
                          {lbl.name}
                        </span>
                      ))}
                      {c.labels.length > 3 && (
                        <span className="text-[10px] text-[#667781]">
                          +{c.labels.length - 3}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* New Conversation Modal */}
      {showNewChat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-lg dark:bg-[#202c33]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
                New Conversation
              </h3>
              <button
                type="button"
                onClick={() => setShowNewChat(false)}
                className="text-[#667781] hover:text-[#111b21]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {createErr && (
              <div className="mb-3 rounded bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {createErr}
              </div>
            )}
            <form onSubmit={handleNewChatSubmit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#667781]">
                  WhatsApp Phone Number
                </label>
                <input
                  type="text"
                  required
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="e.g., 919876543210 or 9876543210"
                  className="w-full rounded border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#111b21]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#667781]">
                  Customer Name (optional)
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Aarav Sharma"
                  className="w-full rounded border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#111b21]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewChat(false)}
                  className="rounded px-3 py-1.5 text-xs font-medium text-[#667781] hover:bg-[#f0f2f5]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded bg-[#008069] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#017561]"
                >
                  {creating ? "Opening..." : "Open Chat"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

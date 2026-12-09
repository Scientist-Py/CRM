"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AuthUser,
  ConversationSummaryDTO,
  LabelDTO,
  MessageDTO,
  WhatsAppTemplateDTO
} from "@crm/shared";
import { getApiBase, apiFetch } from "@/lib/api";
import { playNotificationChime, showBrowserNotification } from "@/lib/sound";
import type { AppSettingsDTO, ChatFilter, NavSection } from "@/lib/types";
import { AuthScreen } from "@/components/AuthScreen";
import { CampaignsView } from "@/components/CampaignsView";
import { ChatWindow } from "@/components/ChatWindow";
import { ContactsView } from "@/components/ContactsView";
import { ConversationList } from "@/components/ConversationList";
import { CustomerDrawer } from "@/components/CustomerDrawer";
import { LeftSidebar } from "@/components/LeftSidebar";
import { SettingsView } from "@/components/SettingsView";
import { TemplatesView } from "@/components/TemplatesView";

const DEFAULT_SETTINGS: AppSettingsDTO = {
  id: "default",
  businessName: "Chapter One Cafe",
  businessProfile: "",
  timezone: "Asia/Kolkata",
  language: "en",
  themeMode: "light",
  soundNotifications: true,
  desktopNotifications: true
};

export default function HomePage() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [testMode, setTestMode] = useState(true);

  const [section, setSection] = useState<NavSection>("chats");
  const [filter, setFilter] = useState<ChatFilter>("all");
  const [search, setSearch] = useState("");
  const [labelFilter, setLabelFilter] = useState("");
  const [messageTypeFilter, setMessageTypeFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [conversations, setConversations] = useState<ConversationSummaryDTO[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [initialUnreadCount, setInitialUnreadCount] = useState(0);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);

  const [labels, setLabels] = useState<LabelDTO[]>([]);
  const [templates, setTemplates] = useState<WhatsAppTemplateDTO[]>([]);
  const [settings, setSettings] = useState<AppSettingsDTO>(DEFAULT_SETTINGS);
  const [toast, setToast] = useState<{ title: string; body: string } | null>(null);

  const selectedConvRef = useRef<string | null>(null);
  selectedConvRef.current = selectedConvId;

  const settingsRef = useRef<AppSettingsDTO>(settings);
  settingsRef.current = settings;

  // Bootstrap auth check with automatic retry while API server initializes
  const runBootstrap = useCallback(async () => {
    setBooting(true);
    setBootError(null);
    let lastErr: unknown = null;

    for (let attempt = 0; attempt < 12; attempt++) {
      try {
        const [statusRes, healthRes] = await Promise.all([
          apiFetch<{ setupRequired: boolean }>("/auth/status"),
          apiFetch<{ testMode: boolean }>("/health")
        ]);
        setSetupRequired(statusRes.setupRequired);
        setTestMode(healthRes.testMode);
        if (!statusRes.setupRequired) {
          try {
            const me = await apiFetch<{ user: AuthUser }>("/auth/me");
            setUser(me.user);
          } catch {
            setUser(null);
          }
        }
        setBooting(false);
        return;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 600));
      }
    }

    setBootError(
      lastErr instanceof Error
        ? `Cannot reach CRM backend API at ${getApiBase()}: ${lastErr.message}`
        : `Cannot reach CRM backend API at ${getApiBase()}`
    );
    setBooting(false);
  }, []);

  useEffect(() => {
    void runBootstrap();
  }, [runBootstrap]);

  // Theme dark class sync
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("dark", settings.themeMode === "dark");
  }, [settings.themeMode]);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    const effectiveFilter: ChatFilter =
      section === "archived" ? "archived" : section === "starred" ? "starred" : filter;

    const qs = new URLSearchParams({ filter: effectiveFilter });
    if (search.trim()) qs.set("search", search.trim());
    if (labelFilter) qs.set("labelId", labelFilter);
    if (messageTypeFilter) qs.set("messageType", messageTypeFilter);
    if (dateFrom) qs.set("dateFrom", dateFrom);
    if (dateTo) qs.set("dateTo", dateTo);

    const res = await apiFetch<{ conversations: ConversationSummaryDTO[] }>(
      `/conversations?${qs.toString()}`
    );
    setConversations(res.conversations);
  }, [user, section, filter, search, labelFilter, messageTypeFilter, dateFrom, dateTo]);

  const loadSelectedMessages = useCallback(async (convId: string | null) => {
    if (!convId || !user) {
      setMessages([]);
      return;
    }
    const res = await apiFetch<{ messages: MessageDTO[] }>(`/conversations/${convId}/messages`);
    setMessages(res.messages);
  }, [user]);

  const loadReferenceData = useCallback(async () => {
    if (!user) return;
    const [lblRes, tplRes, setRes] = await Promise.all([
      apiFetch<{ labels: LabelDTO[] }>("/labels"),
      apiFetch<{ templates: WhatsAppTemplateDTO[] }>("/templates"),
      apiFetch<{ settings: AppSettingsDTO }>("/settings")
    ]);
    setLabels(lblRes.labels);
    setTemplates(tplRes.templates);
    if (setRes.settings) setSettings(setRes.settings);
  }, [user]);

  useEffect(() => {
    if (user) {
      void loadReferenceData();
    }
  }, [user, loadReferenceData]);

  useEffect(() => {
    if (user) {
      void loadConversations();
    }
  }, [user, loadConversations]);

  useEffect(() => {
    if (user && selectedConvId) {
      void loadSelectedMessages(selectedConvId);
    }
  }, [user, selectedConvId, loadSelectedMessages]);

  // Real-time Server-Sent Events subscription
  useEffect(() => {
    if (!user) return;
    const es = new EventSource(`${getApiBase()}/api/events/stream`, { withCredentials: true });

    const refreshActive = (payloadStr: string) => {
      void loadConversations();
      try {
        const parsed = JSON.parse(payloadStr) as { payload?: { conversationId?: string } };
        if (
          parsed.payload?.conversationId &&
          parsed.payload.conversationId === selectedConvRef.current
        ) {
          void loadSelectedMessages(selectedConvRef.current);
        }
      } catch {
        // ignore parse errors
      }
    };

    es.addEventListener("message.created", (e) => refreshActive((e as MessageEvent).data));
    es.addEventListener("message.updated", (e) => refreshActive((e as MessageEvent).data));
    es.addEventListener("conversation.updated", () => void loadConversations());
    es.addEventListener("customer.updated", () => {
      void loadConversations();
      void loadReferenceData();
    });
    es.addEventListener("import.completed", () => {
      void loadConversations();
      void loadReferenceData();
    });

    es.addEventListener("notification.alert", (e) => {
      try {
        const evt = JSON.parse((e as MessageEvent).data) as {
          payload: { title: string; body: string; muted?: boolean; kind?: string };
        };
        if (evt.payload.muted) return;
        const cfg = settingsRef.current;
        if (cfg.soundNotifications) playNotificationChime();
        if (cfg.desktopNotifications) {
          showBrowserNotification(evt.payload.title, evt.payload.body);
        }
        setToast({ title: evt.payload.title, body: evt.payload.body });
        setTimeout(() => setToast(null), 5000);
      } catch {
        // ignore
      }
    });

    return () => {
      es.close();
    };
  }, [user, loadConversations, loadSelectedMessages, loadReferenceData]);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) ?? null,
    [conversations, selectedConvId]
  );

  const totalUnread = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations]
  );

  async function handleSelectConversation(conv: ConversationSummaryDTO) {
    setInitialUnreadCount(conv.unreadCount);
    setSelectedConvId(conv.id);
    if (conv.unreadCount > 0) {
      await apiFetch(`/conversations/${conv.id}`, {
        method: "PATCH",
        body: JSON.stringify({ markRead: true })
      });
      await loadConversations();
    }
  }

  async function handleStartOrOpenChat(phone: string, name?: string) {
    const res = await apiFetch<{ conversation: { id: string } }>("/conversations/start", {
      method: "POST",
      body: JSON.stringify({ phone, name })
    });
    setSection("chats");
    setFilter("all");
    await loadConversations();
    setSelectedConvId(res.conversation.id);
  }

  async function handleUpdateConversationFlags(
    id: string,
    patch: Partial<{ isPinned: boolean; isMuted: boolean; isArchived: boolean; isStarred: boolean }>
  ) {
    await apiFetch(`/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch)
    });
    await loadConversations();
  }

  async function handleUpdateSettings(patch: Partial<AppSettingsDTO>) {
    if (user?.permissions.includes("settings:manage")) {
      const res = await apiFetch<{ settings: AppSettingsDTO }>("/settings", {
        method: "PATCH",
        body: JSON.stringify(patch)
      });
      setSettings(res.settings);
    } else {
      setSettings((s) => ({ ...s, ...patch }));
    }
  }

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" });
    setUser(null);
    setSelectedConvId(null);
  }

  if (booting) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#f0f2f5] text-sm text-[#667781] dark:bg-[#0b141a]">
        Connecting to Chapter One Cafe CRM...
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-[#f0f2f5] p-6 text-center dark:bg-[#0b141a]">
        <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 shadow-sm dark:border-red-900/50 dark:bg-[#111b21]">
          <h2 className="text-base font-semibold text-red-700 dark:text-red-300">
            Backend API Not Reachable
          </h2>
          <p className="mt-2 text-xs text-[#667781] dark:text-[#8696a0]">{bootError}</p>
          <p className="mt-2 text-xs text-[#667781] dark:text-[#8696a0]">
            Make sure both API (:4000) and Web (:3000) are running via{" "}
            <code className="font-mono">npm run dev</code>.
          </p>
          <button
            type="button"
            onClick={() => void runBootstrap()}
            className="mt-4 rounded bg-[#008069] px-4 py-2 text-xs font-medium text-white hover:bg-[#017561]"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        setupRequired={setupRequired}
        onAuthenticated={(u) => {
          setUser(u);
          setSetupRequired(false);
        }}
      />
    );
  }

  const isChatWorkspace = section === "chats" || section === "archived" || section === "starred";

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#f0f2f5] text-[#111b21] dark:bg-[#0b141a] dark:text-[#e9edef]">
      <LeftSidebar
        activeSection={section}
        onSelectSection={(sec) => {
          setSection(sec);
          if (sec === "archived") setFilter("archived");
          else if (sec === "starred") setFilter("starred");
          else if (sec === "chats" && (filter === "archived" || filter === "starred")) {
            setFilter("all");
          }
        }}
        totalUnread={totalUnread}
        themeMode={settings.themeMode}
        onToggleTheme={() =>
          void handleUpdateSettings({
            themeMode: settings.themeMode === "light" ? "dark" : "light"
          })
        }
        user={user}
        onLogout={() => void handleLogout()}
      />

      {isChatWorkspace && (
        <>
          <ConversationList
            conversations={conversations}
            selectedId={selectedConvId}
            onSelect={(c) => void handleSelectConversation(c)}
            filter={
              section === "archived" ? "archived" : section === "starred" ? "starred" : filter
            }
            onFilterChange={(f) => {
              setFilter(f);
              if (f === "archived") setSection("archived");
              else if (f === "starred") setSection("starred");
              else setSection("chats");
            }}
            search={search}
            onSearchChange={setSearch}
            labels={labels}
            selectedLabelId={labelFilter}
            onLabelFilterChange={setLabelFilter}
            messageTypeFilter={messageTypeFilter}
            onMessageTypeFilterChange={setMessageTypeFilter}
            dateFrom={dateFrom}
            onDateFromChange={setDateFrom}
            dateTo={dateTo}
            onDateToChange={setDateTo}
            onStartNewConversation={handleStartOrOpenChat}
            timezone={settings.timezone}
            testMode={testMode}
          />

          <ChatWindow
            conversation={selectedConversation}
            messages={messages}
            initialUnreadCount={initialUnreadCount}
            templates={templates}
            timezone={settings.timezone}
            testMode={testMode}
            canSend={user.permissions.includes("messages:send")}
            onRefreshMessages={async () => {
              await loadSelectedMessages(selectedConvId);
              await loadConversations();
            }}
            onUpdateConversation={handleUpdateConversationFlags}
            onToggleProfileDrawer={() => setShowProfileDrawer((v) => !v)}
            showProfileDrawer={showProfileDrawer}
          />

          {showProfileDrawer && selectedConversation && (
            <CustomerDrawer
              customerId={selectedConversation.customerId}
              allLabels={labels}
              canWrite={user.permissions.includes("customers:write")}
              onClose={() => setShowProfileDrawer(false)}
              onUpdated={async () => {
                await loadConversations();
                await loadReferenceData();
              }}
            />
          )}
        </>
      )}

      {section === "contacts" && (
        <ContactsView
          labels={labels}
          canWrite={user.permissions.includes("customers:write")}
          canExport={user.permissions.includes("customers:export")}
          onOpenChatByPhone={handleStartOrOpenChat}
        />
      )}

      {section === "templates" && (
        <TemplatesView
          templates={templates}
          canSync={user.permissions.includes("templates:sync")}
          canSend={user.permissions.includes("messages:send")}
          onSyncComplete={loadReferenceData}
          onMessageSent={loadConversations}
        />
      )}

      {section === "campaigns" && (
        <CampaignsView
          templates={templates}
          labels={labels}
          canManage={user.permissions.includes("campaigns:manage")}
        />
      )}

      {section === "settings" && (
        <SettingsView
          user={user}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onSyncTemplates={async () => {
            await apiFetch("/templates/sync", { method: "POST" });
            await loadReferenceData();
          }}
          onImportCompleted={async () => {
            await loadConversations();
            await loadReferenceData();
          }}
        />
      )}

      {/* Subtle Real-Time Notification Toast */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 w-80 rounded-lg border border-[#e9edef] bg-white p-3 shadow-lg dark:border-[#222e35] dark:bg-[#202c33]">
          <div className="text-xs font-semibold text-[#008069] dark:text-[#00a884]">
            {toast.title}
          </div>
          <div className="mt-0.5 line-clamp-2 text-xs text-[#54656f] dark:text-[#aebac1]">
            {toast.body}
          </div>
        </div>
      )}
    </div>
  );
}

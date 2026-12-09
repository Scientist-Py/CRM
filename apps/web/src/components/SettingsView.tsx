"use client";

import React, { useEffect, useState } from "react";
import {
  Bell,
  Database,
  Download,
  FileSpreadsheet,
  KeyRound,
  RefreshCw,
  Shield,
  Sliders,
  Terminal,
  Users
} from "lucide-react";
import type { AuthUser, RoleName } from "@crm/shared";
import { API_BASE, apiFetch } from "@/lib/api";
import type { AppSettingsDTO } from "@/lib/types";
import { ImportWizard } from "./ImportWizard";

interface SettingsViewProps {
  user: AuthUser;
  settings: AppSettingsDTO;
  onUpdateSettings: (patch: Partial<AppSettingsDTO>) => Promise<void>;
  onSyncTemplates: () => Promise<void>;
  onImportCompleted: () => Promise<void>;
}

type SettingsTab =
  | "account"
  | "whatsapp"
  | "import"
  | "team"
  | "backup"
  | "appearance"
  | "audit";

export function SettingsView({
  user,
  settings,
  onUpdateSettings,
  onSyncTemplates,
  onImportCompleted
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>("account");

  // Account form
  const [businessName, setBusinessName] = useState(settings.businessName);
  const [businessProfile, setBusinessProfile] = useState(settings.businessProfile);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [language, setLanguage] = useState(settings.language);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  // WhatsApp status + simulator
  const [waStatus, setWaStatus] = useState<Record<string, unknown> | null>(null);
  const [webhookEvents, setWebhookEvents] = useState<Array<Record<string, unknown>>>([]);
  const [simPhone, setSimPhone] = useState("919999000111");
  const [simName, setSimName] = useState("Test Guest");
  const [simText, setSimText] = useState("Hello! Do you have iced latte available?");
  const [simStatus, setSimStatus] = useState<string | null>(null);

  // Team
  const [staff, setStaff] = useState<Array<Record<string, unknown>>>([]);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPass, setNewPass] = useState("");
  const [newRole, setNewRole] = useState<RoleName>("agent");

  // Backups & Audit
  const [backups, setBackups] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);

  const canManageSettings = user.permissions.includes("settings:manage");
  const canManageUsers = user.permissions.includes("users:manage");
  const canManageBackups = user.permissions.includes("backups:manage");
  const canReadAudit = user.permissions.includes("audit:read");
  const canImport = user.permissions.includes("imports:execute");

  useEffect(() => {
    setBusinessName(settings.businessName);
    setBusinessProfile(settings.businessProfile);
    setTimezone(settings.timezone);
    setLanguage(settings.language);
  }, [settings]);

  async function loadWhatsAppTab() {
    if (!user.permissions.includes("settings:read")) return;
    const [st, ev] = await Promise.all([
      apiFetch<{ whatsapp: Record<string, unknown> }>("/settings/whatsapp-status"),
      apiFetch<{ events: Array<Record<string, unknown>> }>("/webhooks/events")
    ]);
    setWaStatus(st.whatsapp);
    setWebhookEvents(ev.events);
  }

  async function loadTeamTab() {
    if (!canManageUsers) return;
    const res = await apiFetch<{ users: Array<Record<string, unknown>> }>("/users");
    setStaff(res.users);
  }

  async function loadBackupTab() {
    if (!canManageBackups) return;
    const res = await apiFetch<{ backups: Array<Record<string, unknown>> }>("/backups");
    setBackups(res.backups);
  }

  async function loadAuditTab() {
    if (!canReadAudit) return;
    const res = await apiFetch<{ logs: Array<Record<string, unknown>> }>("/audit-logs");
    setAuditLogs(res.logs);
  }

  useEffect(() => {
    if (tab === "whatsapp") void loadWhatsAppTab();
    if (tab === "team") void loadTeamTab();
    if (tab === "backup") void loadBackupTab();
    if (tab === "audit") void loadAuditTab();
  }, [tab]);

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    setSaveMsg(null);
    await onUpdateSettings({ businessName, businessProfile, timezone, language });
    setSaveMsg("Account settings saved.");
  }

  async function handleSimulateIncoming(e: React.FormEvent) {
    e.preventDefault();
    setSimStatus(null);
    const res = await apiFetch<{ eventId: string; whatsappMessageId: string }>(
      "/webhooks/whatsapp/simulate",
      {
        method: "POST",
        body: JSON.stringify({
          kind: "incoming_text",
          phone: simPhone,
          name: simName,
          text: simText
        })
      }
    );
    setSimStatus(`Simulated incoming message stored (wamid: ${res.whatsappMessageId})`);
    await loadWhatsAppTab();
    await onImportCompleted();
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/users", {
      method: "POST",
      body: JSON.stringify({
        email: newEmail,
        name: newName,
        password: newPass,
        role: newRole
      })
    });
    setNewEmail("");
    setNewName("");
    setNewPass("");
    await loadTeamTab();
  }

  async function handleToggleUserActive(id: string, currentActive: boolean) {
    await apiFetch(`/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: !currentActive })
    });
    await loadTeamTab();
  }

  async function handleRunBackup() {
    await apiFetch("/backups", { method: "POST" });
    await loadBackupTab();
  }

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode; visible: boolean }> = [
    { id: "account", label: "Account", icon: <Sliders className="h-4 w-4" />, visible: true },
    { id: "whatsapp", label: "WhatsApp & Migration", icon: <KeyRound className="h-4 w-4" />, visible: true },
    { id: "import", label: "Historical Import", icon: <FileSpreadsheet className="h-4 w-4" />, visible: canImport },
    { id: "team", label: "Team & Roles", icon: <Users className="h-4 w-4" />, visible: canManageUsers },
    { id: "backup", label: "Backup & Export", icon: <Database className="h-4 w-4" />, visible: canManageBackups },
    { id: "appearance", label: "Appearance & Alerts", icon: <Bell className="h-4 w-4" />, visible: true },
    { id: "audit", label: "Audit Logs", icon: <Shield className="h-4 w-4" />, visible: canReadAudit }
  ];

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white dark:bg-[#111b21]">
      <div className="flex h-[59px] shrink-0 items-center justify-between border-b border-[#e9edef] bg-[#f0f2f5] px-6 dark:border-[#222e35] dark:bg-[#202c33]">
        <div>
          <h2 className="text-base font-semibold">Settings</h2>
          <p className="text-xs text-[#667781] dark:text-[#8696a0]">
            Account, WhatsApp Cloud API, Google Sheets Historical Import, Team RBAC &amp; Backups
          </p>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Settings Side Navigation */}
        <nav className="w-56 shrink-0 border-r border-[#e9edef] p-3 dark:border-[#222e35]">
          {tabs
            .filter((t) => t.visible)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`mb-1 flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium ${
                  tab === t.id
                    ? "bg-[#e7fce3] text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]"
                    : "text-[#54656f] hover:bg-[#f5f6f6] dark:text-[#aebac1] dark:hover:bg-[#202c33]"
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
        </nav>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === "account" && (
            <form onSubmit={saveAccount} className="max-w-lg space-y-4 text-sm">
              <h3 className="text-base font-semibold">Business Profile</h3>
              {saveMsg && (
                <div className="rounded bg-[#e7fce3] px-3 py-2 text-xs text-[#008069]">
                  {saveMsg}
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs text-[#667781]">Business Name</label>
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full rounded border border-[#d1d7db] px-3 py-2 text-sm dark:border-[#2a3942] dark:bg-[#202c33]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#667781]">Business Description</label>
                <textarea
                  rows={3}
                  disabled={!canManageSettings}
                  value={businessProfile}
                  onChange={(e) => setBusinessProfile(e.target.value)}
                  className="w-full rounded border border-[#d1d7db] px-3 py-2 text-sm dark:border-[#2a3942] dark:bg-[#202c33]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#667781]">Time Zone</label>
                  <select
                    disabled={!canManageSettings}
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-full rounded border border-[#d1d7db] bg-white px-3 py-2 text-sm dark:border-[#2a3942] dark:bg-[#202c33]"
                  >
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#667781]">Language</label>
                  <select
                    disabled={!canManageSettings}
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full rounded border border-[#d1d7db] bg-white px-3 py-2 text-sm dark:border-[#2a3942] dark:bg-[#202c33]"
                  >
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                  </select>
                </div>
              </div>
              {canManageSettings && (
                <button
                  type="submit"
                  className="rounded bg-[#008069] px-4 py-2 text-xs font-medium text-white hover:bg-[#017561]"
                >
                  Save Profile
                </button>
              )}
            </form>
          )}

          {tab === "whatsapp" && (
            <div className="max-w-3xl space-y-6 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">WhatsApp Cloud API &amp; Webhook Migration</h3>
                <button
                  type="button"
                  onClick={() => void loadWhatsAppTab()}
                  className="inline-flex items-center gap-1 rounded border border-[#d1d7db] px-2.5 py-1 hover:bg-[#f5f6f6]"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh Status
                </button>
              </div>

              {waStatus && (
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#e9edef] p-4 dark:border-[#222e35]">
                  <div>
                    <span className="text-[#667781]">Connection: </span>
                    <strong className={waStatus.connected ? "text-[#008069]" : "text-amber-600"}>
                      {waStatus.connected ? "Connected" : "Unverified / Not Configured"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#667781]">Token Valid: </span>
                    <strong>{waStatus.tokenValid ? "Yes" : "No"}</strong>
                  </div>
                  <div>
                    <span className="text-[#667781]">Graph API Version: </span>
                    <strong className="font-mono">{String(waStatus.graphApiVersion)}</strong>
                  </div>
                  <div>
                    <span className="text-[#667781]">Safety Test Mode: </span>
                    <strong>{waStatus.testMode ? "ENABLED (Safe)" : "LIVE"}</strong>
                  </div>
                  <div>
                    <span className="text-[#667781]">Phone Number ID: </span>
                    <span className="font-mono">{String(waStatus.phoneNumberId ?? "—")}</span>
                  </div>
                  <div>
                    <span className="text-[#667781]">WABA ID: </span>
                    <span className="font-mono">{String(waStatus.wabaId ?? "—")}</span>
                  </div>
                  <div>
                    <span className="text-[#667781]">Display Phone: </span>
                    <span className="font-mono">{String(waStatus.displayPhone ?? "—")}</span>
                  </div>
                  <div>
                    <span className="text-[#667781]">Quality / Limit: </span>
                    <span>
                      {String(waStatus.qualityRating ?? "—")} /{" "}
                      {String(waStatus.messagingLimitTier ?? "—")}
                    </span>
                  </div>
                  <div className="col-span-2 text-[#667781]">
                    Status: {String(waStatus.statusMessage ?? "")}
                  </div>
                  <div className="col-span-2 flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void onSyncTemplates()}
                      className="rounded bg-[#008069] px-3 py-1.5 font-medium text-white hover:bg-[#017561]"
                    >
                      Sync Meta Templates
                    </button>
                  </div>
                </div>
              )}

              {/* Safe Parallel Migration Info */}
              <div className="rounded-lg border border-[#e9edef] bg-[#f8f9fa] p-4 dark:border-[#222e35] dark:bg-[#202c33]">
                <div className="font-semibold">Parallel Migration Status (Legacy Apps Script Preserved)</div>
                <p className="mt-1 text-[#54656f] dark:text-[#aebac1]">
                  Legacy callback remains active at:{" "}
                  <code className="break-all font-mono text-[11px]">
                    {String(waStatus?.legacyWebhookUrl ?? "")}
                  </code>
                </p>
                <p className="mt-1 text-[#54656f] dark:text-[#aebac1]">
                  Direct Meta Webhook endpoint: <code>/api/webhooks/whatsapp</code> · Apps Script
                  forwarding endpoint: <code>/api/webhooks/whatsapp/forward</code>. Do not switch
                  Meta&apos;s primary webhook URL until parallel forwarding and verification succeed.
                </p>
              </div>

              {/* Built-in Webhook Simulator Utility */}
              {canManageSettings && (
                <form
                  onSubmit={handleSimulateIncoming}
                  className="space-y-3 rounded-lg border border-[#e9edef] p-4 dark:border-[#222e35]"
                >
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    <Terminal className="h-4 w-4 text-[#008069]" />
                    Webhook Testing Utility (Safe Local Simulation)
                  </div>
                  {simStatus && (
                    <div className="rounded bg-[#e7fce3] px-3 py-2 text-[#008069]">{simStatus}</div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={simPhone}
                      onChange={(e) => setSimPhone(e.target.value)}
                      placeholder="Test phone"
                      className="rounded border border-[#d1d7db] px-2.5 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]"
                    />
                    <input
                      type="text"
                      value={simName}
                      onChange={(e) => setSimName(e.target.value)}
                      placeholder="Guest name"
                      className="rounded border border-[#d1d7db] px-2.5 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]"
                    />
                  </div>
                  <input
                    type="text"
                    value={simText}
                    onChange={(e) => setSimText(e.target.value)}
                    placeholder="Simulated incoming message text"
                    className="w-full rounded border border-[#d1d7db] px-2.5 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]"
                  />
                  <button
                    type="submit"
                    className="rounded bg-[#008069] px-3.5 py-1.5 font-medium text-white hover:bg-[#017561]"
                  >
                    Simulate Incoming Webhook Event
                  </button>
                </form>
              )}

              {/* Stored Webhook Log */}
              <div>
                <div className="mb-2 font-semibold">Recent Durable Webhook Events</div>
                <div className="max-h-56 overflow-auto rounded border border-[#e9edef] dark:border-[#222e35]">
                  <table className="w-full border-collapse text-left">
                    <thead className="bg-[#f8f9fa] dark:bg-[#202c33]">
                      <tr>
                        <th className="px-3 py-1.5">Received</th>
                        <th className="px-3 py-1.5">Source</th>
                        <th className="px-3 py-1.5">Status</th>
                        <th className="px-3 py-1.5">Attempts</th>
                        <th className="px-3 py-1.5">Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {webhookEvents.slice(0, 25).map((ev) => (
                        <tr key={String(ev.id)} className="border-t border-[#f0f2f5] dark:border-[#202c33]">
                          <td className="px-3 py-1.5">
                            {new Date(String(ev.receivedAt)).toLocaleString()}
                          </td>
                          <td className="px-3 py-1.5 font-mono">{String(ev.source)}</td>
                          <td className="px-3 py-1.5">{String(ev.status)}</td>
                          <td className="px-3 py-1.5">{String(ev.attempts)}</td>
                          <td className="px-3 py-1.5 text-red-600">{String(ev.lastError ?? "—")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === "import" && <ImportWizard onImportCompleted={onImportCompleted} />}

          {tab === "team" && (
            <div className="max-w-3xl space-y-6 text-xs">
              <h3 className="text-base font-semibold">Staff Users &amp; Roles</h3>

              <form
                onSubmit={handleCreateStaff}
                className="grid grid-cols-1 gap-2 rounded-lg border border-[#e9edef] p-4 sm:grid-cols-5 dark:border-[#222e35]"
              >
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Staff Name"
                  className="rounded border border-[#d1d7db] px-2.5 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]"
                />
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="Email"
                  className="rounded border border-[#d1d7db] px-2.5 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  placeholder="Password (8+ chars)"
                  className="rounded border border-[#d1d7db] px-2.5 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]"
                />
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as RoleName)}
                  className="rounded border border-[#d1d7db] bg-white px-2.5 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]"
                >
                  <option value="admin">admin</option>
                  <option value="manager">manager</option>
                  <option value="agent">agent</option>
                  <option value="viewer">viewer</option>
                </select>
                <button
                  type="submit"
                  className="rounded bg-[#008069] px-3 py-1.5 font-medium text-white hover:bg-[#017561]"
                >
                  Add Staff
                </button>
              </form>

              <div className="rounded border border-[#e9edef] dark:border-[#222e35]">
                <table className="w-full border-collapse text-left">
                  <thead className="bg-[#f8f9fa] dark:bg-[#202c33]">
                    <tr>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Email</th>
                      <th className="px-3 py-2">Role</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staff.map((u) => (
                      <tr key={String(u.id)} className="border-t border-[#f0f2f5] dark:border-[#202c33]">
                        <td className="px-3 py-2 font-medium">{String(u.name)}</td>
                        <td className="px-3 py-2">{String(u.email)}</td>
                        <td className="px-3 py-2 uppercase">{String(u.role)}</td>
                        <td className="px-3 py-2">{u.isActive ? "Active" : "Disabled"}</td>
                        <td className="px-3 py-2 text-right">
                          {String(u.id) !== user.id && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleUserActive(String(u.id), Boolean(u.isActive))
                              }
                              className="text-[#008069] hover:underline"
                            >
                              {u.isActive ? "Disable" : "Enable"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "backup" && (
            <div className="max-w-3xl space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">Database Backups &amp; Exports</h3>
                  <p className="text-[#667781]">
                    Automatic daily scheduled snapshot + manual SHA-256 verified backups
                  </p>
                </div>
                <div className="flex gap-2">
                  <a
                    href={`${API_BASE}/api/customers/export/csv`}
                    className="inline-flex items-center gap-1 rounded border border-[#d1d7db] px-3 py-1.5 font-medium hover:bg-[#f5f6f6]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Customers CSV
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleRunBackup()}
                    className="inline-flex items-center gap-1 rounded bg-[#008069] px-3.5 py-1.5 font-medium text-white hover:bg-[#017561]"
                  >
                    <Database className="h-3.5 w-3.5" />
                    Run Manual Backup Now
                  </button>
                </div>
              </div>

              <div className="rounded border border-[#e9edef] dark:border-[#222e35]">
                <table className="w-full border-collapse text-left">
                  <thead className="bg-[#f8f9fa] dark:bg-[#202c33]">
                    <tr>
                      <th className="px-3 py-2">Created</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Verified</th>
                      <th className="px-3 py-2">Size</th>
                      <th className="px-3 py-2">SHA-256</th>
                      <th className="px-3 py-2 text-right">Download</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backups.map((b) => (
                      <tr key={String(b.id)} className="border-t border-[#f0f2f5] dark:border-[#202c33]">
                        <td className="px-3 py-2">
                          {new Date(String(b.createdAt)).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 uppercase">{String(b.triggerType)}</td>
                        <td className="px-3 py-2">
                          {b.verified ? (
                            <span className="text-[#008069]">Verified</span>
                          ) : (
                            <span className="text-red-600">Failed</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {(Number(b.fileSizeBytes ?? 0) / 1024).toFixed(1)} KB
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px]">
                          {String(b.sha256).slice(0, 14)}...
                        </td>
                        <td className="px-3 py-2 text-right">
                          <a
                            href={`${API_BASE}/api/backups/${String(b.id)}/download`}
                            className="text-[#008069] hover:underline"
                          >
                            Download JSON
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "appearance" && (
            <div className="max-w-md space-y-4 text-sm">
              <h3 className="text-base font-semibold">Appearance &amp; Notifications</h3>

              <div className="flex items-center justify-between rounded border border-[#e9edef] p-3 dark:border-[#222e35]">
                <div>
                  <div className="font-medium">Theme Mode</div>
                  <div className="text-xs text-[#667781]">WhatsApp-inspired Light or Dark mode</div>
                </div>
                <select
                  value={settings.themeMode}
                  onChange={(e) =>
                    void onUpdateSettings({ themeMode: e.target.value as "light" | "dark" })
                  }
                  className="rounded border border-[#d1d7db] bg-white px-2.5 py-1 text-xs dark:border-[#2a3942] dark:bg-[#202c33]"
                >
                  <option value="light">Light Mode</option>
                  <option value="dark">Dark Mode</option>
                </select>
              </div>

              <label className="flex items-center justify-between rounded border border-[#e9edef] p-3 dark:border-[#222e35]">
                <div>
                  <div className="font-medium">Sound Notifications</div>
                  <div className="text-xs text-[#667781]">Play subtle chime on new incoming message</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.soundNotifications}
                  onChange={(e) =>
                    void onUpdateSettings({ soundNotifications: e.target.checked })
                  }
                />
              </label>

              <label className="flex items-center justify-between rounded border border-[#e9edef] p-3 dark:border-[#222e35]">
                <div>
                  <div className="font-medium">Desktop Browser Notifications</div>
                  <div className="text-xs text-[#667781]">
                    Show OS notifications while web app is open
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.desktopNotifications}
                  onChange={async (e) => {
                    if (e.target.checked && "Notification" in window) {
                      await Notification.requestPermission();
                    }
                    await onUpdateSettings({ desktopNotifications: e.target.checked });
                  }}
                />
              </label>
            </div>
          )}

          {tab === "audit" && (
            <div className="max-w-4xl space-y-3 text-xs">
              <h3 className="text-base font-semibold">Security &amp; Administrative Audit Logs</h3>
              <div className="max-h-[70vh] overflow-auto rounded border border-[#e9edef] dark:border-[#222e35]">
                <table className="w-full border-collapse text-left">
                  <thead className="bg-[#f8f9fa] dark:bg-[#202c33]">
                    <tr>
                      <th className="px-3 py-2">Timestamp</th>
                      <th className="px-3 py-2">Actor</th>
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Resource</th>
                      <th className="px-3 py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((l) => (
                      <tr key={String(l.id)} className="border-t border-[#f0f2f5] dark:border-[#202c33]">
                        <td className="px-3 py-2">
                          {new Date(String(l.createdAt)).toLocaleString()}
                        </td>
                        <td className="px-3 py-2">{String(l.actorEmail ?? "System")}</td>
                        <td className="px-3 py-2 font-mono">{String(l.action)}</td>
                        <td className="px-3 py-2">{String(l.resourceType)}</td>
                        <td className="px-3 py-2 font-mono text-[10px]">
                          {JSON.stringify(l.details)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, Pause, Play, Plus, Upload, X } from "lucide-react";
import type { CampaignDTO, LabelDTO, WhatsAppTemplateDTO } from "@crm/shared";
import { apiFetch } from "@/lib/api";

interface CampaignsViewProps {
  templates: WhatsAppTemplateDTO[];
  labels: LabelDTO[];
  canManage: boolean;
}

export function CampaignsView({ templates, labels, canManage }: CampaignsViewProps) {
  const [campaigns, setCampaigns] = useState<CampaignDTO[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [confirmLaunchTarget, setConfirmLaunchTarget] = useState<CampaignDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [csvPhones, setCsvPhones] = useState<string[]>([]);
  const [onlyOptedIn, setOnlyOptedIn] = useState(true);
  const [scheduledAt, setScheduledAt] = useState("");

  const approvedTemplates = templates.filter((t) => t.status.toUpperCase() === "APPROVED");

  async function loadCampaigns() {
    const res = await apiFetch<{ campaigns: CampaignDTO[] }>("/campaigns");
    setCampaigns(res.campaigns);
  }

  useEffect(() => {
    void loadCampaigns();
  }, []);

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    const res = await apiFetch<{ phones: string[] }>("/campaigns/parse-csv", {
      method: "POST",
      body: form
    });
    setCsvPhones(res.phones);
  }

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name,
          templateId: templateId || approvedTemplates[0]?.id,
          variables,
          labelIds: selectedLabelIds,
          csvPhones,
          onlyOptedIn,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null
        })
      });
      setShowCreate(false);
      setName("");
      setCsvPhones([]);
      setSelectedLabelIds([]);
      await loadCampaigns();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create campaign");
    }
  }

  async function handleLaunchConfirmed() {
    if (!confirmLaunchTarget) return;
    await apiFetch(`/campaigns/${confirmLaunchTarget.id}/launch`, {
      method: "POST",
      body: JSON.stringify({ confirmed: true })
    });
    setConfirmLaunchTarget(null);
    await loadCampaigns();
  }

  async function handlePause(id: string) {
    await apiFetch(`/campaigns/${id}/pause`, { method: "POST" });
    await loadCampaigns();
  }

  const chosenTemplate =
    approvedTemplates.find((t) => t.id === (templateId || approvedTemplates[0]?.id)) ?? null;

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white dark:bg-[#111b21]">
      <div className="flex h-[59px] shrink-0 items-center justify-between border-b border-[#e9edef] bg-[#f0f2f5] px-6 dark:border-[#222e35] dark:bg-[#202c33]">
        <div>
          <h2 className="text-base font-semibold">Promotional Campaigns</h2>
          <p className="text-xs text-[#667781] dark:text-[#8696a0]">
            Opt-in enforced, STOP-suppressed &amp; rate-limited template broadcasts
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded bg-[#008069] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#017561]"
          >
            <Plus className="h-3.5 w-3.5" />
            New Campaign
          </button>
        )}
      </div>

      <div className="flex-1 overflow-auto p-6">
        {campaigns.length === 0 ? (
          <div className="rounded-lg border border-[#e9edef] p-8 text-center text-xs text-[#667781] dark:border-[#222e35]">
            No campaigns yet. Sync approved templates first, then build a targeted campaign with
            explicit launch confirmation.
          </div>
        ) : (
          <div className="space-y-3">
            {campaigns.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#e9edef] p-4 dark:border-[#222e35]"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{c.name}</span>
                    <span className="rounded bg-[#f0f2f5] px-2 py-0.5 text-[11px] font-medium uppercase dark:bg-[#202c33]">
                      {c.status}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-[#667781]">
                    Template: <span className="font-mono">{c.templateName}</span> · Eligible:{" "}
                    <strong>{c.eligibleCount}</strong> · Suppressed (Opted Out):{" "}
                    <strong>{c.suppressedCount}</strong>
                  </div>
                  <div className="mt-1 text-xs text-[#667781]">
                    Sent: {c.sentCount} · Delivered: {c.deliveredCount} · Read: {c.readCount} ·
                    Failed: {c.failedCount}
                  </div>
                </div>

                {canManage && (
                  <div className="flex items-center gap-2">
                    {(c.status === "draft" || c.status === "paused" || c.status === "scheduled") && (
                      <button
                        type="button"
                        onClick={() => setConfirmLaunchTarget(c)}
                        className="inline-flex items-center gap-1 rounded bg-[#008069] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#017561]"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Launch
                      </button>
                    )}
                    {c.status === "running" && (
                      <button
                        type="button"
                        onClick={() => void handlePause(c.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#d1d7db] px-3 py-1.5 text-xs font-medium hover:bg-[#f5f6f6]"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        Pause
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Campaign Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5 shadow-xl dark:bg-[#202c33]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold">Create Promotional Campaign</h3>
              <button type="button" onClick={() => setShowCreate(false)}>
                <X className="h-4 w-4 text-[#667781]" />
              </button>
            </div>

            {error && (
              <div className="mb-3 rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
            )}

            {approvedTemplates.length === 0 ? (
              <div className="rounded bg-amber-50 p-4 text-xs text-amber-900">
                No APPROVED WhatsApp templates synced. Sync templates from Meta first.
              </div>
            ) : (
              <form onSubmit={handleCreateCampaign} className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-medium text-[#667781]">Campaign Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Weekend Cold Brew Offer"
                    className="w-full rounded border border-[#d1d7db] px-3 py-2 text-sm dark:border-[#2a3942] dark:bg-[#111b21]"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-medium text-[#667781]">
                    Approved Template
                  </label>
                  <select
                    value={chosenTemplate?.id ?? ""}
                    onChange={(e) => {
                      setTemplateId(e.target.value);
                      setVariables({});
                    }}
                    className="w-full rounded border border-[#d1d7db] bg-white px-3 py-2 text-sm dark:border-[#2a3942] dark:bg-[#111b21]"
                  >
                    {approvedTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.language} · {t.category})
                      </option>
                    ))}
                  </select>
                </div>

                {chosenTemplate && chosenTemplate.variables.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-medium text-[#667781]">
                      Default Variables (leave blank on {"{{1}}"} to auto-fill customer name)
                    </div>
                    {chosenTemplate.variables.map((v) => (
                      <input
                        key={v}
                        type="text"
                        value={variables[v] ?? ""}
                        onChange={(e) =>
                          setVariables((prev) => ({ ...prev, [v]: e.target.value }))
                        }
                        placeholder={`Value for {{${v}}}`}
                        className="w-full rounded border border-[#d1d7db] px-2.5 py-1.5 text-sm dark:border-[#2a3942] dark:bg-[#111b21]"
                      />
                    ))}
                  </div>
                )}

                <div>
                  <label className="mb-1 block font-medium text-[#667781]">
                    Filter by Customer Labels (optional — leave unchecked for all opted-in)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {labels.map((l) => {
                      const active = selectedLabelIds.includes(l.id);
                      return (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() =>
                            setSelectedLabelIds((prev) =>
                              active ? prev.filter((x) => x !== l.id) : [...prev, l.id]
                            )
                          }
                          className={`rounded-full border px-2.5 py-1 text-[11px] ${
                            active
                              ? "border-[#008069] bg-[#e7fce3] text-[#008069]"
                              : "border-[#d1d7db] text-[#667781]"
                          }`}
                        >
                          {l.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-[#667781]">
                    Or Upload CSV Audience
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#d1d7db] px-3 py-1.5 hover:bg-[#f5f6f6]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload CSV ({csvPhones.length} parsed)</span>
                    <input type="file" accept=".csv" className="hidden" onChange={handleCsvUpload} />
                  </label>
                </div>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={onlyOptedIn}
                    onChange={(e) => setOnlyOptedIn(e.target.checked)}
                  />
                  <span>Strictly send only to opted-in customers &amp; exclude STOP suppression list</span>
                </label>

                <div>
                  <label className="mb-1 block font-medium text-[#667781]">
                    Schedule Time (optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full rounded border border-[#d1d7db] px-3 py-1.5 dark:border-[#2a3942] dark:bg-[#111b21]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="rounded px-3 py-1.5 text-[#667781]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-[#008069] px-4 py-1.5 font-medium text-white"
                  >
                    Create Draft &amp; Calculate Audience
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal Before Sending Campaign */}
      {confirmLaunchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl dark:bg-[#202c33]">
            <div className="mb-2 flex items-center gap-2 text-amber-600">
              <AlertCircle className="h-5 w-5" />
              <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
                Confirm Campaign Launch
              </h3>
            </div>
            <p className="mb-4 text-xs leading-relaxed text-[#54656f] dark:text-[#aebac1]">
              You are about to queue <strong>{confirmLaunchTarget.eligibleCount}</strong>{" "}
              WhatsApp template messages (<strong>{confirmLaunchTarget.templateName}</strong>) for
              campaign <strong>{confirmLaunchTarget.name}</strong>.{" "}
              <strong>{confirmLaunchTarget.suppressedCount}</strong> opted-out contacts will remain
              suppressed.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmLaunchTarget(null)}
                className="rounded px-3 py-1.5 text-xs text-[#667781]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleLaunchConfirmed()}
                className="rounded bg-[#008069] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#017561]"
              >
                Confirm &amp; Start Sending
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

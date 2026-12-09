"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Play, RefreshCw, Upload } from "lucide-react";
import {
  CRM_IMPORT_TARGET_FIELDS,
  type ImportDryRunSummary,
  type ImportInspectionResult
} from "@crm/shared";
import { apiFetch } from "@/lib/api";

interface ImportWizardProps {
  onImportCompleted: () => Promise<void>;
}

export function ImportWizard({ onImportCompleted }: ImportWizardProps) {
  const [spreadsheetId, setSpreadsheetId] = useState(
    "1YsldIAFd4omHPY4PXyNN9JboQdzHMGW_ng4Rgbsx0as"
  );
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [inspection, setInspection] = useState<ImportInspectionResult | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState("");
  const [importKind, setImportKind] = useState<"messages" | "customers" | "timeline_supplement">(
    "messages"
  );
  const [columnMapping, setColumnMapping] = useState<Record<string, string | null>>({});
  const [dryRunResult, setDryRunResult] = useState<ImportDryRunSummary | null>(null);
  const [jobs, setJobs] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadJobs() {
    try {
      const res = await apiFetch<{ jobs: Array<Record<string, unknown>> }>("/imports/jobs");
      setJobs(res.jobs);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadJobs();
  }, []);

  function selectWorksheet(wsName: string, insp: ImportInspectionResult) {
    setSelectedSheetName(wsName);
    const found = insp.worksheets.find((w) => w.name === wsName);
    if (found) {
      setImportKind(found.suggestedKind);
      setColumnMapping(found.suggestedMapping);
    }
    setDryRunResult(null);
  }

  async function handleInspectGoogleSheet() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ sessionId: string; inspection: ImportInspectionResult }>(
        "/imports/inspect-gsheets",
        {
          method: "POST",
          body: JSON.stringify({ spreadsheetId })
        }
      );
      setSessionId(res.sessionId);
      setInspection(res.inspection);
      const preferred =
        res.inspection.worksheets.find((w) => w.name === "WHATSAPP_MESSAGES") ??
        res.inspection.worksheets.find((w) => w.rowCount > 0) ??
        res.inspection.worksheets[0];
      if (preferred) selectWorksheet(preferred.name, res.inspection);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to inspect Google Sheet");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await apiFetch<{ sessionId: string; inspection: ImportInspectionResult }>(
        "/imports/inspect-file",
        {
          method: "POST",
          body: form
        }
      );
      setSessionId(res.sessionId);
      setInspection(res.inspection);
      const preferred =
        res.inspection.worksheets.find((w) => w.name === "WHATSAPP_MESSAGES") ??
        res.inspection.worksheets.find((w) => w.rowCount > 0) ??
        res.inspection.worksheets[0];
      if (preferred) selectWorksheet(preferred.name, res.inspection);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to inspect uploaded file");
    } finally {
      setBusy(false);
    }
  }

  async function runImport(dryRun: boolean) {
    if (!sessionId || !selectedSheetName) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ summary: ImportDryRunSummary }>(`/imports/run/${sessionId}`, {
        method: "POST",
        body: JSON.stringify({
          sheetName: selectedSheetName,
          importKind,
          columnMapping,
          dryRun
        })
      });
      setDryRunResult(res.summary);
      await loadJobs();
      if (!dryRun) {
        await onImportCompleted();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  const activeWorksheet = inspection?.worksheets.find((w) => w.name === selectedSheetName) ?? null;

  return (
    <div className="space-y-6 text-sm">
      <div className="rounded-lg border border-[#e9edef] bg-[#f8f9fa] p-4 dark:border-[#222e35] dark:bg-[#202c33]">
        <h3 className="text-sm font-semibold">Historical Google Sheets / XLSX / CSV Importer</h3>
        <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
          Read-only inspection of original Google Sheets or exported `.xlsx`/`.csv` workbooks.
          Original timestamps, message IDs, directions, and phone numbers are preserved and tagged
          as historical records.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={spreadsheetId}
            onChange={(e) => setSpreadsheetId(e.target.value)}
            placeholder="Google Spreadsheet ID"
            className="min-w-[280px] flex-1 rounded border border-[#d1d7db] bg-white px-3 py-1.5 text-xs font-mono dark:border-[#2a3942] dark:bg-[#111b21]"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleInspectGoogleSheet()}
            className="inline-flex items-center gap-1.5 rounded bg-[#008069] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#017561] disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Read Google Sheet
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#d1d7db] bg-white px-3 py-1.5 text-xs font-medium hover:bg-[#f5f6f6] dark:border-[#2a3942] dark:bg-[#111b21]">
            <Upload className="h-3.5 w-3.5" />
            Upload .xlsx / .csv
            <input type="file" accept=".xlsx,.csv" className="hidden" onChange={handleFileUpload} />
          </label>
        </div>

        {error && (
          <div className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}
      </div>

      {inspection && (
        <div className="space-y-4 rounded-lg border border-[#e9edef] p-4 dark:border-[#222e35]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold">Source: {inspection.sourceLabel}</div>
              <div className="text-[11px] text-[#667781]">
                Select worksheet tab to map columns and preview
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {inspection.worksheets.map((ws) => (
                <button
                  key={ws.name}
                  type="button"
                  onClick={() => selectWorksheet(ws.name, inspection)}
                  className={`rounded border px-2.5 py-1 text-xs ${
                    ws.name === selectedSheetName
                      ? "border-[#008069] bg-[#e7fce3] font-medium text-[#008069] dark:bg-[#0a332c] dark:text-[#00a884]"
                      : "border-[#d1d7db] text-[#54656f] dark:border-[#2a3942]"
                  }`}
                >
                  {ws.name} ({ws.rowCount})
                </button>
              ))}
            </div>
          </div>

          {activeWorksheet && (
            <>
              {activeWorksheet.notes.length > 0 && (
                <div className="space-y-1 rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                  {activeWorksheet.notes.map((n, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{n}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-3 text-xs">
                <label className="font-medium text-[#667781]">Import Target Mode:</label>
                <select
                  value={importKind}
                  onChange={(e) =>
                    setImportKind(e.target.value as "messages" | "customers" | "timeline_supplement")
                  }
                  className="rounded border border-[#d1d7db] bg-white px-2.5 py-1 dark:border-[#2a3942] dark:bg-[#202c33]"
                >
                  <option value="messages">WhatsApp Messages History</option>
                  <option value="customers">Customer Master Profiles</option>
                  <option value="timeline_supplement">CustomerTimeline Supplemental Incoming</option>
                </select>
              </div>

              {/* Flexible Column Mapping Grid */}
              <div>
                <div className="mb-2 text-xs font-semibold">Column Mapping</div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {CRM_IMPORT_TARGET_FIELDS.map((field) => (
                    <div key={field.key} className="flex items-center gap-2 text-xs">
                      <span className="w-44 shrink-0 text-[#54656f] dark:text-[#aebac1]">
                        {field.label}
                        {field.required && <span className="text-red-500"> *</span>}
                      </span>
                      <select
                        value={columnMapping[field.key] ?? ""}
                        onChange={(e) =>
                          setColumnMapping((prev) => ({
                            ...prev,
                            [field.key]: e.target.value || null
                          }))
                        }
                        className="flex-1 rounded border border-[#d1d7db] bg-white px-2 py-1 dark:border-[#2a3942] dark:bg-[#202c33]"
                      >
                        <option value="">— Ignore / Unmapped —</option>
                        {activeWorksheet.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runImport(true)}
                  className="inline-flex items-center gap-1.5 rounded border border-[#008069] px-4 py-1.5 text-xs font-medium text-[#008069] hover:bg-[#e7fce3] dark:hover:bg-[#0a332c]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Run Dry-Run Preview
                </button>
                <button
                  type="button"
                  disabled={busy || !dryRunResult}
                  onClick={() => void runImport(false)}
                  className="inline-flex items-center gap-1.5 rounded bg-[#008069] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#017561] disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  Commit Historical Import
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {dryRunResult && (
        <div className="space-y-3 rounded-lg border border-[#e9edef] p-4 dark:border-[#222e35]">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 className="h-4 w-4 text-[#008069]" />
            Import Summary ({dryRunResult.sheetName})
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
              <div className="text-base font-semibold">{dryRunResult.totalRows}</div>
              <div className="text-[#667781]">Total Rows</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
              <div className="text-base font-semibold text-[#008069]">{dryRunResult.validRows}</div>
              <div className="text-[#667781]">Valid Rows</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
              <div className="text-base font-semibold text-amber-600">
                {dryRunResult.duplicateRows}
              </div>
              <div className="text-[#667781]">Duplicate Rows</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
              <div className="text-base font-semibold text-red-600">{dryRunResult.invalidRows}</div>
              <div className="text-[#667781]">Invalid Rows</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
              <div className="text-base font-semibold">{dryRunResult.existingCustomers}</div>
              <div className="text-[#667781]">Existing Customers</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
              <div className="text-base font-semibold">{dryRunResult.newCustomers}</div>
              <div className="text-[#667781]">New Customers</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
              <div className="text-base font-semibold">{dryRunResult.messagesToImport}</div>
              <div className="text-[#667781]">Messages to Import</div>
            </div>
            <div className="rounded bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
              <div className="text-base font-semibold">{dryRunResult.unrecoverableMediaCount}</div>
              <div className="text-[#667781]">Legacy Media Unrecovered</div>
            </div>
          </div>

          {dryRunResult.limitations.length > 0 && (
            <div className="space-y-1 rounded bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {dryRunResult.limitations.map((lim, i) => (
                <div key={i}>• {lim}</div>
              ))}
            </div>
          )}

          {dryRunResult.previewRows.length > 0 && (
            <div className="max-h-56 overflow-auto rounded border border-[#e9edef] text-xs dark:border-[#222e35]">
              <table className="w-full border-collapse text-left">
                <thead className="bg-[#f8f9fa] dark:bg-[#202c33]">
                  <tr>
                    <th className="px-2 py-1.5">Row</th>
                    <th className="px-2 py-1.5">Status</th>
                    <th className="px-2 py-1.5">Phone</th>
                    <th className="px-2 py-1.5">Direction</th>
                    <th className="px-2 py-1.5">Timestamp</th>
                    <th className="px-2 py-1.5">Preview / Note</th>
                  </tr>
                </thead>
                <tbody>
                  {dryRunResult.previewRows.slice(0, 20).map((r) => (
                    <tr key={r.rowNumber} className="border-t border-[#f0f2f5] dark:border-[#202c33]">
                      <td className="px-2 py-1">{r.rowNumber}</td>
                      <td className="px-2 py-1 font-medium">{r.status}</td>
                      <td className="px-2 py-1 font-mono">{r.phone ?? "—"}</td>
                      <td className="px-2 py-1">{r.direction ?? "—"}</td>
                      <td className="px-2 py-1">{r.timestamp?.slice(0, 19) ?? "—"}</td>
                      <td className="px-2 py-1 truncate max-w-[220px]">
                        {r.reason ?? r.messagePreview ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {jobs.length > 0 && (
        <div className="rounded-lg border border-[#e9edef] p-4 dark:border-[#222e35]">
          <div className="mb-2 text-xs font-semibold">Recent Import Jobs</div>
          <div className="space-y-1.5 text-xs">
            {jobs.slice(0, 8).map((j) => (
              <div
                key={String(j.id)}
                className="flex items-center justify-between rounded bg-[#f8f9fa] px-3 py-2 dark:bg-[#202c33]"
              >
                <span>
                  <strong>{String(j.sheetName)}</strong> ({String(j.importKind)}) —{" "}
                  {j.dryRun ? "Dry Run" : "Committed"} · {String(j.status)}
                </span>
                <span className="text-[#667781]">
                  Valid: {String(j.validRows)} · Dup: {String(j.duplicateRows)} · Imported:{" "}
                  {String(j.messagesImported)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

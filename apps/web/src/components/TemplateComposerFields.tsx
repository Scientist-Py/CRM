"use client";

import React, { useRef, useState } from "react";
import { FileText, Image as ImageIcon, Upload, Video, X } from "lucide-react";
import type { AttachmentDTO, WhatsAppTemplateDTO } from "@crm/shared";
import { apiFetch } from "@/lib/api";

export interface TemplateHeaderMediaState {
  url: string;
  attachmentId: string;
  fileName: string;
}

interface TemplateComposerFieldsProps {
  template: WhatsAppTemplateDTO;
  variables: Record<string, string>;
  onChangeVariables: (next: Record<string, string>) => void;
  headerMedia: TemplateHeaderMediaState;
  onChangeHeaderMedia: (next: TemplateHeaderMediaState) => void;
  onError?: (message: string) => void;
}

const HEADER_UPLOAD_ACCEPT: Record<string, { kind: "image" | "video" | "document"; accept: string; label: string }> = {
  IMAGE: { kind: "image", accept: "image/jpeg,image/png", label: "Header Image (JPEG/PNG)" },
  VIDEO: { kind: "video", accept: "video/mp4,video/3gpp", label: "Header Video (MP4)" },
  DOCUMENT: { kind: "document", accept: ".pdf,.doc,.docx", label: "Header Document (PDF)" }
};

/**
 * Shared form inputs and WhatsApp preview for template header media,
 * dynamic variables, footer, and buttons across ChatWindow and TemplatesView.
 */
export function TemplateComposerFields({
  template,
  variables,
  onChangeVariables,
  headerMedia,
  onChangeHeaderMedia,
  onError
}: TemplateComposerFieldsProps) {
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const headerTypeUpper = template.headerType?.toUpperCase() ?? "";
  const mediaSpec = HEADER_UPLOAD_ACCEPT[headerTypeUpper];

  const renderedBody = template.bodyText.replace(/\{\{([^}]+)\}\}/g, (_, k: string) => {
    const key = k.trim();
    return variables[key] ? variables[key] : `{{${key}}}`;
  });

  async function handleUploadHeaderFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !mediaSpec) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("kind", mediaSpec.kind);
      form.append("file", file);
      const res = await apiFetch<{ attachment: AttachmentDTO }>("/media/upload", {
        method: "POST",
        body: form
      });
      onChangeHeaderMedia({
        url: "",
        attachmentId: res.attachment.id,
        fileName: res.attachment.fileName ?? file.name
      });
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Failed to upload template header media");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="space-y-3">
      {mediaSpec && (
        <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
              Required {mediaSpec.label}
            </span>
            <input
              ref={fileRef}
              type="file"
              accept={mediaSpec.accept}
              className="hidden"
              onChange={(e) => void handleUploadHeaderFile(e)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 rounded bg-[#008069] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#017561] disabled:opacity-50"
            >
              <Upload className="h-3 w-3" />
              {uploading ? "Uploading..." : "Upload File"}
            </button>
          </div>

          {headerMedia.attachmentId ? (
            <div className="flex items-center justify-between rounded bg-white px-2.5 py-1.5 text-xs dark:bg-[#111b21]">
              <span className="truncate font-medium text-[#008069]">
                Uploaded: {headerMedia.fileName}
              </span>
              <button
                type="button"
                onClick={() => onChangeHeaderMedia({ url: "", attachmentId: "", fileName: "" })}
                className="text-[#667781] hover:text-red-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <input
              type="url"
              value={headerMedia.url}
              onChange={(e) =>
                onChangeHeaderMedia({ url: e.target.value, attachmentId: "", fileName: "" })
              }
              placeholder={`Or paste public https:// ${mediaSpec.kind} URL`}
              className="w-full rounded border border-[#d1d7db] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#111b21]"
            />
          )}
        </div>
      )}

      {template.variables.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-[#667781]">Template Variables</div>
          {template.variables.map((v) => (
            <div key={v} className="flex items-center gap-2">
              <span className="w-20 shrink-0 font-mono text-xs text-[#667781]">{`{{${v}}}`}</span>
              <input
                type="text"
                required
                value={variables[v] ?? ""}
                onChange={(e) => onChangeVariables({ ...variables, [v]: e.target.value })}
                placeholder={`Value for {{${v}}}`}
                className="flex-1 rounded border border-[#d1d7db] bg-white px-2.5 py-1.5 text-sm outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#111b21]"
              />
            </div>
          ))}
        </div>
      )}

      <div className="rounded border border-[#e9edef] bg-[#efeae2] p-3 text-xs dark:border-[#2a3942] dark:bg-[#0b141a]">
        <div className="mb-1 text-[10px] font-semibold uppercase text-[#667781]">Live Preview</div>
        <div className="rounded bg-[#d9fdd3] p-2.5 whitespace-pre-wrap text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]">
          {mediaSpec && (
            <div className="mb-2 flex items-center gap-1.5 rounded bg-black/5 px-2 py-1 text-[11px] font-medium dark:bg-white/10">
              {headerTypeUpper === "IMAGE" ? (
                <ImageIcon className="h-3.5 w-3.5" />
              ) : headerTypeUpper === "VIDEO" ? (
                <Video className="h-3.5 w-3.5" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              <span>
                {headerMedia.fileName
                  ? headerMedia.fileName
                  : headerMedia.url
                    ? headerMedia.url
                    : `Attach ${headerTypeUpper} header above`}
              </span>
            </div>
          )}
          {template.headerText && <div className="mb-1 font-semibold">{template.headerText}</div>}
          <div>{renderedBody}</div>
          {template.footerText && (
            <div className="mt-1.5 text-[11px] opacity-75">{template.footerText}</div>
          )}
          {template.buttons.length > 0 && (
            <div className="mt-2 space-y-1 border-t border-black/10 pt-1.5">
              {template.buttons.map((b, i) => (
                <div
                  key={i}
                  className="rounded bg-white/70 py-1 text-center text-[11px] font-medium text-[#008069] dark:bg-black/20 dark:text-[#00a884]"
                >
                  {b.text}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

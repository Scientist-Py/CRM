"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Forward,
  History,
  Image as ImageIcon,
  Info,
  Mic,
  MoreVertical,
  Paperclip,
  Pin,
  RefreshCw,
  Reply,
  Search,
  Send,
  Smile,
  Square,
  Star,
  Sticker,
  Video,
  X
} from "lucide-react";
import type {
  AttachmentDTO,
  ConversationSummaryDTO,
  MessageDTO,
  WhatsAppTemplateDTO
} from "@crm/shared";
import {
  API_BASE,
  apiFetch,
  formatDateDivider,
  formatPhoneClean,
  formatTimeShort,
  getInitials,
  mediaUrl
} from "@/lib/api";

interface ChatWindowProps {
  conversation: ConversationSummaryDTO | null;
  messages: MessageDTO[];
  initialUnreadCount: number;
  templates: WhatsAppTemplateDTO[];
  timezone: string;
  testMode: boolean;
  canSend: boolean;
  onRefreshMessages: () => Promise<void>;
  onUpdateConversation: (
    id: string,
    patch: Partial<{ isPinned: boolean; isMuted: boolean; isArchived: boolean; isStarred: boolean }>
  ) => Promise<void>;
  onToggleProfileDrawer: () => void;
  showProfileDrawer: boolean;
}

const EMOJI_SET = [
  "😊", "❤️", "☕", "🍕", "🥐", "🙏", "👍", "🎉",
  "✨", "🔥", "😄", "🙌", "📦", "🧾", "✅", "⏰",
  "📍", "💬", "⭐", "🌿", "🍰", "🥤", "🥪", "👋"
];

const BUILTIN_STICKERS = [
  { label: "Warm Coffee", code: "☕" },
  { label: "Thank You", code: "🙏" },
  { label: "Fresh Bake", code: "🥐" },
  { label: "Order Ready", code: "✅" }
];

function MessageStatusIcon({ status }: { status: string }) {
  if (status === "read") return <CheckCheck className="h-3.5 w-3.5 text-[#53bdeb]" />;
  if (status === "delivered") return <CheckCheck className="h-3.5 w-3.5 text-[#667781]" />;
  if (status === "sent") return <Check className="h-3.5 w-3.5 text-[#667781]" />;
  if (status === "failed") return <AlertTriangle className="h-3.5 w-3.5 text-red-500" />;
  return <Clock className="h-3.5 w-3.5 text-[#667781]" />;
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatWindow({
  conversation,
  messages,
  initialUnreadCount,
  templates,
  timezone,
  testMode,
  canSend,
  onRefreshMessages,
  onUpdateConversation,
  onToggleProfileDrawer,
  showProfileDrawer
}: ChatWindowProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<MessageDTO | null>(null);

  const [showInChatSearch, setShowInChatSearch] = useState(false);
  const [inChatSearch, setInChatSearch] = useState("");
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showStickerPopover, setShowStickerPopover] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);

  // Pending uploaded attachment preview before sending
  const [pendingAttachment, setPendingAttachment] = useState<{
    attachment: AttachmentDTO;
    kind: "image" | "video" | "audio" | "document" | "sticker";
    caption: string;
    isVoiceNote?: boolean;
  } | null>(null);
  const [uploading, setUploading] = useState(false);

  // Template send state
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateVars, setTemplateVars] = useState<Record<string, string>>({});

  // Lightbox image preview
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Voice recording
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadKindRef = useRef<"image" | "video" | "audio" | "document" | "sticker">("document");
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSendError(null);
    setReplyTo(null);
    setInChatSearch("");
    setShowInChatSearch(false);
    setShowMoreMenu(false);
  }, [conversation?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "auto" });
  }, [conversation?.id, messages.length]);

  const filteredMessages = useMemo(() => {
    if (!inChatSearch.trim()) return messages;
    const q = inChatSearch.trim().toLowerCase();
    return messages.filter(
      (m) =>
        (m.bodyText ?? "").toLowerCase().includes(q) ||
        (m.templateName ?? "").toLowerCase().includes(q) ||
        (m.billNumber ?? "").toLowerCase().includes(q)
    );
  }, [messages, inChatSearch]);

  const unreadStartIndex = useMemo(() => {
    if (!initialUnreadCount || initialUnreadCount <= 0) return -1;
    const incomingIndices: number[] = [];
    filteredMessages.forEach((m, i) => {
      if (m.direction === "incoming") incomingIndices.push(i);
    });
    if (incomingIndices.length === 0) return -1;
    const pos = Math.max(0, incomingIndices.length - initialUnreadCount);
    return incomingIndices[pos];
  }, [filteredMessages, initialUnreadCount]);

  const reactionsByTargetId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const m of messages) {
      if (m.messageType === "reaction" && m.replyToMessageId && m.bodyText) {
        const emoji = m.bodyText.replace(/^Reacted\s+/i, "").trim();
        if (emoji && emoji !== "removed reaction" && !emoji.startsWith("[Received")) {
          const arr = map.get(m.replyToMessageId) ?? [];
          arr.push(emoji);
          map.set(m.replyToMessageId, arr);
        }
      }
    }
    return map;
  }, [messages]);

  const approvedTemplates = useMemo(
    () => templates.filter((t) => t.status.toUpperCase() === "APPROVED"),
    [templates]
  );

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? approvedTemplates[0] ?? null,
    [templates, approvedTemplates, selectedTemplateId]
  );

  if (!conversation) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-[#f0f2f5] p-8 text-center dark:bg-[#222e35]">
        <div className="max-w-md space-y-3">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#d9fdd3] text-[#008069] dark:bg-[#005c4b] dark:text-[#e9edef]">
            <Send className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-medium text-[#111b21] dark:text-[#e9edef]">
            Chapter One Cafe WhatsApp Desktop
          </h2>
          <p className="text-sm text-[#667781] dark:text-[#8696a0]">
            Select a conversation from the left list, start a new chat, or import your historical
            Google Sheets records from Settings.
          </p>
        </div>
      </main>
    );
  }

  const canSendFreeform = conversation.serviceWindowOpen || testMode;
  const windowHoursLeft = conversation.serviceWindowExpiresAt
    ? Math.max(
        0,
        Math.ceil((new Date(conversation.serviceWindowExpiresAt).getTime() - Date.now()) / 3600_000)
      )
    : 0;

  async function handleSendText() {
    if (!conversation || !text.trim() || sending || !canSend) return;
    setSending(true);
    setSendError(null);
    try {
      await apiFetch("/messages/text", {
        method: "POST",
        body: JSON.stringify({
          conversationId: conversation.id,
          text: text.trim(),
          replyToMessageId: replyTo?.id
        })
      });
      setText("");
      setReplyTo(null);
      await onRefreshMessages();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSending(false);
    }
  }

  function triggerFilePicker(
    kind: "image" | "video" | "audio" | "document" | "sticker",
    accept: string
  ) {
    uploadKindRef.current = kind;
    setShowAttachMenu(false);
    if (fileInputRef.current) {
      fileInputRef.current.accept = accept;
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setSendError(null);
    try {
      const form = new FormData();
      form.append("kind", uploadKindRef.current);
      form.append("file", file);
      const res = await apiFetch<{ attachment: AttachmentDTO }>("/media/upload", {
        method: "POST",
        body: form
      });
      setPendingAttachment({
        attachment: res.attachment,
        kind: uploadKindRef.current,
        caption: ""
      });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Media upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleSendPendingMedia() {
    if (!conversation || !pendingAttachment || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await apiFetch("/messages/media", {
        method: "POST",
        body: JSON.stringify({
          conversationId: conversation.id,
          mediaKind: pendingAttachment.kind,
          attachmentId: pendingAttachment.attachment.id,
          caption: pendingAttachment.caption.trim() || undefined,
          replyToMessageId: replyTo?.id,
          isVoiceNote: pendingAttachment.isVoiceNote
        })
      });
      setPendingAttachment(null);
      setReplyTo(null);
      await onRefreshMessages();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Failed to send media");
    } finally {
      setSending(false);
    }
  }

  async function handleStartOrStopVoiceNote() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    if (typeof window === "undefined" || !navigator.mediaDevices || typeof MediaRecorder === "undefined") {
      setSendError("Voice recording is unavailable in this browser. Upload an AAC/MP3/OGG audio file instead.");
      return;
    }

    const oggSupported = MediaRecorder.isTypeSupported("audio/ogg;codecs=opus");
    const mp4Supported = MediaRecorder.isTypeSupported("audio/mp4");
    const chosenMime = oggSupported ? "audio/ogg;codecs=opus" : mp4Supported ? "audio/mp4" : "";

    if (!chosenMime) {
      setSendError(
        "Your browser does not natively encode OGG/Opus or MP4 voice notes required by Meta Cloud API. Please upload an audio file (.ogg/.mp3/.m4a) via Attachments."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType: chosenMime });
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const baseMime = chosenMime.split(";")[0];
        const ext = baseMime === "audio/mp4" ? "m4a" : "ogg";
        const blob = new Blob(chunksRef.current, { type: baseMime });
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: baseMime });
        setUploading(true);
        try {
          const form = new FormData();
          form.append("kind", "audio");
          form.append("file", file);
          const res = await apiFetch<{ attachment: AttachmentDTO }>("/media/upload", {
            method: "POST",
            body: form
          });
          setPendingAttachment({
            attachment: res.attachment,
            kind: "audio",
            caption: "",
            isVoiceNote: true
          });
        } catch (err) {
          setSendError(err instanceof Error ? err.message : "Voice upload failed");
        } finally {
          setUploading(false);
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setSendError("Microphone permission denied or unavailable.");
    }
  }

  async function handleSendTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!conversation || !selectedTemplate || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await apiFetch("/messages/template", {
        method: "POST",
        body: JSON.stringify({
          conversationId: conversation.id,
          templateId: selectedTemplate.id,
          variables: templateVars
        })
      });
      setShowTemplateModal(false);
      setTemplateVars({});
      await onRefreshMessages();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Template send failed");
    } finally {
      setSending(false);
    }
  }

  async function handleRetryMessage(msgId: string) {
    setSendError(null);
    try {
      await apiFetch(`/messages/${msgId}/retry`, { method: "POST" });
      await onRefreshMessages();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Retry failed");
    }
  }

  async function handleSendReaction(targetMessageId: string, emoji: string) {
    if (!conversation || !canSend) return;
    setSendError(null);
    try {
      await apiFetch("/messages/reaction", {
        method: "POST",
        body: JSON.stringify({
          conversationId: conversation.id,
          targetMessageId,
          emoji
        })
      });
      await onRefreshMessages();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Reaction failed");
    }
  }

  function renderRenderedTemplatePreview(): string {
    if (!selectedTemplate) return "";
    return selectedTemplate.bodyText.replace(/\{\{([^}]+)\}\}/g, (_, k: string) => {
      const key = k.trim();
      return templateVars[key] ? templateVars[key] : `{{${key}}}`;
    });
  }

  let prevDay = "";

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-[#efeae2] dark:bg-[#0b141a]">
      {/* Chat Header */}
      <header className="flex h-[59px] shrink-0 items-center justify-between border-b border-[#e9edef] bg-[#f0f2f5] px-4 dark:border-[#222e35] dark:bg-[#202c33]">
        <button
          type="button"
          onClick={onToggleProfileDrawer}
          className="flex min-w-0 items-center gap-3 text-left"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#dfe5e7] text-sm font-semibold text-[#54656f] dark:bg-[#2a3942] dark:text-[#e9edef]">
            {conversation.profileImageUrl ? (
              <img
                src={conversation.profileImageUrl}
                alt={conversation.customerName}
                className="h-10 w-10 rounded-full object-cover"
              />
            ) : (
              getInitials(conversation.customerName)
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-medium text-[#111b21] dark:text-[#e9edef]">
                {conversation.customerName}
              </h2>
              {!conversation.whatsappOptIn && (
                <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                  OPTED OUT
                </span>
              )}
            </div>
            <p className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
              {formatPhoneClean(conversation.customerPhone)} ·{" "}
              {conversation.serviceWindowOpen
                ? `24h service window open (${windowHoursLeft}h left)`
                : "24h window closed — template required"}
            </p>
          </div>
        </button>

        <div className="relative flex items-center gap-1">
          <button
            type="button"
            title="Search in conversation"
            onClick={() => setShowInChatSearch((v) => !v)}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              showInChatSearch
                ? "bg-[#d9fdd3] text-[#008069] dark:bg-[#005c4b] dark:text-[#e9edef]"
                : "text-[#54656f] hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
            }`}
          >
            <Search className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="Customer profile & notes"
            onClick={onToggleProfileDrawer}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              showProfileDrawer
                ? "bg-[#d9fdd3] text-[#008069] dark:bg-[#005c4b] dark:text-[#e9edef]"
                : "text-[#54656f] hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
            }`}
          >
            <Info className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="More options"
            onClick={() => setShowMoreMenu((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <MoreVertical className="h-4 w-4" />
          </button>

          {showMoreMenu && (
            <div className="absolute right-0 top-11 z-40 w-52 rounded-md border border-[#e9edef] bg-white py-1 shadow-lg dark:border-[#222e35] dark:bg-[#233138]">
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  void onUpdateConversation(conversation.id, { isPinned: !conversation.isPinned });
                }}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <Pin className="h-4 w-4" />
                {conversation.isPinned ? "Unpin chat" : "Pin chat"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  void onUpdateConversation(conversation.id, { isStarred: !conversation.isStarred });
                }}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <Star className="h-4 w-4" />
                {conversation.isStarred ? "Remove star" : "Star chat"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  void onUpdateConversation(conversation.id, { isMuted: !conversation.isMuted });
                }}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <BellOff className="h-4 w-4" />
                {conversation.isMuted ? "Unmute notifications" : "Mute notifications"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  void onUpdateConversation(conversation.id, { isArchived: !conversation.isArchived });
                }}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <Archive className="h-4 w-4" />
                {conversation.isArchived ? "Unarchive chat" : "Archive chat"}
              </button>
              <div className="my-1 border-t border-[#e9edef] dark:border-[#2a3942]" />
              <a
                href={`${API_BASE}/api/conversations/${conversation.id}/export?format=csv`}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <Download className="h-4 w-4" />
                Export Chat (CSV)
              </a>
              <a
                href={`${API_BASE}/api/conversations/${conversation.id}/export?format=json`}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <Download className="h-4 w-4" />
                Export Chat (JSON)
              </a>
            </div>
          )}
        </div>
      </header>

      {/* In-Chat Search Bar */}
      {showInChatSearch && (
        <div className="flex items-center gap-2 border-b border-[#e9edef] bg-white px-4 py-2 dark:border-[#222e35] dark:bg-[#111b21]">
          <Search className="h-4 w-4 text-[#667781]" />
          <input
            type="text"
            value={inChatSearch}
            onChange={(e) => setInChatSearch(e.target.value)}
            placeholder="Search messages inside this conversation..."
            autoFocus
            className="flex-1 bg-transparent text-sm outline-none"
          />
          <span className="text-xs text-[#667781]">
            {filteredMessages.length} match(es)
          </span>
          <button
            type="button"
            onClick={() => {
              setInChatSearch("");
              setShowInChatSearch(false);
            }}
            className="text-[#667781] hover:text-[#111b21]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Messages Timeline */}
      <div className="chat-wallpaper-light flex-1 space-y-2 overflow-y-auto px-4 py-4 md:px-10">
        {filteredMessages.length === 0 ? (
          <div className="mx-auto my-8 max-w-sm rounded-lg bg-white/90 px-4 py-3 text-center text-xs text-[#667781] shadow-sm dark:bg-[#202c33] dark:text-[#8696a0]">
            No messages in this view yet. Send a message or approved template below.
          </div>
        ) : (
          filteredMessages.map((msg, idx) => {
            const dayLabel = formatDateDivider(msg.originalTimestamp, timezone);
            const showDateSep = dayLabel !== prevDay;
            prevDay = dayLabel;

            const isOutgoing = msg.direction === "outgoing";
            const showUnreadSep = idx === unreadStartIndex;

            return (
              <React.Fragment key={msg.id}>
                {showDateSep && (
                  <div className="my-3 flex justify-center">
                    <span className="rounded-lg bg-white/95 px-3 py-1 text-[11px] font-medium text-[#54656f] shadow-xs dark:bg-[#182229] dark:text-[#8696a0]">
                      {dayLabel}
                    </span>
                  </div>
                )}

                {showUnreadSep && (
                  <div className="my-3 flex items-center justify-center">
                    <span className="rounded-full bg-[#ffffff] px-4 py-1 text-[11px] font-semibold text-[#008069] shadow-xs dark:bg-[#182229] dark:text-[#00a884]">
                      {initialUnreadCount} unread message{initialUnreadCount > 1 ? "s" : ""}
                    </span>
                  </div>
                )}

                <div className={`group flex ${isOutgoing ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`relative max-w-[78%] rounded-lg px-3 py-2 text-[14px] shadow-xs md:max-w-[65%] ${
                      isOutgoing
                        ? "rounded-tr-none bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]"
                        : "rounded-tl-none bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]"
                    }`}
                  >
                    {/* Hover Actions: Reply + Quick Emoji Reactions */}
                    {canSend && (
                      <div
                        className={`absolute top-1 hidden items-center gap-0.5 rounded-full border border-[#e9edef] bg-white/95 px-1 py-0.5 shadow group-hover:flex dark:border-[#2a3942] dark:bg-[#111b21] ${
                          isOutgoing ? "right-full mr-1.5" : "left-full ml-1.5"
                        }`}
                      >
                        <button
                          type="button"
                          title="Reply to message"
                          onClick={() => setReplyTo(msg)}
                          className="flex h-6 w-6 items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f5] dark:text-[#aebac1] dark:hover:bg-[#202c33]"
                        >
                          <Reply className="h-3.5 w-3.5" />
                        </button>
                        {msg.whatsappMessageId &&
                          canSendFreeform &&
                          ["👍", "❤️", "😂", "🙏", "☕"].map((em) => (
                            <button
                              key={em}
                              type="button"
                              title={`React with ${em}`}
                              onClick={() => void handleSendReaction(msg.id, em)}
                              className="flex h-6 w-6 items-center justify-center rounded-full text-xs hover:bg-[#f0f2f5] dark:hover:bg-[#202c33]"
                            >
                              {em}
                            </button>
                          ))}
                      </div>
                    )}

                    {/* Forwarded / Historical / Template / Staff Meta Tags */}
                    {(msg.isForwarded || msg.isHistorical || msg.templateName) && (
                      <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[#667781] dark:text-[#8696a0]">
                        {msg.isForwarded && (
                          <span className="inline-flex items-center gap-0.5 italic">
                            <Forward className="h-3 w-3" />
                            {msg.frequentlyForwarded ? "Forwarded many times" : "Forwarded"}
                          </span>
                        )}
                        {msg.templateName && (
                          <span className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[10px] dark:bg-white/10">
                            Template: {msg.templateName}
                          </span>
                        )}
                        {msg.isHistorical && (
                          <span
                            title="Imported from historical Google Sheets archive"
                            className="inline-flex items-center gap-0.5 rounded bg-black/5 px-1.5 py-0.5 text-[10px] dark:bg-white/10"
                          >
                            <History className="h-2.5 w-2.5" />
                            Historical record
                          </span>
                        )}
                      </div>
                    )}

                    {/* Reply-to quote block */}
                    {msg.replyToSnippet && (
                      <div className="mb-1.5 rounded border-l-4 border-[#008069] bg-black/5 px-2.5 py-1.5 text-xs dark:bg-black/25">
                        <div className="font-semibold text-[#008069] dark:text-[#00a884]">
                          {msg.replyToSnippet.direction === "outgoing"
                            ? "Chapter One Cafe"
                            : conversation.customerName}
                        </div>
                        <div className="truncate text-[#54656f] dark:text-[#8696a0]">
                          {msg.replyToSnippet.bodyText || `[${msg.replyToSnippet.messageType}]`}
                        </div>
                      </div>
                    )}

                    {/* Attachments */}
                    {msg.attachments.map((att) => (
                      <div key={att.id} className="mb-1.5">
                        {att.downloadStatus === "stored" ? (
                          att.kind === "image" || att.kind === "sticker" ? (
                            <button
                              type="button"
                              onClick={() => setLightboxUrl(mediaUrl(att.id))}
                              className="block overflow-hidden rounded border border-black/10"
                            >
                              <img
                                src={mediaUrl(att.id)}
                                alt={att.fileName ?? "WhatsApp image"}
                                className={
                                  att.kind === "sticker"
                                    ? "h-32 w-32 object-contain"
                                    : "max-h-64 max-w-full object-contain"
                                }
                              />
                            </button>
                          ) : att.kind === "video" ? (
                            <video
                              controls
                              src={mediaUrl(att.id)}
                              className="max-h-64 w-full rounded"
                            />
                          ) : att.kind === "audio" || att.kind === "voice" ? (
                            <audio controls src={mediaUrl(att.id)} className="w-64" />
                          ) : (
                            <a
                              href={mediaUrl(att.id)}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center gap-2.5 rounded border border-black/10 bg-black/5 px-3 py-2 text-xs hover:bg-black/10 dark:bg-white/5"
                            >
                              <FileText className="h-5 w-5 shrink-0 text-[#008069]" />
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-medium">
                                  {att.fileName || "Document"}
                                </div>
                                <div className="text-[10px] text-[#667781]">
                                  {att.mimeType} {att.fileSize ? `· ${formatBytes(att.fileSize)}` : ""}
                                </div>
                              </div>
                              <Download className="h-4 w-4 shrink-0" />
                            </a>
                          )
                        ) : (
                          <div className="flex items-start gap-2 rounded border border-amber-300/60 bg-amber-50/80 px-2.5 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                            <FileText className="mt-0.5 h-4 w-4 shrink-0" />
                            <div>
                              <div className="font-medium">
                                {att.fileName || `${att.kind} (${att.mimeType ?? "media"})`} —{" "}
                                {att.downloadStatus === "legacy_unrecovered"
                                  ? "Legacy Media Unavailable"
                                  : "Media Unavailable / Expired"}
                              </div>
                              {att.metaMediaId && (
                                <div className="font-mono text-[10px] opacity-80">
                                  Meta Media ID: {att.metaMediaId}
                                </div>
                              )}
                              {att.errorMessage && (
                                <div className="mt-0.5 text-[10px] opacity-80">
                                  {att.errorMessage}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}

                    {/* Body Text */}
                    {msg.bodyText && (
                      <div className="whitespace-pre-wrap break-words leading-relaxed">
                        {msg.bodyText}
                      </div>
                    )}
                    {msg.isHistorical &&
                      msg.messageType === "reaction" &&
                      msg.bodyText === "[Received reaction message]" && (
                        <div className="mt-1 text-[11px] italic text-[#667781] dark:text-[#8696a0]">
                          Legacy Google Sheet did not record the emoji or reacted message (new live
                          reactions display the exact emoji).
                        </div>
                      )}

                    {/* Attached Reaction Pills on Target Message */}
                    {(reactionsByTargetId.get(msg.id)?.length ?? 0) > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {reactionsByTargetId.get(msg.id)!.map((em, rIdx) => (
                          <span
                            key={rIdx}
                            className="inline-flex items-center rounded-full border border-[#e9edef] bg-white px-1.5 py-0.5 text-xs shadow-2xs dark:border-[#2a3942] dark:bg-[#111b21]"
                          >
                            {em}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Failure details + Retry */}
                    {msg.status === "failed" && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 rounded bg-red-50 px-2 py-1 text-[11px] text-red-700 dark:bg-red-950/50 dark:text-red-300">
                        <span>
                          Failed{msg.failureCode ? ` (${msg.failureCode})` : ""}:{" "}
                          {msg.failureReason || "Delivery failed (no reason recorded)"}
                        </span>
                        {isOutgoing && canSend && !msg.isHistorical && (
                          <button
                            type="button"
                            onClick={() => void handleRetryMessage(msg.id)}
                            className="inline-flex shrink-0 items-center gap-1 rounded bg-red-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-700"
                          >
                            <RefreshCw className="h-3 w-3" /> Retry
                          </button>
                        )}
                      </div>
                    )}

                    {/* Timestamp & Status Footer */}
                    <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-[#667781] dark:text-[#8696a0]">
                      {msg.billNumber && <span>Bill #{msg.billNumber}</span>}
                      {msg.staffName && isOutgoing && <span>· {msg.staffName}</span>}
                      <span>{formatTimeShort(msg.originalTimestamp, timezone)}</span>
                      {isOutgoing && <MessageStatusIcon status={msg.status} />}
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Error Banner */}
      {sendError && (
        <div className="flex items-center justify-between border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          <span>{sendError}</span>
          <button type="button" onClick={() => setSendError(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Closed 24h Window Banner */}
      {!conversation.serviceWindowOpen && (
        <div className="flex items-center justify-between border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          <span>
            {canSendFreeform
              ? "24h Meta window appears closed locally. Live WhatsApp text will only deliver if this phone messaged your cafe number in the last 24h; otherwise use an Approved Template (e.g. hello_world)."
              : "Meta 24-hour customer service window is closed. Free-form messages cannot be sent until the customer replies; send an approved template instead."}
          </span>
          <button
            type="button"
            onClick={() => setShowTemplateModal(true)}
            className="ml-3 shrink-0 rounded bg-[#008069] px-3 py-1 font-medium text-white hover:bg-[#017561]"
          >
            Send Template
          </button>
        </div>
      )}

      {/* Reply Quote Bar */}
      {replyTo && (
        <div className="flex items-center justify-between border-t border-[#e9edef] bg-[#f0f2f5] px-4 py-2 dark:border-[#222e35] dark:bg-[#202c33]">
          <div className="min-w-0 border-l-4 border-[#008069] pl-3 text-xs">
            <div className="font-semibold text-[#008069]">
              Replying to{" "}
              {replyTo.direction === "outgoing" ? "Chapter One Cafe" : conversation.customerName}
            </div>
            <div className="truncate text-[#667781] dark:text-[#8696a0]">
              {replyTo.bodyText || `[${replyTo.messageType}]`}
            </div>
          </div>
          <button type="button" onClick={() => setReplyTo(null)} className="text-[#667781]">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Composer */}
      <footer className="relative flex items-end gap-2 border-t border-[#e9edef] bg-[#f0f2f5] px-3 py-2.5 dark:border-[#222e35] dark:bg-[#202c33]">
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => void handleFileSelected(e)}
        />

        {/* Emoji Picker Button */}
        <div className="relative">
          <button
            type="button"
            title="Emoji"
            disabled={!canSend || !canSendFreeform}
            onClick={() => {
              setShowEmojiPicker((v) => !v);
              setShowAttachMenu(false);
              setShowStickerPopover(false);
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] hover:bg-[#e4e6e9] disabled:opacity-40 dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <Smile className="h-5 w-5" />
          </button>
          {showEmojiPicker && (
            <div className="absolute bottom-12 left-0 z-40 grid w-60 grid-cols-6 gap-1 rounded-lg border border-[#e9edef] bg-white p-2 shadow-lg dark:border-[#222e35] dark:bg-[#233138]">
              {EMOJI_SET.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setText((t) => t + em);
                    setShowEmojiPicker(false);
                  }}
                  className="rounded p-1.5 text-lg hover:bg-[#f0f2f5] dark:hover:bg-[#182229]"
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Attachment Menu Button */}
        <div className="relative">
          <button
            type="button"
            title="Attach media"
            disabled={!canSend || !canSendFreeform || uploading}
            onClick={() => {
              setShowAttachMenu((v) => !v);
              setShowEmojiPicker(false);
              setShowStickerPopover(false);
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] hover:bg-[#e4e6e9] disabled:opacity-40 dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <Paperclip className="h-5 w-5" />
          </button>

          {showAttachMenu && (
            <div className="absolute bottom-12 left-0 z-40 w-52 rounded-lg border border-[#e9edef] bg-white py-1.5 shadow-lg dark:border-[#222e35] dark:bg-[#233138]">
              <button
                type="button"
                onClick={() => triggerFilePicker("image", "image/jpeg,image/png")}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <ImageIcon className="h-4 w-4 text-emerald-600" />
                Image (JPEG / PNG)
              </button>
              <button
                type="button"
                onClick={() => triggerFilePicker("video", "video/mp4,video/3gpp")}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <Video className="h-4 w-4 text-purple-600" />
                Video (MP4 / 3GPP)
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerFilePicker(
                    "document",
                    ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"
                  )
                }
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <FileText className="h-4 w-4 text-sky-600" />
                Document / PDF
              </button>
              <button
                type="button"
                onClick={() => triggerFilePicker("sticker", "image/webp")}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <Sticker className="h-4 w-4 text-amber-600" />
                Sticker (WebP)
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerFilePicker(
                    "audio",
                    "audio/ogg,audio/mpeg,audio/mp4,audio/aac,audio/amr"
                  )
                }
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
              >
                <Mic className="h-4 w-4 text-teal-600" />
                Audio File (OGG/MP3/M4A)
              </button>
            </div>
          )}
        </div>

        {/* Sticker Quick Picker */}
        <div className="relative">
          <button
            type="button"
            title="Stickers"
            disabled={!canSend || !canSendFreeform}
            onClick={() => {
              setShowStickerPopover((v) => !v);
              setShowAttachMenu(false);
              setShowEmojiPicker(false);
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] hover:bg-[#e4e6e9] disabled:opacity-40 dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <Sticker className="h-5 w-5" />
          </button>
          {showStickerPopover && (
            <div className="absolute bottom-12 left-0 z-40 w-60 rounded-lg border border-[#e9edef] bg-white p-3 text-xs shadow-lg dark:border-[#222e35] dark:bg-[#233138]">
              <div className="mb-2 font-medium text-[#111b21] dark:text-[#e9edef]">
                WhatsApp Stickers (WebP)
              </div>
              <p className="mb-2 text-[11px] text-[#667781] dark:text-[#8696a0]">
                Meta requires 512x512 WebP files for WhatsApp sticker messages. Upload a `.webp`
                sticker or insert quick cafe reaction:
              </p>
              <div className="mb-2 grid grid-cols-4 gap-1">
                {BUILTIN_STICKERS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    title={s.label}
                    onClick={() => {
                      setText((t) => (t ? `${t} ${s.code}` : s.code));
                      setShowStickerPopover(false);
                    }}
                    className="rounded border border-[#e9edef] p-1.5 text-lg hover:bg-[#f5f6f6] dark:border-[#2a3942]"
                  >
                    {s.code}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => triggerFilePicker("sticker", "image/webp")}
                className="w-full rounded bg-[#008069] px-3 py-1.5 font-medium text-white hover:bg-[#017561]"
              >
                Upload .webp Sticker
              </button>
            </div>
          )}
        </div>

        {/* Template Message Button */}
        <button
          type="button"
          title="Send Approved WhatsApp Template"
          disabled={!canSend}
          onClick={() => setShowTemplateModal(true)}
          className="flex h-10 shrink-0 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-[#008069] shadow-xs hover:bg-[#f5f6f6] disabled:opacity-40 dark:bg-[#2a3942] dark:text-[#00a884]"
        >
          <FileText className="h-4 w-4" />
          <span className="hidden sm:inline">Template</span>
        </button>

        {/* Text Input */}
        <textarea
          rows={1}
          value={text}
          disabled={!canSend || !canSendFreeform || sending}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void handleSendText();
            }
          }}
          placeholder={
            !canSend
              ? "Read-only permission"
              : canSendFreeform
                ? "Type a message (Enter to send, Shift+Enter for new line)"
                : "24h window closed — use Template"
          }
          className="max-h-32 min-h-[40px] flex-1 resize-none rounded-lg bg-white px-3.5 py-2.5 text-sm text-[#111b21] outline-none placeholder:text-[#667781] disabled:opacity-50 dark:bg-[#2a3942] dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
        />

        {/* Voice Note or Send Button */}
        {text.trim() ? (
          <button
            type="button"
            title="Send message"
            disabled={sending || !canSend || !canSendFreeform}
            onClick={() => void handleSendText()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white transition hover:bg-[#017561] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            title={recording ? "Stop voice recording" : "Record voice note"}
            disabled={!canSend || !canSendFreeform || uploading}
            onClick={() => void handleStartOrStopVoiceNote()}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 ${
              recording
                ? "bg-red-600 text-white"
                : "text-[#54656f] hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
            }`}
          >
            {recording ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
          </button>
        )}
      </footer>

      {/* Pending Media Preview Modal */}
      {pendingAttachment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl dark:bg-[#202c33]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                Preview {pendingAttachment.isVoiceNote ? "Voice Note" : pendingAttachment.kind}
              </h3>
              <button
                type="button"
                onClick={() => setPendingAttachment(null)}
                className="text-[#667781]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 flex max-h-64 items-center justify-center overflow-hidden rounded bg-[#f0f2f5] p-3 dark:bg-[#111b21]">
              {pendingAttachment.kind === "image" || pendingAttachment.kind === "sticker" ? (
                <img
                  src={mediaUrl(pendingAttachment.attachment.id)}
                  alt="Preview"
                  className="max-h-56 object-contain"
                />
              ) : pendingAttachment.kind === "video" ? (
                <video
                  controls
                  src={mediaUrl(pendingAttachment.attachment.id)}
                  className="max-h-56 w-full"
                />
              ) : pendingAttachment.kind === "audio" ? (
                <audio controls src={mediaUrl(pendingAttachment.attachment.id)} className="w-full" />
              ) : (
                <div className="text-center text-xs">
                  <FileText className="mx-auto mb-1 h-8 w-8 text-[#008069]" />
                  <div className="font-medium">{pendingAttachment.attachment.fileName}</div>
                  <div className="text-[#667781]">
                    {formatBytes(pendingAttachment.attachment.fileSize)}
                  </div>
                </div>
              )}
            </div>

            {["image", "video", "document"].includes(pendingAttachment.kind) && (
              <input
                type="text"
                value={pendingAttachment.caption}
                onChange={(e) =>
                  setPendingAttachment((p) => (p ? { ...p, caption: e.target.value } : null))
                }
                placeholder="Add a caption (optional)..."
                className="mb-4 w-full rounded border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#111b21]"
              />
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingAttachment(null)}
                className="rounded px-3 py-1.5 text-xs font-medium text-[#667781] hover:bg-[#f0f2f5]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSendPendingMedia()}
                className="inline-flex items-center gap-1.5 rounded bg-[#008069] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#017561]"
              >
                <Send className="h-3.5 w-3.5" />
                {sending ? "Sending..." : "Send"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Template Picker Modal */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl dark:bg-[#202c33]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold">Send Approved WhatsApp Template</h3>
              <button type="button" onClick={() => setShowTemplateModal(false)}>
                <X className="h-4 w-4 text-[#667781]" />
              </button>
            </div>

            {approvedTemplates.length === 0 ? (
              <div className="rounded border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                No Meta-approved templates synced yet. Open the <strong>Templates</strong> tab and
                click <strong>Sync from Meta</strong> after configuring your WABA ID and Access
                Token.
              </div>
            ) : (
              <form onSubmit={handleSendTemplate} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#667781]">
                    Select Approved Template
                  </label>
                  <select
                    value={selectedTemplate?.id ?? ""}
                    onChange={(e) => {
                      setSelectedTemplateId(e.target.value);
                      setTemplateVars({});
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

                {selectedTemplate && selectedTemplate.variables.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[#667781]">Template Variables</div>
                    {selectedTemplate.variables.map((v) => (
                      <div key={v} className="flex items-center gap-2">
                        <span className="w-20 shrink-0 font-mono text-xs text-[#667781]">
                          {`{{${v}}}`}
                        </span>
                        <input
                          type="text"
                          required
                          value={templateVars[v] ?? ""}
                          onChange={(e) =>
                            setTemplateVars((prev) => ({ ...prev, [v]: e.target.value }))
                          }
                          placeholder={`Value for {{${v}}}`}
                          className="flex-1 rounded border border-[#d1d7db] bg-white px-2.5 py-1.5 text-sm outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#111b21]"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {selectedTemplate && (
                  <div className="rounded border border-[#e9edef] bg-[#efeae2] p-3 text-xs dark:border-[#2a3942] dark:bg-[#0b141a]">
                    <div className="mb-1 text-[10px] font-semibold uppercase text-[#667781]">
                      Live Preview
                    </div>
                    <div className="rounded bg-[#d9fdd3] p-2.5 whitespace-pre-wrap text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]">
                      {selectedTemplate.headerText && (
                        <div className="mb-1 font-semibold">{selectedTemplate.headerText}</div>
                      )}
                      {renderRenderedTemplatePreview()}
                      {selectedTemplate.footerText && (
                        <div className="mt-1.5 text-[11px] opacity-75">
                          {selectedTemplate.footerText}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowTemplateModal(false)}
                    className="rounded px-3 py-1.5 text-xs font-medium text-[#667781] hover:bg-[#f0f2f5]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={sending}
                    className="rounded bg-[#008069] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#017561]"
                  >
                    {sending ? "Sending..." : "Send Template"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Lightbox Image Modal */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
        >
          <img src={lightboxUrl} alt="Full preview" className="max-h-full max-w-full rounded" />
        </div>
      )}
    </main>
  );
}

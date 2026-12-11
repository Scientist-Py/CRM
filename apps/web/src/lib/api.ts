export function getApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");
  if (typeof window !== "undefined") {
    if (!configured || configured.includes("localhost") || configured.includes("127.0.0.1")) {
      return `${window.location.protocol}//${window.location.hostname}:4000`;
    }
  }
  return configured || "http://localhost:4000";
}

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:4000";

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

function extractApiErrorMessage(json: Record<string, unknown>, status: number): string {
  if (typeof json.error === "string" && json.error.trim()) {
    return json.error;
  }
  if (json.error && typeof json.error === "object") {
    const errObj = json.error as {
      message?: unknown;
      formErrors?: unknown[];
      fieldErrors?: Record<string, unknown[]>;
    };
    if (typeof errObj.message === "string" && errObj.message.trim()) {
      return errObj.message;
    }
    const flatErrors = [
      ...(Array.isArray(errObj.formErrors) ? errObj.formErrors : []),
      ...(errObj.fieldErrors ? Object.values(errObj.fieldErrors).flat() : [])
    ]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    if (flatErrors.length > 0) {
      return flatErrors.join("; ");
    }
    return JSON.stringify(json.error);
  }
  if (typeof json.message === "string" && json.message.trim()) {
    return json.message;
  }
  if (json.message && typeof json.message === "object") {
    const msgObj = json.message as { failureReason?: unknown; bodyText?: unknown };
    if (typeof msgObj.failureReason === "string" && msgObj.failureReason.trim()) {
      return msgObj.failureReason;
    }
  }
  return `Request failed (${status})`;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined)
  };
  if (!isFormData && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${getApiBase()}/api${path}`, {
    ...options,
    headers,
    credentials: "include"
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { message: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(extractApiErrorMessage(json, res.status), res.status);
  }

  return json as T;
}

export function mediaUrl(attachmentId: string): string {
  return `${getApiBase()}/api/media/${attachmentId}`;
}

export function formatTimeShort(iso: string | null, timeZone = "Asia/Kolkata"): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone
  });
}

export function formatDateDivider(iso: string, timeZone = "Asia/Kolkata"): string {
  const d = new Date(iso);
  const now = new Date();
  const fmt = (dt: Date) =>
    dt.toLocaleDateString("en-CA", { timeZone }); // YYYY-MM-DD
  const targetDay = fmt(d);
  const today = fmt(now);
  const yesterday = fmt(new Date(now.getTime() - 86400_000));

  if (targetDay === today) return "Today";
  if (targetDay === yesterday) return "Yesterday";
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone
  });
}

export function formatPhoneClean(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("91") && digits.length === 12) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits || phone}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

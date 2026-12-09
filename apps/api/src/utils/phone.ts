/**
 * Canonical phone number normalizer for Chapter One Cafe CRM.
 * Handles quirks discovered in the Meta Google Sheet & legacy Apps Script:
 * - Numeric float strings from Excel/Sheets ("8923119603.0" -> "918923119603")
 * - Leading zero local Indian numbers ("07302424886" -> "917302424886")
 * - 10-digit Indian mobile numbers ("8923119603" -> "918923119603")
 * - Already country-prefixed numbers ("919758781006", "18882081967", "+91 80768-33488")
 */
export function normalizePhone(input: unknown): string {
  if (input === null || input === undefined) return "";

  let raw: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return "";
    raw = Math.trunc(input).toString();
  } else {
    raw = String(input).trim();
  }

  if (!raw) return "";

  // Handle spreadsheet float formatting like "8923119603.0"
  if (/^\d+\.0+$/.test(raw)) {
    raw = raw.split(".")[0];
  }

  // Handle scientific notation exported from Excel/Sheets if small enough
  if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(raw)) {
    const num = Number(raw);
    if (Number.isFinite(num)) {
      raw = Math.round(num).toString();
    }
  }

  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";

  // Strip international 00 prefix (e.g. 0091...)
  if (digits.startsWith("00") && digits.length > 10) {
    digits = digits.slice(2);
  }

  // Strip domestic trunk 0 prefix for 11-digit Indian numbers (fixes crm_07302424886 bug)
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  // Default 10-digit numbers to India (+91) matching Chapter One Cafe locale
  if (digits.length === 10) {
    digits = `91${digits}`;
  }

  if (digits.length < 7 || digits.length > 15) {
    return "";
  }

  return digits;
}

export function formatPhoneDisplay(phone: string): string {
  const digits = normalizePhone(phone);
  if (!digits) return phone;
  if (digits.startsWith("91") && digits.length === 12) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

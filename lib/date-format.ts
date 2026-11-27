/**
 * Centralized Date & Time Formatting Utilities
 *
 * Client-safe helpers (no server/DB imports) for formatting dates and timestamps
 * using each hospital's configured IANA timezone.
 *
 * - Date-time values: "27 Nov 2026, 03:40 PM"
 * - Date-only values: "27 Nov 2026" (no timezone shift)
 * - Empty / invalid values: "—"
 */

export const DEFAULT_HOSPITAL_TIMEZONE = "Asia/Kolkata";

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

export function isDateOnlyString(value: unknown): value is string {
  return typeof value === "string" && DATE_ONLY_RE.test(value.trim());
}

export function isTimestampString(value: unknown): value is string {
  return typeof value === "string" && ISO_TIMESTAMP_RE.test(value.trim());
}

function parseDateValue(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats a date-only value (e.g. "2026-11-27" or Date) as "27 Nov 2026"
 * without applying timezone conversion to YYYY-MM-DD strings.
 */
export function formatDateOnly(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";

  if (typeof value === "string") {
    const trimmed = value.trim();
    const match = DATE_ONLY_RE.exec(trimmed);
    if (match) {
      const year = Number(match[1]);
      const monthIdx = Number(match[2]) - 1;
      const day = match[3];
      const month = MONTHS_SHORT[monthIdx];
      if (month && year > 0) {
        return `${day} ${month} ${year}`;
      }
    }
  }

  const d = parseDateValue(value);
  if (!d) return "—";

  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

/**
 * Splits a timestamp into `{ date: "27 Nov 2026", time: "03:40 PM" }`
 * in the specified IANA timezone.
 */
export function splitDateTimeParts(
  value: unknown,
  timezone: string = DEFAULT_HOSPITAL_TIMEZONE,
): { date: string; time: string } | null {
  const d = parseDateValue(value);
  if (!d) return null;

  const tz = timezone || DEFAULT_HOSPITAL_TIMEZONE;

  try {
    const date = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);

    const time = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(d);

    return { date, time };
  } catch {
    const date = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);

    const time = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(d);

    return { date, time };
  }
}

/**
 * Formats a timestamp in the hospital's IANA timezone as "27 Nov 2026, 03:40 PM".
 * Returns "—" for empty or invalid values.
 */
export function formatDateTime(
  value: unknown,
  timezone: string = DEFAULT_HOSPITAL_TIMEZONE,
): string {
  const parts = splitDateTimeParts(value, timezone);
  if (!parts) return "—";
  return `${parts.date}, ${parts.time}`;
}

/**
 * Formats a time-only portion in the hospital's IANA timezone as "03:40 PM".
 */
export function formatTimeOnly(
  value: unknown,
  timezone: string = DEFAULT_HOSPITAL_TIMEZONE,
): string {
  const parts = splitDateTimeParts(value, timezone);
  if (!parts) return "—";
  return parts.time;
}

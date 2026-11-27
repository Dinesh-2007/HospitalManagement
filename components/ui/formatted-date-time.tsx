"use client";

import { useHospitalTimezone } from "@/components/context/HospitalTimezoneContext";
import {
  formatDateOnly,
  formatDateTime,
  isDateOnlyString,
  splitDateTimeParts,
} from "@/lib/date-format";

type FormattedDateTimeProps = {
  value: unknown;
  /**
   * - "datetime": "27 Nov 2026, 03:40 PM" (or 2-line when `multiline` is true)
   * - "date": "27 Nov 2026" (no timezone conversion)
   * - "auto": uses "date" for YYYY-MM-DD strings and "datetime" otherwise
   */
  mode?: "datetime" | "date" | "auto";
  /**
   * When true (ideal for table cells), renders the date on the first line
   * and the time on the second line.
   */
  multiline?: boolean;
  timezone?: string;
  className?: string;
};

export function FormattedDateTime({
  value,
  mode = "auto",
  multiline = false,
  timezone: timezoneProp,
  className = "",
}: FormattedDateTimeProps) {
  const { timezone: ctxTimezone } = useHospitalTimezone();
  const tz = timezoneProp || ctxTimezone;

  if (value === null || value === undefined || value === "") {
    return <span className={className}>—</span>;
  }

  const resolvedMode =
    mode === "auto" ? (isDateOnlyString(value) ? "date" : "datetime") : mode;

  if (resolvedMode === "date") {
    return <span className={className}>{formatDateOnly(value)}</span>;
  }

  if (multiline) {
    const parts = splitDateTimeParts(value, tz);
    if (!parts) {
      return <span className={className}>—</span>;
    }
    return (
      <div className={`leading-tight whitespace-nowrap ${className}`}>
        <div>{parts.date}</div>
        <div className="text-xs text-gray-500 dark:text-gray-400">{parts.time}</div>
      </div>
    );
  }

  return <span className={className}>{formatDateTime(value, tz)}</span>;
}

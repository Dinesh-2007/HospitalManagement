/**
 * Pure calculation, calendar, timezone, and conflict-validation engine
 * for the Resource Management module.
 *
 * Kept framework- and DB-free so all date/overnight/overlap/coverage rules
 * can be unit tested directly and reused identically across Dashboard, Roster,
 * Leave Management, and Reports.
 */

export function parseTimeToMinutes(timeStr: string): number | null {
  const clean = timeStr.trim().slice(0, 5);
  const m = /^(\d{1,2}):(\d{2})$/.exec(clean);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

export function isOvernightShift(startTime: string, endTime: string): boolean {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === null || end === null) return false;
  return end <= start;
}

export function computeShiftDurationMinutes(
  startTime: string,
  endTime: string,
  breakMinutes = 0,
): number {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === null || end === null) return 0;
  const gross = end > start ? end - start : 24 * 60 - start + end;
  const cleanBreak = Math.max(0, Math.round(breakMinutes));
  return Math.max(0, gross - cleanBreak);
}

export function formatMinutesAsHoursLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function addDaysToIsoDate(dateStr: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return dateStr;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getDaysInMonthCount(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function getMonthCalendarDays(yearMonth: string): string[] {
  const m = /^(\d{4})-(\d{2})$/.exec(yearMonth.trim());
  if (!m) return [];
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return [];
  const days = getDaysInMonthCount(year, month);
  const out: string[] = [];
  for (let d = 1; d <= days; d += 1) {
    out.push(`${m[1]}-${m[2]}-${String(d).padStart(2, "0")}`);
  }
  return out;
}

export function getWeekCalendarDays(anchorDate: string): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(anchorDate.trim());
  if (!m) return [];
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  // Week starting Monday
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = addDaysToIsoDate(anchorDate, diffToMonday);
  return Array.from({ length: 7 }, (_, i) => addDaysToIsoDate(monday, i));
}

export function getDayOfWeekName(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return dt.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

/**
 * Resolve UTC epoch milliseconds for a local wall-clock date/time in an IANA timezone.
 */
export function localDateTimeToUtcMs(
  dateStr: string,
  timeStr: string,
  timezone: string,
): number {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const tm = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!dm || !tm) return NaN;
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);

  // Initial UTC guess
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const getParts = (ms: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(new Date(ms));
    const lookup: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== "literal") lookup[p.type] = Number(p.value);
    }
    const h = lookup.hour === 24 ? 0 : lookup.hour;
    return Date.UTC(lookup.year, lookup.month - 1, lookup.day, h, lookup.minute, lookup.second);
  };

  const renderedGuess = getParts(utcGuess);
  const offset = renderedGuess - utcGuess;
  const corrected = utcGuess - offset;
  // Second pass handles DST boundaries accurately
  const renderedCorrected = getParts(corrected);
  const offset2 = renderedCorrected - corrected;
  return utcGuess - offset2;
}

export function computeShiftUtcWindow(
  dutyDate: string,
  startTime: string,
  endTime: string,
  timezone: string,
): { startAtIso: string; endAtIso: string; startMs: number; endMs: number; isOvernight: boolean } {
  const overnight = isOvernightShift(startTime, endTime);
  const endDate = overnight ? addDaysToIsoDate(dutyDate, 1) : dutyDate;
  const startMs = localDateTimeToUtcMs(dutyDate, startTime, timezone);
  const endMs = localDateTimeToUtcMs(endDate, endTime, timezone);
  return {
    startAtIso: new Date(startMs).toISOString(),
    endAtIso: new Date(endMs).toISOString(),
    startMs,
    endMs,
    isOvernight: overnight,
  };
}

export function computeLeaveUtcWindow(
  fromDate: string,
  toDate: string,
  isPartial: boolean,
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  timezone: string,
): { startMs: number; endMs: number } {
  if (isPartial && startTime && endTime) {
    const overnight = isOvernightShift(startTime, endTime);
    const endD = overnight ? addDaysToIsoDate(toDate, 1) : toDate;
    return {
      startMs: localDateTimeToUtcMs(fromDate, startTime, timezone),
      endMs: localDateTimeToUtcMs(endD, endTime, timezone),
    };
  }
  return {
    startMs: localDateTimeToUtcMs(fromDate, "00:00", timezone),
    endMs: localDateTimeToUtcMs(addDaysToIsoDate(toDate, 1), "00:00", timezone),
  };
}

export function intervalsOverlap(
  aStartMs: number,
  aEndMs: number,
  bStartMs: number,
  bEndMs: number,
): boolean {
  if (!Number.isFinite(aStartMs) || !Number.isFinite(aEndMs) || !Number.isFinite(bStartMs) || !Number.isFinite(bEndMs)) {
    return false;
  }
  return aStartMs < bEndMs && bStartMs < aEndMs;
}

/**
 * Returns minimum gap in hours between a candidate shift window and existing shift windows.
 * Returns null if there are no adjacent non-overlapping shifts to measure against.
 */
export function minRestHoursAroundCandidate(
  existingWindows: Array<{ startMs: number; endMs: number }>,
  candidate: { startMs: number; endMs: number },
): number | null {
  let minGapHours: number | null = null;
  for (const w of existingWindows) {
    if (intervalsOverlap(w.startMs, w.endMs, candidate.startMs, candidate.endMs)) {
      return 0;
    }
    const gapBeforeMs = candidate.startMs - w.endMs;
    const gapAfterMs = w.startMs - candidate.endMs;
    const positiveGapMs = gapBeforeMs >= 0 ? gapBeforeMs : gapAfterMs >= 0 ? gapAfterMs : null;
    if (positiveGapMs !== null) {
      const gapHours = positiveGapMs / 3_600_000;
      if (minGapHours === null || gapHours < minGapHours) {
        minGapHours = gapHours;
      }
    }
  }
  return minGapHours;
}

export function isRequirementEffectiveOnDate(
  req: {
    effectiveFrom: string;
    effectiveTo: string | null;
    dayOfWeek?: string | null;
    isActive?: boolean;
  },
  targetDate: string,
): boolean {
  if (req.isActive === false) return false;
  if (targetDate < req.effectiveFrom.slice(0, 10)) return false;
  if (req.effectiveTo && targetDate > req.effectiveTo.slice(0, 10)) return false;
  const dow = String(req.dayOfWeek ?? "ALL").trim().toUpperCase();
  if (dow && dow !== "ALL") {
    const targetDow = getDayOfWeekName(targetDate).toUpperCase();
    const parts = dow.split(",").map((s) => s.trim());
    if (!parts.includes(targetDow) && !parts.includes(targetDow.slice(0, 3))) {
      return false;
    }
  }
  return true;
}

export type CoverageHealth = "satisfied" | "partial" | "shortage" | "unconfigured";

export type CoverageBucketResult = {
  required: number;
  allocated: number;
  shortage: number;
  excess: number;
  coveragePercent: number | null;
  status: CoverageHealth;
};

export function evaluateCoverageBucket(
  required: number,
  validAllocated: number,
): CoverageBucketResult {
  if (!Number.isFinite(required) || required <= 0) {
    return {
      required: 0,
      allocated: validAllocated,
      shortage: 0,
      excess: 0,
      coveragePercent: null,
      status: "unconfigured",
    };
  }
  const shortage = Math.max(0, required - validAllocated);
  const excess = Math.max(0, validAllocated - required);
  const coveragePercent = Math.round((Math.min(validAllocated, required) / required) * 100);
  const status: CoverageHealth =
    shortage === 0 ? "satisfied" : validAllocated > 0 ? "partial" : "shortage";

  return {
    required,
    allocated: validAllocated,
    shortage,
    excess,
    coveragePercent,
    status,
  };
}

export function getAccessibleContrastTextColor(hexColor: string): "#ffffff" | "#0f172a" {
  const cleaned = hexColor.trim().replace(/^#/, "");
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return "#ffffff";
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.42 ? "#0f172a" : "#ffffff";
}

export function formatMinutesAsClock(minuteOfDay: number): string {
  const wrapped = ((Math.round(minuteOfDay) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

export type ShiftCoverageWindow = {
  startMinute: number;
  endMinute: number;
  label: string;
  shiftCodes: string[];
};

export type ShiftCoverageSegment = {
  startMinute: number;
  endMinute: number;
  shiftCodes: string[];
  primaryColor: string | null;
};

export type ShiftCoverage24hSummary = {
  coveredMinutes: number;
  gapMinutes: number;
  overlapMinutes: number;
  coveragePercent: number;
  gaps: ShiftCoverageWindow[];
  overlaps: ShiftCoverageWindow[];
  segments: ShiftCoverageSegment[];
};

export function analyzeShiftCoverage24h(
  shifts: Array<{
    shiftCode: string;
    shiftName?: string;
    startTime: string;
    endTime: string;
    color?: string;
    isActive?: boolean;
  }>,
): ShiftCoverage24hSummary {
  const activeShifts = shifts.filter((s) => s.isActive !== false);
  const buckets: Array<Array<{ code: string; color: string }>> = Array.from(
    { length: 1440 },
    () => [],
  );

  for (const shift of activeShifts) {
    const start = parseTimeToMinutes(shift.startTime);
    const end = parseTimeToMinutes(shift.endTime);
    if (start === null || end === null || start === end) continue;
    const item = { code: shift.shiftCode, color: shift.color || "#0ea5e9" };
    if (end > start) {
      for (let m = start; m < end; m += 1) buckets[m].push(item);
    } else {
      for (let m = start; m < 1440; m += 1) buckets[m].push(item);
      for (let m = 0; m < end; m += 1) buckets[m].push(item);
    }
  }

  let coveredMinutes = 0;
  let gapMinutes = 0;
  let overlapMinutes = 0;
  const gaps: ShiftCoverageWindow[] = [];
  const overlaps: ShiftCoverageWindow[] = [];
  const segments: ShiftCoverageSegment[] = [];

  let curSig = "";
  let curStart = 0;
  let curCodes: string[] = [];
  let curColor: string | null = null;

  const flushSegment = (endMin: number) => {
    if (endMin <= curStart) return;
    segments.push({
      startMinute: curStart,
      endMinute: endMin,
      shiftCodes: curCodes,
      primaryColor: curColor,
    });
    const label = `${formatMinutesAsClock(curStart)} - ${formatMinutesAsClock(endMin)}`;
    if (curCodes.length === 0) {
      gaps.push({ startMinute: curStart, endMinute: endMin, label, shiftCodes: [] });
    } else if (curCodes.length > 1) {
      overlaps.push({ startMinute: curStart, endMinute: endMin, label, shiftCodes: curCodes });
    }
  };

  for (let m = 0; m < 1440; m += 1) {
    const entries = buckets[m];
    if (entries.length === 0) gapMinutes += 1;
    else {
      coveredMinutes += 1;
      if (entries.length > 1) overlapMinutes += 1;
    }
    const codes = entries.map((e) => e.code);
    const sig = codes.join("|");
    if (m === 0) {
      curSig = sig;
      curStart = 0;
      curCodes = codes;
      curColor = entries[0]?.color ?? null;
    } else if (sig !== curSig) {
      flushSegment(m);
      curSig = sig;
      curStart = m;
      curCodes = codes;
      curColor = entries[0]?.color ?? null;
    }
  }
  flushSegment(1440);

  return {
    coveredMinutes,
    gapMinutes,
    overlapMinutes,
    coveragePercent: Math.round((coveredMinutes / 1440) * 100),
    gaps,
    overlaps,
    segments,
  };
}

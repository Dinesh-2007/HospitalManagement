import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeShiftCoverage24h,
  computeLeaveUtcWindow,
  computeShiftDurationMinutes,
  computeShiftUtcWindow,
  evaluateCoverageBucket,
  getAccessibleContrastTextColor,
  getMonthCalendarDays,
  getWeekCalendarDays,
  intervalsOverlap,
  isOvernightShift,
  isRequirementEffectiveOnDate,
  minRestHoursAroundCandidate,
} from "../lib/services/resource-calculations.ts";

describe("Resource Management Calculations & Validation Engine", () => {
  it("computes same-day and overnight shift durations including break deduction", () => {
    assert.equal(isOvernightShift("06:00", "14:00"), false);
    assert.equal(computeShiftDurationMinutes("06:00", "14:00", 0), 480);
    assert.equal(computeShiftDurationMinutes("06:00", "14:00", 30), 450);

    assert.equal(isOvernightShift("22:00", "06:00"), true);
    assert.equal(computeShiftDurationMinutes("22:00", "06:00", 0), 480);
    assert.equal(computeShiftDurationMinutes("22:00", "06:00", 45), 435);
  });

  it("detects overnight crossing duty overlap across midnight in hospital timezone", () => {
    const tz = "Asia/Kolkata";
    // Monday night shift: 22:00 Mon -> 06:00 Tue
    const monNight = computeShiftUtcWindow("2026-12-07", "22:00", "06:00", tz);
    assert.equal(monNight.isOvernight, true);

    // Candidate shift Tuesday 05:00 -> 13:00 (overlaps 05:00-06:00!)
    const tueEarly = computeShiftUtcWindow("2026-12-08", "05:00", "13:00", tz);
    assert.equal(
      intervalsOverlap(monNight.startMs, monNight.endMs, tueEarly.startMs, tueEarly.endMs),
      true,
    );

    // Adjacent non-overlapping shift Tuesday 14:00 -> 22:00 (8h rest gap!)
    const tueEvening = computeShiftUtcWindow("2026-12-08", "14:00", "22:00", tz);
    assert.equal(
      intervalsOverlap(monNight.startMs, monNight.endMs, tueEvening.startMs, tueEvening.endMs),
      false,
    );
    const restGap = minRestHoursAroundCandidate([monNight], tueEvening);
    assert.equal(restGap, 8);

    // Tight turnaround Tuesday 08:00 -> 16:00 violates 8h minimum rest
    const tueMorning = computeShiftUtcWindow("2026-12-08", "08:00", "16:00", tz);
    const tightGap = minRestHoursAroundCandidate([monNight], tueMorning);
    assert.equal(tightGap, 2);
  });

  it("handles dynamic month days including leap years and Monday-start weeks", () => {
    assert.equal(getMonthCalendarDays("2024-02").length, 29); // leap year
    assert.equal(getMonthCalendarDays("2025-02").length, 28); // non-leap year
    assert.equal(getMonthCalendarDays("2026-04").length, 30);
    assert.equal(getMonthCalendarDays("2026-12").length, 31);

    const week = getWeekCalendarDays("2026-12-03"); // Thu -> Mon 2026-11-30..Sun 2026-12-06
    assert.equal(week.length, 7);
    assert.equal(week[0], "2026-11-30");
    assert.equal(week[6], "2026-12-06");
  });

  it("checks full-day and partial-day leave overlap against overnight shifts", () => {
    const tz = "Asia/Kolkata";
    const monNight = computeShiftUtcWindow("2026-12-07", "22:00", "06:00", tz);

    // Partial leave on Monday 21:00 - 23:00 overlaps Monday 22:00 night shift
    const partOverlap = computeLeaveUtcWindow("2026-12-07", "2026-12-07", true, "21:00", "23:00", tz);
    assert.equal(intervalsOverlap(monNight.startMs, monNight.endMs, partOverlap.startMs, partOverlap.endMs), true);

    // Partial leave on Monday 09:00 - 13:00 does NOT overlap Monday 22:00 night shift
    const partClear = computeLeaveUtcWindow("2026-12-07", "2026-12-07", true, "09:00", "13:00", tz);
    assert.equal(intervalsOverlap(monNight.startMs, monNight.endMs, partClear.startMs, partClear.endMs), false);

    // Full-day leave on Tuesday overlaps Monday night shift tail (00:00 - 06:00 Tue)
    const tueFull = computeLeaveUtcWindow("2026-12-08", "2026-12-08", false, null, null, tz);
    assert.equal(intervalsOverlap(monNight.startMs, monNight.endMs, tueFull.startMs, tueFull.endMs), true);
  });

  it("evaluates effective-dated staffing requirements and independent coverage buckets", () => {
    const reqRule = {
      effectiveFrom: "2026-12-01",
      effectiveTo: "2026-12-15",
      dayOfWeek: "MONDAY,WEDNESDAY,FRIDAY",
      isActive: true,
    };
    assert.equal(isRequirementEffectiveOnDate(reqRule, "2026-11-30"), false); // historical before effectiveFrom
    assert.equal(isRequirementEffectiveOnDate(reqRule, "2026-12-07"), true);  // Monday in range
    assert.equal(isRequirementEffectiveOnDate(reqRule, "2026-12-08"), false); // Tuesday excluded

    // Unconfigured requirement returns neutral unconfigured status (no fake shortage or 100%)
    const unconf = evaluateCoverageBucket(0, 3);
    assert.equal(unconf.status, "unconfigured");
    assert.equal(unconf.coveragePercent, null);
    assert.equal(unconf.shortage, 0);

    // Partial & satisfied & shortage buckets
    const partial = evaluateCoverageBucket(4, 2);
    assert.equal(partial.status, "partial");
    assert.equal(partial.shortage, 2);
    assert.equal(partial.coveragePercent, 50);

    const satisfied = evaluateCoverageBucket(3, 5);
    assert.equal(satisfied.status, "satisfied");
    assert.equal(satisfied.shortage, 0);
    assert.equal(satisfied.excess, 2);
    assert.equal(satisfied.coveragePercent, 100);
  });

  it("analyzes 24-hour active shift coverage including overnight, gaps, overlaps, and contrast text", () => {
    const full24h = analyzeShiftCoverage24h([
      { shiftCode: "M", startTime: "06:00", endTime: "14:00", isActive: true },
      { shiftCode: "E", startTime: "14:00", endTime: "22:00", isActive: true },
      { shiftCode: "N", startTime: "22:00", endTime: "06:00", isActive: true },
    ]);
    assert.equal(full24h.coveragePercent, 100);
    assert.equal(full24h.gapMinutes, 0);
    assert.equal(full24h.overlapMinutes, 0);

    const gappedAndOverlapped = analyzeShiftCoverage24h([
      { shiftCode: "M", startTime: "06:00", endTime: "15:00", isActive: true },
      { shiftCode: "E", startTime: "14:00", endTime: "22:00", isActive: true },
      { shiftCode: "OFF", startTime: "22:00", endTime: "06:00", isActive: false },
    ]);
    assert.equal(gappedAndOverlapped.overlapMinutes, 60);
    assert.equal(gappedAndOverlapped.gapMinutes, 480);
    assert.equal(gappedAndOverlapped.overlaps[0].shiftCodes.join("+"), "M+E");

    assert.equal(getAccessibleContrastTextColor("#0f172a"), "#ffffff");
    assert.equal(getAccessibleContrastTextColor("#fde047"), "#0f172a");
  });
});

"use client";

import { useState } from "react";
import Link from "next/link";
import {
  bulkAssignDutiesApi,
  copyPreviousWeekRosterApi,
  removeDutyAssignmentApi,
  saveDutyAssignmentApi,
  validateAndPublishRosterApi,
  type DepartmentOptionDto,
  type DutyAssignmentDto,
  type LeaveEntryDto,
  type RosterBulkResult,
  type RosterCopyWeekResult,
  type RosterPublishResult,
  type ShiftDto,
  type StaffResourceDto,
} from "@/lib/api";
import {
  addDaysToIsoDate,
  formatMinutesAsHoursLabel,
} from "@/lib/services/resource-calculations";

export function CellAssignmentModal({
  hname,
  encodedHname,
  staff,
  dutyDate,
  existingAssignment,
  leaveEntry,
  departments,
  shifts,
  canMutate,
  onClose,
  onSaved,
}: {
  hname: string;
  encodedHname: string;
  staff: StaffResourceDto;
  dutyDate: string;
  existingAssignment: DutyAssignmentDto | null;
  leaveEntry: LeaveEntryDto | null;
  departments: DepartmentOptionDto[];
  shifts: ShiftDto[];
  canMutate: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const eligibleDepts = departments.filter(
    (d) => d.isActive && staff.eligibleDepartmentIds.includes(d.id),
  );
  const activeShifts = shifts.filter((s) => s.isActive);

  const [entryType, setEntryType] = useState<"SHIFT" | "WEEKLY_OFF">(
    existingAssignment?.entryType ?? "SHIFT",
  );
  const [departmentId, setDepartmentId] = useState<string>(
    existingAssignment?.departmentId
      ? String(existingAssignment.departmentId)
      : eligibleDepts[0]
        ? String(eligibleDepts[0].id)
        : "",
  );
  const [shiftId, setShiftId] = useState<string>(
    existingAssignment?.shiftId
      ? String(existingAssignment.shiftId)
      : activeShifts[0]
        ? String(activeShifts[0].id)
        : "",
  );
  const [remarks, setRemarks] = useState(existingAssignment?.remarks ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const selectedShift = activeShifts.find((s) => String(s.id) === shiftId) ?? null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr("");
    try {
      await saveDutyAssignmentApi(hname, {
        assignmentId: existingAssignment?.id,
        expectedVersion: existingAssignment?.version,
        staffId: staff.id,
        dutyDate,
        entryType,
        departmentId: entryType === "SHIFT" && departmentId ? Number(departmentId) : null,
        shiftId: entryType === "SHIFT" && shiftId ? Number(shiftId) : null,
        remarks: remarks.trim() || null,
      });
      await onSaved();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save assignment.");
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!existingAssignment) return;
    setSaving(true);
    setErr("");
    try {
      await removeDutyAssignmentApi(
        hname,
        existingAssignment.id,
        remarks.trim() || "Removed from timetable",
      );
      await onSaved();
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to remove assignment.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <form
        onSubmit={handleSave}
        className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
      >
        <div className="mb-3 flex items-start justify-between border-b border-gray-100 pb-2.5 dark:border-gray-800">
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
              {staff.staffName} ({staff.staffCode})
            </h3>
            <p className="text-[11px] text-gray-500">
              {staff.categoryName} · Date: <strong>{dutyDate}</strong> · Primary: {staff.primaryDepartmentName}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-xs text-gray-500">
            Close
          </button>
        </div>

        {leaveEntry && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            Recorded Leave: <strong>{leaveEntry.leaveTypeName}</strong> ({leaveEntry.fromDate} – {leaveEntry.toDate})
            <div className="mt-1">
              <Link
                href={`/${encodedHname}/resource-management/leave-management`}
                className="font-semibold underline"
              >
                Open Leave Management →
              </Link>
            </div>
          </div>
        )}

        {err && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {err}
          </div>
        )}

        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!canMutate}
              onClick={() => setEntryType("SHIFT")}
              className={`rounded-lg border py-2 font-semibold ${
                entryType === "SHIFT"
                  ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                  : "border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300"
              }`}
            >
              Duty Shift
            </button>
            <button
              type="button"
              disabled={!canMutate}
              onClick={() => setEntryType("WEEKLY_OFF")}
              className={`rounded-lg border py-2 font-semibold ${
                entryType === "WEEKLY_OFF"
                  ? "border-slate-600 bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-white"
                  : "border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300"
              }`}
            >
              Weekly Off (OFF)
            </button>
          </div>

          {entryType === "SHIFT" && (
            <>
              <div>
                <label className="mb-1 block font-medium text-gray-700 dark:text-gray-300">
                  Allocated Department (Eligible Only)
                </label>
                {eligibleDepts.length === 0 ? (
                  <p className="rounded bg-amber-50 p-2 text-amber-700">
                    No eligible departments configured for this staff member in Staff Master.
                  </p>
                ) : (
                  <select
                    required
                    disabled={!canMutate}
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  >
                    {eligibleDepts.map((d) => (
                      <option key={d.id} value={String(d.id)}>{d.name}</option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="mb-1 block font-medium text-gray-700 dark:text-gray-300">
                  Shift
                </label>
                <select
                  required
                  disabled={!canMutate}
                  value={shiftId}
                  onChange={(e) => setShiftId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  {activeShifts.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.shiftCode} – {s.shiftName} ({s.startTime}–{s.endTime}{s.isOvernight ? " +1d" : ""})
                    </option>
                  ))}
                </select>
                {selectedShift && (
                  <div className="mt-1 text-[11px] text-gray-500">
                    Timings: {selectedShift.startTime}–{selectedShift.endTime} · Duration:{" "}
                    {formatMinutesAsHoursLabel(selectedShift.durationMinutes)}
                    {selectedShift.isOvernight ? " (Overnight shift)" : ""}
                  </div>
                )}
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block font-medium text-gray-700 dark:text-gray-300">
              Remarks / Change Reason
            </label>
            <input
              type="text"
              disabled={!canMutate}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional note..."
              className="h-9 w-full rounded-lg border border-gray-200 px-3 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
          {!leaveEntry && (
            <Link
              href={`/${encodedHname}/resource-management/leave-management?staffId=${staff.id}&fromDate=${dutyDate}`}
              className="text-[11px] font-medium text-brand-600 hover:underline"
            >
              + Enter Leave
            </Link>
          )}
          <div className="ml-auto flex gap-2">
            {existingAssignment && canMutate && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleRemove()}
                className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/40"
              >
                Remove
              </button>
            )}
            {canMutate && (
              <button
                type="submit"
                disabled={saving || (entryType === "SHIFT" && eligibleDepts.length === 0)}
                className="rounded-lg bg-brand-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
              >
                {saving ? "Saving..." : existingAssignment ? "Update Duty" : "Assign Duty"}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

export function BulkAssignModal({
  hname,
  dates,
  staff,
  departments,
  shifts,
  onClose,
  onApplied,
}: {
  hname: string;
  dates: string[];
  staff: StaffResourceDto[];
  departments: DepartmentOptionDto[];
  shifts: ShiftDto[];
  onClose: () => void;
  onApplied: () => Promise<void>;
}) {
  const activeDepts = departments.filter((d) => d.isActive);
  const activeShifts = shifts.filter((s) => s.isActive);

  const [selectedStaff, setSelectedStaff] = useState<number[]>([]);
  const [selectedDates, setSelectedDates] = useState<string[]>(dates);
  const [action, setAction] = useState<"assign_shift" | "mark_off" | "change_department" | "remove">("assign_shift");
  const [departmentId, setDepartmentId] = useState<string>(activeDepts[0] ? String(activeDepts[0].id) : "");
  const [shiftId, setShiftId] = useState<string>(activeShifts[0] ? String(activeShifts[0].id) : "");
  const [conflictRes, setConflictRes] = useState<"skip_conflicts" | "overwrite_existing">("skip_conflicts");
  const [preview, setPreview] = useState<RosterBulkResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const runBulk = async (previewOnly: boolean) => {
    setLoading(true);
    setErr("");
    try {
      const res = (await bulkAssignDutiesApi(hname, {
        staffIds: selectedStaff,
        dates: selectedDates,
        action,
        departmentId: departmentId ? Number(departmentId) : null,
        shiftId: shiftId ? Number(shiftId) : null,
        conflictResolution: conflictRes,
        previewOnly,
      })) as RosterBulkResult;
      if (previewOnly) {
        setPreview(res);
      } else {
        await onApplied();
        onClose();
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Bulk operation failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-2.5 dark:border-gray-800">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">
            Bulk Duty Assignment & Conflict Validation
          </h3>
          <button type="button" onClick={onClose} className="text-xs text-gray-500">
            Close
          </button>
        </div>

        {err && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {err}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
          <div>
            <div className="mb-1 flex items-center justify-between font-semibold">
              <span>1. Select Staff ({selectedStaff.length})</span>
              <button
                type="button"
                onClick={() =>
                  setSelectedStaff(
                    selectedStaff.length === staff.length ? [] : staff.map((s) => s.id),
                  )
                }
                className="text-brand-600 hover:underline"
              >
                {selectedStaff.length === staff.length ? "Clear All" : "Select All"}
              </button>
            </div>
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-gray-200 p-2 dark:border-gray-700">
              {staff.map((s) => (
                <label key={s.id} className="flex items-center gap-2 py-0.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedStaff.includes(s.id)}
                    onChange={() =>
                      setSelectedStaff((p) =>
                        p.includes(s.id) ? p.filter((id) => id !== s.id) : [...p, s.id],
                      )
                    }
                  />
                  <span className="font-medium text-gray-900 dark:text-white">{s.staffName}</span>
                  <span className="text-[11px] text-gray-400">({s.categoryName})</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between font-semibold">
                <span>2. Select Dates ({selectedDates.length})</span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedDates(selectedDates.length === dates.length ? [] : dates)
                  }
                  className="text-brand-600 hover:underline"
                >
                  Toggle All
                </button>
              </div>
              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto rounded-lg border border-gray-200 p-2 dark:border-gray-700">
                {dates.map((d) => {
                  const active = selectedDates.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        setSelectedDates((p) =>
                          active ? p.filter((x) => x !== d) : [...p, d],
                        )
                      }
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        active
                          ? "bg-brand-500 text-white"
                          : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                      }`}
                    >
                      {d.slice(5)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-medium">Action</label>
                <select
                  value={action}
                  onChange={(e) => {
                    setAction(e.target.value as typeof action);
                    setPreview(null);
                  }}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  <option value="assign_shift">Assign Shift</option>
                  <option value="mark_off">Mark Weekly Off</option>
                  <option value="change_department">Change Department</option>
                  <option value="remove">Remove Assignments</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Existing Duty Handling</label>
                <select
                  value={conflictRes}
                  onChange={(e) => {
                    setConflictRes(e.target.value as typeof conflictRes);
                    setPreview(null);
                  }}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  <option value="skip_conflicts">Skip Existing Duties</option>
                  <option value="overwrite_existing">Modify Existing Duties</option>
                </select>
              </div>
            </div>

            {(action === "assign_shift" || action === "change_department") && (
              <div>
                <label className="mb-1 block font-medium">Department</label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  <option value="">Use Primary Department</option>
                  {activeDepts.map((d) => (
                    <option key={d.id} value={String(d.id)}>{d.name}</option>
                  ))}
                </select>
              </div>
            )}

            {action === "assign_shift" && (
              <div>
                <label className="mb-1 block font-medium">Shift</label>
                <select
                  value={shiftId}
                  onChange={(e) => setShiftId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  {activeShifts.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.shiftCode} – {s.shiftName} ({s.startTime}–{s.endTime})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {preview && (
          <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs dark:border-gray-800 dark:bg-gray-800/50">
            <div className="font-bold text-gray-900 dark:text-white">
              Validation Summary: {preview.validCount ?? 0} Valid · {preview.conflictCount} Conflict(s) · {preview.existingModifications.length} Existing Duty Match(es)
            </div>
            {preview.conflicts.length > 0 && (
              <ul className="mt-2 max-h-28 space-y-1 overflow-y-auto text-[11px] text-amber-700 dark:text-amber-300">
                {preview.conflicts.slice(0, 15).map((c, idx) => (
                  <li key={`${c.staffId}-${c.dutyDate}-${idx}`}>
                    • {c.staffName} ({c.dutyDate}): {c.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
          <button
            type="button"
            disabled={loading || selectedStaff.length === 0 || selectedDates.length === 0}
            onClick={() => void runBulk(true)}
            className="rounded-lg border border-brand-500 px-3.5 py-2 text-xs font-semibold text-brand-600 hover:bg-brand-50 disabled:opacity-45"
          >
            Preview & Validate
          </button>
          <button
            type="button"
            disabled={loading || selectedStaff.length === 0 || selectedDates.length === 0}
            onClick={() => void runBulk(false)}
            className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-45"
          >
            {loading ? "Applying..." : "Apply Bulk Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CopyWeekAndPublishModals({
  mode,
  hname,
  periodType,
  startDate,
  endDate,
  departmentId,
  categoryId,
  onClose,
  onDone,
}: {
  mode: "copy_week" | "publish";
  hname: string;
  periodType: "week" | "month";
  startDate: string;
  endDate: string;
  departmentId: number | null;
  categoryId: number | null;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [copyPreview, setCopyPreview] = useState<RosterCopyWeekResult | null>(null);
  const [pubPreview, setPubPreview] = useState<RosterPublishResult | null>(null);
  const [ackReason, setAckReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const sourceWeekStart = addDaysToIsoDate(startDate, -7);

  const handleRun = async (previewOnly: boolean) => {
    setLoading(true);
    setErr("");
    try {
      if (mode === "copy_week") {
        const res = (await copyPreviousWeekRosterApi(hname, {
          sourceWeekStart,
          targetWeekStart: startDate,
          departmentId,
          categoryId,
          previewOnly,
          skipConflicts: true,
        })) as RosterCopyWeekResult;
        if (previewOnly) setCopyPreview(res);
        else {
          await onDone();
          onClose();
        }
      } else {
        const res = (await validateAndPublishRosterApi(hname, {
          periodType,
          startDate,
          endDate,
          shortageAckReason: ackReason.trim() || null,
          previewOnly,
        })) as RosterPublishResult;
        if (previewOnly) setPubPreview(res);
        else {
          await onDone();
          onClose();
        }
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Operation failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-2.5 dark:border-gray-800">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">
            {mode === "copy_week"
              ? `Copy Previous Week (${sourceWeekStart}) → (${startDate})`
              : `Validate & Publish Roster (${startDate} – ${endDate})`}
          </h3>
          <button type="button" onClick={onClose} className="text-xs text-gray-500">
            Close
          </button>
        </div>

        {err && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {err}
          </div>
        )}

        {mode === "copy_week" ? (
          <div className="space-y-3 text-xs">
            <p className="text-gray-600 dark:text-gray-300">
              Revalidates active staff, department eligibility, shift definitions, leave entries, rest-period rules, and existing assignments before copying into Draft.
            </p>
            {copyPreview && (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/50">
                <div className="font-semibold">
                  Source Rows: {copyPreview.sourceCount} · Ready to Copy: {copyPreview.validCount ?? 0} · Conflicts Skipped: {copyPreview.conflictCount}
                </div>
                {copyPreview.conflicts.length > 0 && (
                  <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-[11px] text-amber-700 dark:text-amber-300">
                    {copyPreview.conflicts.map((c, idx) => (
                      <li key={idx}>• {c.staffName} ({c.dutyDate}): {c.reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleRun(true)}
                className="rounded-lg border border-brand-500 px-3.5 py-2 font-semibold text-brand-600"
              >
                Validate Previous Week
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleRun(false)}
                className="rounded-lg bg-brand-500 px-4 py-2 font-semibold text-white"
              >
                {loading ? "Copying..." : "Copy Valid Duties"}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            <p className="text-gray-600 dark:text-gray-300">
              Run full period validation before publishing Draft assignments to operational dashboards & reports.
            </p>
            {pubPreview && (
              <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/50">
                <div className="font-semibold">
                  Total Assignments: {pubPreview.totalAssignments ?? 0} · Drafts: {pubPreview.draftCount ?? 0} · Blocking Conflicts: {pubPreview.blockingConflicts.length} · Shortage Warnings: {pubPreview.shortageWarnings.length}
                </div>
                {pubPreview.blockingConflicts.length > 0 && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-700">
                    <div className="font-bold">Blocking Conflicts (Must Resolve First):</div>
                    <ul className="mt-1 max-h-28 overflow-y-auto space-y-0.5 text-[11px]">
                      {pubPreview.blockingConflicts.map((c, i) => (
                        <li key={i}>• {c.staffName} ({c.dutyDate}): {c.reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {pubPreview.shortageWarnings.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-800">
                    <div className="font-bold">Staffing Shortage Warnings:</div>
                    <ul className="mt-1 max-h-28 overflow-y-auto space-y-0.5 text-[11px]">
                      {pubPreview.shortageWarnings.slice(0, 12).map((w, i) => (
                        <li key={i}>
                          • {w.dutyDate} · {w.departmentName} ({w.categoryName}, {w.shiftName}): {w.allocated}/{w.required}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-2">
                      <label className="mb-1 block font-semibold">
                        Acknowledgment Reason to Publish Despite Shortage *
                      </label>
                      <input
                        type="text"
                        value={ackReason}
                        onChange={(e) => setAckReason(e.target.value)}
                        placeholder="e.g., On-call backup arranged by Nursing Supervisor"
                        className="h-8 w-full rounded border border-amber-300 bg-white px-2 text-xs text-gray-900"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleRun(true)}
                className="rounded-lg border border-brand-500 px-3.5 py-2 font-semibold text-brand-600"
              >
                Validate Period
              </button>
              <button
                type="button"
                disabled={loading || (pubPreview ? !pubPreview.canPublish : false)}
                onClick={() => void handleRun(false)}
                className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
              >
                {loading ? "Publishing..." : "Publish Roster"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

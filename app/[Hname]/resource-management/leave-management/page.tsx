"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { PageLayout } from "@/components/page-layout";
import { useHospitalTimezone } from "@/components/context/HospitalTimezoneContext";
import { useRBAC } from "@/components/context/RBACContext";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import {
  assignReplacementStaffApi,
  cancelLeaveEntryApi,
  createLeaveEntryApi,
  fetchEligibleReplacementsApi,
  fetchLeaveDataApi,
  fetchStaffMasterApi,
  saveLeaveTypeApi,
  type DepartmentOptionDto,
  type LeaveEntryDto,
  type LeaveTypeDto,
  type StaffCategoryDto,
  type StaffResourceDto,
} from "@/lib/api";

const LIVE_TOPICS = ["resources"] as const;

export default function LeaveManagementPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");
  const encodedHname = encodeURIComponent(hname);
  const { todayDate, timezone } = useHospitalTimezone();
  const { isAdmin, canAccess } = useRBAC();

  const [leaves, setLeaves] = useState<LeaveEntryDto[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeDto[]>([]);
  const [staff, setStaff] = useState<StaffResourceDto[]>([]);
  const [categories, setCategories] = useState<StaffCategoryDto[]>([]);
  const [departments, setDepartments] = useState<DepartmentOptionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Filters
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  // Add Leave Modal
  const [showAddModal, setShowAddModal] = useState(
    Boolean(searchParams.get("staffId")),
  );
  const [formStaffId, setFormStaffId] = useState(searchParams.get("staffId") || "");
  const [formTypeId, setFormTypeId] = useState("");
  const [formFromDate, setFormFromDate] = useState(
    searchParams.get("fromDate") || todayDate,
  );
  const [formToDate, setFormToDate] = useState(
    searchParams.get("fromDate") || todayDate,
  );
  const [formPartial, setFormPartial] = useState(false);
  const [formStartTime, setFormStartTime] = useState("09:00");
  const [formEndTime, setFormEndTime] = useState("13:00");
  const [formReason, setFormReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Manage Leave Types Modal
  const [showTypesModal, setShowTypesModal] = useState(false);
  const [newLtCode, setNewLtCode] = useState("");
  const [newLtName, setNewLtName] = useState("");

  // Assign Replacement Modal
  const [replaceModal, setReplaceModal] = useState<{
    leave: LeaveEntryDto;
    assignment: LeaveEntryDto["conflictingAssignments"][number];
    eligible: StaffResourceDto[];
    loading: boolean;
  } | null>(null);
  const [repStaffId, setRepStaffId] = useState("");
  const [repRemarks, setRepRemarks] = useState("");

  const canRecordLeave = isAdmin || canAccess("/resource-management/actions/record-leave");
  const canManageLeave = isAdmin || canAccess("/resource-management/actions/manage-leave");
  const canReplace = isAdmin || canAccess("/resource-management/actions/assign-replacement");

  const loadAll = useCallback(async () => {
    if (!hname) return;
    setLoading(true);
    setError("");
    try {
      const [lvRes, stRes] = await Promise.all([
        fetchLeaveDataApi(hname, {
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          departmentId: deptFilter ? Number(deptFilter) : null,
          categoryId: catFilter ? Number(catFilter) : null,
          staffId: staffFilter ? Number(staffFilter) : null,
          leaveTypeId: typeFilter ? Number(typeFilter) : null,
        }),
        fetchStaffMasterApi(hname),
      ]);
      setLeaves(lvRes.leaves);
      setLeaveTypes(lvRes.leaveTypes);
      setStaff(stRes.staff.filter((s) => s.isActive));
      setCategories(stRes.categories.filter((c) => c.isActive));
      setDepartments(stRes.departments.filter((d) => d.isActive));
      if (!formTypeId && lvRes.leaveTypes[0]) {
        setFormTypeId(String(lvRes.leaveTypes[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leave records.");
    } finally {
      setLoading(false);
    }
  }, [hname, fromDate, toDate, deptFilter, catFilter, staffFilter, typeFilter, formTypeId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  useLiveRefresh(hname, LIVE_TOPICS, loadAll, { enabled: Boolean(hname) });

  const selectedFormStaff = useMemo(
    () => staff.find((s) => String(s.id) === formStaffId) ?? null,
    [staff, formStaffId],
  );

  const handleCreateLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const res = await createLeaveEntryApi(hname, {
        staffId: Number(formStaffId),
        leaveTypeId: Number(formTypeId),
        fromDate: formFromDate,
        toDate: formPartial ? formFromDate : formToDate,
        isPartial: formPartial,
        startTime: formPartial ? formStartTime : null,
        endTime: formPartial ? formEndTime : null,
        reason: formReason.trim() || null,
      });
      setShowAddModal(false);
      setFormReason("");
      setNotice(
        res.conflictedCount > 0
          ? `Leave recorded. ${res.conflictedCount} overlapping duty assignment(s) were flagged for replacement.`
          : "Leave recorded successfully.",
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record leave.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelLeave = async (id: number) => {
    setError("");
    setNotice("");
    try {
      await cancelLeaveEntryApi(hname, id);
      setNotice("Leave cancelled.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to cancel leave.");
    }
  };

  const openReplacement = async (
    leave: LeaveEntryDto,
    assignment: LeaveEntryDto["conflictingAssignments"][number],
  ) => {
    setReplaceModal({ leave, assignment, eligible: [], loading: true });
    setRepStaffId("");
    setRepRemarks("");
    try {
      const res = await fetchEligibleReplacementsApi(hname, assignment.assignmentId);
      setReplaceModal({
        leave,
        assignment,
        eligible: res.eligible,
        loading: false,
      });
      if (res.eligible[0]) setRepStaffId(String(res.eligible[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to find eligible replacements.");
      setReplaceModal(null);
    }
  };

  const handleAssignReplacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceModal || !repStaffId) return;
    setSubmitting(true);
    setError("");
    try {
      await assignReplacementStaffApi(hname, {
        assignmentId: replaceModal.assignment.assignmentId,
        replacementStaffId: Number(repStaffId),
        remarks: repRemarks.trim() || undefined,
      });
      setReplaceModal(null);
      setNotice("Replacement staff assigned and duty roster updated.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign replacement.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddLeaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await saveLeaveTypeApi(hname, { code: newLtCode, name: newLtName, isActive: true });
      setNewLtCode("");
      setNewLtName("");
      setShowTypesModal(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save leave type.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageLayout title="Leave Management">
      <div className="space-y-5">
        <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">
              Staff Leave Management
            </h1>
            <p className="text-xs text-gray-500">
              Record manual leave entries, inspect conflicting roster shifts, and allocate conflict-free replacements ({timezone}).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManageLeave && (
              <button
                type="button"
                onClick={() => setShowTypesModal(true)}
                className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
              >
                Leave Types ({leaveTypes.length})
              </button>
            )}
            {canRecordLeave && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="h-9 rounded-lg bg-brand-500 px-3.5 text-xs font-semibold text-white hover:bg-brand-600"
              >
                + Record Leave
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
          />
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>{d.name}</option>
            ))}
          </select>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>{c.name}</option>
            ))}
          </select>
          <select
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
          >
            <option value="">All Staff Members</option>
            {staff.map((s) => (
              <option key={s.id} value={String(s.id)}>{s.staffName}</option>
            ))}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
          >
            <option value="">All Leave Types</option>
            {leaveTypes.map((lt) => (
              <option key={lt.id} value={String(lt.id)}>{lt.name}</option>
            ))}
          </select>
        </div>

        {/* Leave Entries Table */}
        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
          <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
            <thead className="bg-gray-50 dark:bg-gray-800/80">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Staff</th>
                <th className="px-3 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Category & Dept</th>
                <th className="px-3 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Leave Type</th>
                <th className="px-3 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Period</th>
                <th className="px-3 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Duration</th>
                <th className="px-3 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Conflicting Duties</th>
                <th className="px-3 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Replacement Status</th>
                <th className="px-3 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Recorded By</th>
                <th className="px-4 py-3 text-right font-medium text-gray-600 dark:text-gray-300">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-xs text-gray-500">
                    Loading leave entries...
                  </td>
                </tr>
              ) : leaves.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-xs text-gray-500">
                    No leave records match your filters.
                  </td>
                </tr>
              ) : (
                leaves.map((lv) => (
                  <tr key={lv.id} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900 dark:text-white">{lv.staffName}</div>
                      <div className="font-mono text-[11px] text-gray-400">{lv.staffCode}</div>
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <div>{lv.categoryName}</div>
                      <div className="text-[11px] text-gray-500">{lv.departmentName}</div>
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <div className="font-medium text-gray-900 dark:text-white">{lv.leaveTypeName}</div>
                      {lv.reason && <div className="text-[11px] text-gray-500">{lv.reason}</div>}
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <div>
                        {lv.fromDate} {lv.toDate !== lv.fromDate ? `→ ${lv.toDate}` : ""}
                      </div>
                      {lv.isPartial && (
                        <div className="text-[11px] text-indigo-600">
                          Partial: {lv.startTime}–{lv.endTime}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center font-semibold">
                      {lv.durationDays}d
                    </td>
                    <td className="px-3 py-3 text-xs">
                      {lv.conflictingAssignments.length === 0 ? (
                        <span className="text-gray-400">None</span>
                      ) : (
                        <div className="space-y-1">
                          {lv.conflictingAssignments.map((c) => (
                            <div
                              key={c.assignmentId}
                              className="flex flex-wrap items-center gap-1.5 text-[11px]"
                            >
                              <Link
                                href={`/${encodedHname}/resource-management/duty-roster?date=${c.dutyDate}`}
                                className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800 hover:underline dark:bg-amber-900/30 dark:text-amber-300"
                              >
                                {c.dutyDate} · {c.shiftCode ?? "OFF"} ({c.departmentName})
                              </Link>
                              {c.replacedByStaffName ? (
                                <span className="text-emerald-600 font-medium">
                                  → {c.replacedByStaffName}
                                </span>
                              ) : (
                                canReplace &&
                                lv.status === "Active" && (
                                  <button
                                    type="button"
                                    onClick={() => void openReplacement(lv, c)}
                                    className="rounded bg-brand-500 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-brand-600"
                                  >
                                    Assign Replacement
                                  </button>
                                )
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          lv.status === "Cancelled"
                            ? "bg-gray-100 text-gray-500"
                            : lv.replacementStatus === "Pending Replacement"
                              ? "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300"
                              : lv.replacementStatus === "Resolved"
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                                : "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                        }`}
                      >
                        {lv.status === "Cancelled"
                          ? "Cancelled"
                          : lv.replacementStatus === "None"
                            ? "Active (No Conflict)"
                            : lv.replacementStatus}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-xs text-gray-500">
                      {lv.recordedBy ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManageLeave && lv.status === "Active" && (
                        <button
                          type="button"
                          onClick={() => void handleCancelLeave(lv.id)}
                          className="rounded border border-red-200 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Add Leave Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
            <form
              onSubmit={handleCreateLeave}
              className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
            >
              <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-2.5 dark:border-gray-800">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Record Manual Staff Leave
                </h3>
                <button type="button" onClick={() => setShowAddModal(false)} className="text-xs text-gray-500">
                  Close
                </button>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-medium">Staff Member *</label>
                  <select
                    required
                    value={formStaffId}
                    onChange={(e) => setFormStaffId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  >
                    <option value="">Select Staff Member</option>
                    {staff.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.staffName} ({s.staffCode})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedFormStaff && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-gray-50 p-2.5 text-[11px] dark:bg-gray-800">
                    <div>
                      <span className="text-gray-400">Category: </span>
                      <strong>{selectedFormStaff.categoryName}</strong>
                    </div>
                    <div>
                      <span className="text-gray-400">Department: </span>
                      <strong>{selectedFormStaff.primaryDepartmentName}</strong>
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block font-medium">Leave Type *</label>
                  <select
                    required
                    value={formTypeId}
                    onChange={(e) => setFormTypeId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  >
                    {leaveTypes.map((lt) => (
                      <option key={lt.id} value={String(lt.id)}>{lt.name}</option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={formPartial}
                    onChange={(e) => setFormPartial(e.target.checked)}
                  />
                  Partial-day Leave (hours within single day)
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-medium">From Date *</label>
                    <input
                      type="date"
                      required
                      value={formFromDate}
                      onChange={(e) => {
                        setFormFromDate(e.target.value);
                        if (formToDate < e.target.value || formPartial) setFormToDate(e.target.value);
                      }}
                      className="h-9 w-full rounded-lg border border-gray-200 px-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  {!formPartial ? (
                    <div>
                      <label className="mb-1 block font-medium">To Date *</label>
                      <input
                        type="date"
                        required
                        min={formFromDate}
                        value={formToDate}
                        onChange={(e) => setFormToDate(e.target.value)}
                        className="h-9 w-full rounded-lg border border-gray-200 px-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="mb-1 block font-medium">Start</label>
                        <input
                          type="time"
                          value={formStartTime}
                          onChange={(e) => setFormStartTime(e.target.value)}
                          className="h-9 w-full rounded-lg border border-gray-200 px-1.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-medium">End</label>
                        <input
                          type="time"
                          value={formEndTime}
                          onChange={(e) => setFormEndTime(e.target.value)}
                          className="h-9 w-full rounded-lg border border-gray-200 px-1.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block font-medium">Reason / Remarks</label>
                  <input
                    type="text"
                    value={formReason}
                    onChange={(e) => setFormReason(e.target.value)}
                    placeholder="Optional leave note..."
                    className="h-9 w-full rounded-lg border border-gray-200 px-3 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  />
                </div>
              </div>
              <div className="mt-4 flex justify-end gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-brand-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-45"
                >
                  {submitting ? "Saving..." : "Save Leave"}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Assign Replacement Modal */}
        {replaceModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
            <form
              onSubmit={handleAssignReplacement}
              className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
            >
              <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-2.5 dark:border-gray-800">
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                    Assign Replacement Staff
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    Replacing {replaceModal.leave.staffName} on {replaceModal.assignment.dutyDate} ({replaceModal.assignment.shiftName ?? "OFF"} · {replaceModal.assignment.departmentName})
                  </p>
                </div>
                <button type="button" onClick={() => setReplaceModal(null)} className="text-xs text-gray-500">
                  Close
                </button>
              </div>

              {replaceModal.loading ? (
                <div className="py-6 text-center text-xs text-gray-500">
                  Finding eligible conflict-free staff...
                </div>
              ) : replaceModal.eligible.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  No eligible conflict-free staff available in this category & department for this shift.
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-medium">Eligible Replacement Staff *</label>
                    <select
                      required
                      value={repStaffId}
                      onChange={(e) => setRepStaffId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    >
                      {replaceModal.eligible.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.staffName} ({s.staffCode} · {s.primaryDepartmentName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">Remarks</label>
                    <input
                      type="text"
                      value={repRemarks}
                      onChange={(e) => setRepRemarks(e.target.value)}
                      placeholder="Replacement reason..."
                      className="h-9 w-full rounded-lg border border-gray-200 px-3 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                </div>
              )}

              <div className="mt-4 flex justify-end gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
                <button
                  type="button"
                  onClick={() => setReplaceModal(null)}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium"
                >
                  Close
                </button>
                {replaceModal.eligible.length > 0 && (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-brand-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600"
                  >
                    {submitting ? "Assigning..." : "Confirm Replacement"}
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        {/* Configurable Leave Types Modal */}
        {showTypesModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
            <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
              <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-2 dark:border-gray-800">
                <h3 className="text-sm font-bold">Leave Types</h3>
                <button type="button" onClick={() => setShowTypesModal(false)} className="text-xs text-gray-500">
                  Close
                </button>
              </div>
              <div className="mb-3 max-h-40 space-y-1 overflow-y-auto text-xs">
                {leaveTypes.map((lt) => (
                  <div key={lt.id} className="flex justify-between rounded border border-gray-100 px-2.5 py-1.5 dark:border-gray-800">
                    <span><strong>{lt.code}</strong> · {lt.name}</span>
                    <span className="text-gray-400">{lt.isActive ? "Active" : "Inactive"}</span>
                  </div>
                ))}
              </div>
              <form onSubmit={handleAddLeaveType} className="space-y-2 border-t border-gray-100 pt-3 text-xs dark:border-gray-800">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={newLtCode}
                    onChange={(e) => setNewLtCode(e.target.value.toUpperCase())}
                    placeholder="Code (e.g., ML)"
                    className="h-8 rounded border border-gray-200 px-2 dark:border-gray-700 dark:bg-gray-800"
                  />
                  <input
                    type="text"
                    required
                    value={newLtName}
                    onChange={(e) => setNewLtName(e.target.value)}
                    placeholder="Name (e.g., Maternity Leave)"
                    className="h-8 rounded border border-gray-200 px-2 dark:border-gray-700 dark:bg-gray-800"
                  />
                </div>
                <div className="flex justify-end">
                  <button type="submit" disabled={submitting} className="rounded bg-brand-500 px-3 py-1.5 font-semibold text-white">
                    + Add Leave Type
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}

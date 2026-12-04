"use client";

import { useMemo, useState } from "react";
import type {
  DoctorStatusAuditItem,
  ManualDoctorOverrideStatus,
  ReceptionDoctorRow,
} from "@/lib/api";
import { FormattedDateTime } from "../../../../components/ui/formatted-date-time";
import { DoctorStatusBadge, formatMinutesLabel } from "./shared-badges";

type DoctorLiveStatusTabProps = {
  doctors: ReceptionDoctorRow[];
  departments: string[];
  auditLogs: DoctorStatusAuditItem[];
  canManageStatus: boolean;
  canViewReport: boolean;
  onViewQueue: (dept: string, doctor: string) => void;
  onViewSchedule: () => void;
  onAssignWalkIn: (dept: string, doctor: string) => void;
  onViewDailyReport: (dept: string, doctor: string) => void;
  onUpdateStatus: (payload: {
    doctorName: string;
    doctorCode?: string;
    status: ManualDoctorOverrideStatus;
    reason?: string;
  }) => Promise<void>;
};

export function DoctorLiveStatusTab({
  doctors,
  departments,
  auditLogs,
  canManageStatus,
  canViewReport,
  onViewQueue,
  onViewSchedule,
  onAssignWalkIn,
  onViewDailyReport,
  onUpdateStatus,
}: DoctorLiveStatusTabProps) {
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sortBy, setSortBy] = useState<"waiting" | "remaining" | "name" | "assigned">("waiting");
  const [selectedDoctor, setSelectedDoctor] = useState<ReceptionDoctorRow | null>(null);
  const [statusModalDoc, setStatusModalDoc] = useState<ReceptionDoctorRow | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<ManualDoctorOverrideStatus>("On Break");
  const [overrideReason, setOverrideReason] = useState("");
  const [savingStatus, setSavingStatus] = useState(false);

  const filteredDoctors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return doctors
      .filter((d) => {
        if (deptFilter && d.department !== deptFilter) return false;
        if (statusFilter && d.availabilityStatus !== statusFilter) return false;
        if (q) {
          return (
            d.name.toLowerCase().includes(q) ||
            d.department.toLowerCase().includes(q) ||
            d.specialization.toLowerCase().includes(q) ||
            d.code.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "waiting") return b.waiting - a.waiting;
        if (sortBy === "assigned") return b.totalAssigned - a.totalAssigned;
        if (sortBy === "remaining") {
          const ar = a.remainingCapacity ?? 9999;
          const br = b.remainingCapacity ?? 9999;
          return br - ar;
        }
        return a.name.localeCompare(b.name);
      });
  }, [doctors, search, deptFilter, statusFilter, sortBy]);

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusModalDoc) return;
    setSavingStatus(true);
    try {
      await onUpdateStatus({
        doctorName: statusModalDoc.name,
        doctorCode: statusModalDoc.code,
        status: overrideStatus,
        reason: overrideReason,
      });
      setStatusModalDoc(null);
      setOverrideReason("");
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search doctor, ID, specialization..."
          className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-800 placeholder:text-gray-400 focus:border-brand-400 focus:outline-hidden dark:border-gray-700 dark:bg-gray-800 dark:text-white sm:w-64"
        />
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
        >
          <option value="">All Availability</option>
          <option value="Available">Available</option>
          <option value="Currently Consulting">Currently Consulting</option>
          <option value="On Break">On Break</option>
          <option value="Not Yet Started">Not Yet Started</option>
          <option value="Off Duty">Off Duty</option>
          <option value="Appointment Limit Reached">Limit Reached</option>
          <option value="Unavailable">Unavailable</option>
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
        >
          <option value="waiting">Sort: Waiting Patients</option>
          <option value="assigned">Sort: Total Assigned</option>
          <option value="remaining">Sort: Remaining Capacity</option>
          <option value="name">Sort: Doctor Name</option>
        </select>
      </div>

      {/* Doctor Table */}
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
        <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
          <thead className="bg-gray-50 dark:bg-gray-800/80">
            <tr>
              <th className="px-4 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Doctor & Dept</th>
              <th className="px-4 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Availability</th>
              <th className="px-4 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Sched / Walk-in</th>
              <th className="px-4 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Waiting</th>
              <th className="px-4 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Done</th>
              <th className="px-4 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Remaining</th>
              <th className="px-4 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Live Consultation & Next</th>
              <th className="px-4 py-3 text-right font-medium text-gray-600 dark:text-gray-300">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {filteredDoctors.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                  No doctors match the current filters.
                </td>
              </tr>
            ) : (
              filteredDoctors.map((doc) => (
                <tr key={`${doc.department}-${doc.name}`} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setSelectedDoctor(doc)}
                      className="text-left hover:text-brand-600 dark:hover:text-brand-400"
                    >
                      <div className="font-semibold text-gray-900 dark:text-white">
                        {doc.name} {doc.code ? <span className="font-mono text-[11px] text-gray-400">({doc.code})</span> : null}
                      </div>
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">
                        {doc.department}
                        {doc.consultationRoom ? ` · Room ${doc.consultationRoom}` : ""}
                        {doc.consultationHours ? ` · ${doc.consultationHours}` : ""}
                      </div>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <DoctorStatusBadge status={doc.availabilityStatus} reason={doc.availabilityReason} />
                    <div className="mt-1 text-[10px] text-gray-500 dark:text-gray-400">
                      {doc.acceptingNewPatients ? "Accepting patients" : doc.availabilityReason}
                    </div>
                    {doc.rosterShiftLabel && (
                      <div className="mt-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                        Roster: {doc.rosterShiftLabel}
                      </div>
                    )}
                    {doc.onLeaveInResource && (
                      <div className="mt-0.5 text-[10px] font-semibold text-red-600 dark:text-red-400">
                        Resource Leave: {doc.resourceLeaveLabel || "On Leave"}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center text-gray-700 dark:text-gray-300">
                    <span className="font-semibold">{doc.scheduledCount}</span> / <span className="font-semibold">{doc.walkInCount}</span>
                    <div className="text-[10px] text-gray-400">Checked-in: {doc.checkedIn}</div>
                  </td>
                  <td className="px-4 py-3 text-center font-bold text-amber-600 dark:text-amber-400">
                    {doc.waiting}
                  </td>
                  <td className="px-4 py-3 text-center font-semibold text-teal-600 dark:text-teal-400">
                    {doc.completed}
                  </td>
                  <td className="px-4 py-3 text-center font-semibold text-gray-800 dark:text-gray-200">
                    {doc.remainingCapacity === null ? "Open" : doc.remainingCapacity}
                    {doc.appointmentLimit !== null && (
                      <div className="text-[10px] text-gray-400">Limit {doc.appointmentLimit}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {doc.currentPatientName ? (
                      <div className="text-xs">
                        <span className="font-semibold text-blue-600 dark:text-blue-400">
                          Now: {doc.currentPatientName}
                        </span>
                        {doc.currentQueueNumber ? ` (#${doc.currentQueueNumber})` : ""}
                        {doc.elapsedConsultationMinutes !== null && (
                          <span className="ml-1 text-[11px] text-gray-500">
                            · {doc.elapsedConsultationMinutes}m
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-gray-400">No active consult</div>
                    )}
                    {doc.nextPatientName && (
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">
                        Next: {doc.nextPatientName} {doc.nextQueueNumber ? `(#${doc.nextQueueNumber})` : ""}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedDoctor(doc)}
                        className="rounded border border-gray-200 px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                      >
                        Details
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewQueue(doc.department, doc.name)}
                        className="rounded border border-gray-200 px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                      >
                        Queue
                      </button>
                      <button
                        type="button"
                        disabled={!doc.acceptingNewPatients}
                        onClick={() => onAssignWalkIn(doc.department, doc.name)}
                        className="rounded bg-brand-500 px-2 py-1 text-[11px] font-medium text-white hover:bg-brand-600 disabled:opacity-45"
                      >
                        Walk-in
                      </button>
                      {canManageStatus && (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusModalDoc(doc);
                            setOverrideStatus("On Break");
                            setOverrideReason("");
                          }}
                          className="rounded border border-amber-300 px-2 py-1 text-[11px] font-medium text-amber-700 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-950/30"
                        >
                          Status
                        </button>
                      )}
                      {canViewReport && (
                        <button
                          type="button"
                          onClick={() => onViewDailyReport(doc.department, doc.name)}
                          className="rounded border border-indigo-200 px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
                        >
                          Report
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Doctor Details Drawer */}
      {selectedDoctor && (
        <div
          onClick={() => setSelectedDoctor(null)}
          className="fixed inset-0 z-[80] flex justify-end bg-black/40 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
          >
            <div className="flex items-start justify-between border-b border-gray-100 pb-4 dark:border-gray-800">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                  {selectedDoctor.name}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {selectedDoctor.department}
                  {selectedDoctor.specialization ? ` · ${selectedDoctor.specialization}` : ""}
                  {selectedDoctor.code ? ` · ID: ${selectedDoctor.code}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDoctor(null)}
                className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <DoctorStatusBadge status={selectedDoctor.availabilityStatus} reason={selectedDoctor.availabilityReason} />
                <span className="text-gray-600 dark:text-gray-300">
                  {selectedDoctor.consultationHours || "No schedule hours"}
                  {selectedDoctor.consultationRoom ? ` · Room ${selectedDoctor.consultationRoom}` : ""}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {[
                  ["Scheduled", selectedDoctor.scheduledCount],
                  ["Walk-in", selectedDoctor.walkInCount],
                  ["Total Assigned", selectedDoctor.totalAssigned],
                  ["Checked-in", selectedDoctor.checkedIn],
                  ["Yet to Arrive", selectedDoctor.yetToArrive],
                  ["Waiting", selectedDoctor.waiting],
                  ["Consulting", selectedDoctor.consulting],
                  ["Completed", selectedDoctor.completed],
                  ["Cancelled", selectedDoctor.cancelled],
                  ["No-show", selectedDoctor.noShow],
                  ["Transferred", selectedDoctor.transferred],
                  ["Remaining", selectedDoctor.remainingCapacity ?? "Open"],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-lg border border-gray-200 p-2.5 dark:border-gray-800">
                    <div className="text-[11px] text-gray-500 dark:text-gray-400">{label}</div>
                    <div className="mt-0.5 text-base font-bold text-gray-900 dark:text-white">{val}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-gray-200 p-4 space-y-2 dark:border-gray-800">
                <h4 className="font-semibold text-gray-800 dark:text-white">Live Consultation Activity</h4>
                <div className="grid grid-cols-2 gap-2 text-gray-600 dark:text-gray-300">
                  <div>Current Patient: <strong className="text-gray-900 dark:text-white">{selectedDoctor.currentPatientName || "—"}</strong></div>
                  <div>Queue #: <strong className="text-gray-900 dark:text-white">{selectedDoctor.currentQueueNumber || "—"}</strong></div>
                  <div>Started At: <FormattedDateTime value={selectedDoctor.consultationStartTime} /></div>
                  <div>Elapsed: <strong>{formatMinutesLabel(selectedDoctor.elapsedConsultationMinutes)}</strong></div>
                  <div>Next Patient: <strong className="text-gray-900 dark:text-white">{selectedDoctor.nextPatientName || "—"}</strong></div>
                  <div>Next Queue #: <strong>{selectedDoctor.nextQueueNumber || "—"}</strong></div>
                  <div>Avg Consult: <strong>{formatMinutesLabel(selectedDoctor.avgConsultationMinutes)}</strong></div>
                  <div>Avg Wait: <strong>{formatMinutesLabel(selectedDoctor.avgWaitingMinutes)}</strong></div>
                  <div>Next Slot: <strong>{selectedDoctor.nextAvailableSlot || "—"}</strong></div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onViewQueue(selectedDoctor.department, selectedDoctor.name);
                    setSelectedDoctor(null);
                  }}
                  className="rounded-lg border border-gray-300 px-3 py-2 font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200"
                >
                  View Doctor Queue
                </button>
                <button
                  type="button"
                  onClick={onViewSchedule}
                  className="rounded-lg border border-gray-300 px-3 py-2 font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200"
                >
                  View Schedule
                </button>
                <button
                  type="button"
                  disabled={!selectedDoctor.acceptingNewPatients}
                  onClick={() => {
                    onAssignWalkIn(selectedDoctor.department, selectedDoctor.name);
                    setSelectedDoctor(null);
                  }}
                  className="rounded-lg bg-brand-500 px-3 py-2 font-medium text-white hover:bg-brand-600 disabled:opacity-45"
                >
                  Initiate Walk-in Check-in
                </button>
                {canViewReport && (
                  <button
                    type="button"
                    onClick={() => {
                      onViewDailyReport(selectedDoctor.department, selectedDoctor.name);
                      setSelectedDoctor(null);
                    }}
                    className="rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-700"
                  >
                    View Daily Report
                  </button>
                )}
              </div>

              {auditLogs.filter((l) => l.doctorName.toLowerCase() === selectedDoctor.name.toLowerCase()).length > 0 && (
                <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                  <h4 className="mb-2 font-semibold text-gray-800 dark:text-white">Manual Status Audit History</h4>
                  <div className="space-y-1.5">
                    {auditLogs
                      .filter((l) => l.doctorName.toLowerCase() === selectedDoctor.name.toLowerCase())
                      .slice(0, 5)
                      .map((log) => (
                        <div key={log.id} className="flex justify-between gap-2 text-[11px] text-gray-600 dark:text-gray-400">
                          <span>
                            {log.oldStatus || "Schedule"} → <strong className="text-gray-800 dark:text-gray-200">{log.newStatus}</strong>
                            {log.reason ? ` (${log.reason})` : ""}
                          </span>
                          <span className="shrink-0">
                            <FormattedDateTime value={log.changedAt} />
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manual Status Override Modal */}
      {statusModalDoc && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleSaveOverride}
            className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
          >
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">
              Update Operational Status — {statusModalDoc.name}
            </h3>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Overrides today&apos;s operational availability and logs an audit trail.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Status
                </label>
                <select
                  value={overrideStatus}
                  onChange={(e) => setOverrideStatus(e.target.value as ManualDoctorOverrideStatus)}
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  <option value="Available">Available</option>
                  <option value="On Break">On Break</option>
                  <option value="Off Duty">Off Duty</option>
                  <option value="Unavailable">Unavailable</option>
                  <option value="Reset">Reset to Schedule Default</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Reason / Note
                </label>
                <input
                  type="text"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Optional reason (e.g., Lunch break, Emergency OT)"
                  className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusModalDoc(null)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-medium text-gray-700 dark:border-gray-700 dark:text-gray-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingStatus}
                className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50"
              >
                {savingStatus ? "Saving..." : "Save Status"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

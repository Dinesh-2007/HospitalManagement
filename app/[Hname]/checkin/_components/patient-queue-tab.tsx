"use client";

import { useMemo, useState } from "react";
import type { ReceptionQueueRow } from "@/lib/api";
import { FormattedDateTime } from "../../../../components/ui/formatted-date-time";
import { WorkflowStatusBadge, formatMinutesLabel } from "./shared-badges";

const QUICK_FILTERS = [
  "All",
  "Scheduled",
  "Walk-ins",
  "Yet to Arrive",
  "Checked-in",
  "Waiting",
  "In Consultation",
  "Completed",
  "Cancelled",
  "No-show",
] as const;

type PatientQueueTabProps = {
  queue: ReceptionQueueRow[];
  departments: string[];
  doctors: string[];
  selectedDepartment: string;
  selectedDoctor: string;
  quickStatusFilter: string;
  onQuickStatusFilterChange: (val: string) => void;
  onDepartmentChange: (val: string) => void;
  onDoctorChange: (val: string) => void;
  formatCurrency: (val: number) => string;
  checkingInId: string | number | null;
  onInitiateScheduledCheckIn: (row: ReceptionQueueRow) => void;
  onPrintSlip: (row: ReceptionQueueRow) => void;
  onOpenScheduleActions: () => void;
  onOpenBilling: () => void;
  canAccessBilling: boolean;
  canAccessSchedule: boolean;
};

export function PatientQueueTab({
  queue,
  departments,
  doctors,
  selectedDepartment,
  selectedDoctor,
  quickStatusFilter,
  onQuickStatusFilterChange,
  onDepartmentChange,
  onDoctorChange,
  formatCurrency,
  checkingInId,
  onInitiateScheduledCheckIn,
  onPrintSlip,
  onOpenScheduleActions,
  onOpenBilling,
  canAccessBilling,
  canAccessSchedule,
}: PatientQueueTabProps) {
  const [search, setSearch] = useState("");
  const [visitTypeFilter, setVisitTypeFilter] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<ReceptionQueueRow | null>(null);

  const filteredQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queue.filter((row) => {
      if (selectedDepartment && row.department !== selectedDepartment) return false;
      if (selectedDoctor && row.doctor !== selectedDoctor) return false;
      if (visitTypeFilter && row.visitType !== visitTypeFilter) return false;
      if (paymentStatusFilter && row.paymentStatus !== paymentStatusFilter) return false;

      if (quickStatusFilter && quickStatusFilter !== "All") {
        if (quickStatusFilter === "Scheduled" && row.visitType !== "Scheduled") return false;
        if (quickStatusFilter === "Walk-ins" && row.visitType !== "Walk-in") return false;
        if (
          quickStatusFilter === "Yet to Arrive" &&
          row.workflowStatus !== "Scheduled" &&
          row.workflowStatus !== "Transferred"
        ) {
          return false;
        }
        if (quickStatusFilter === "Checked-in" && !row.checkInTime) return false;
        if (
          quickStatusFilter === "Waiting" &&
          row.workflowStatus !== "Checked-in" &&
          row.workflowStatus !== "Vitals Pending" &&
          row.workflowStatus !== "Waiting for Consultation"
        ) {
          return false;
        }
        if (
          quickStatusFilter === "In Consultation" &&
          row.workflowStatus !== "In Consultation"
        ) {
          return false;
        }
        if (
          quickStatusFilter === "Completed" &&
          row.workflowStatus !== "Consultation Completed" &&
          row.workflowStatus !== "Walked-out"
        ) {
          return false;
        }
        if (quickStatusFilter === "Cancelled" && !row.isCancelled) return false;
        if (quickStatusFilter === "No-show" && !row.isNoShow) return false;
      }

      if (q) {
        return (
          row.patientName.toLowerCase().includes(q) ||
          row.patientId.toLowerCase().includes(q) ||
          row.patientPhone.toLowerCase().includes(q) ||
          row.referenceNumber.toLowerCase().includes(q) ||
          row.queueId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    queue,
    selectedDepartment,
    selectedDoctor,
    visitTypeFilter,
    paymentStatusFilter,
    quickStatusFilter,
    search,
  ]);

  return (
    <div className="space-y-4">
      {/* Quick Status Pills */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_FILTERS.map((pill) => {
          const active = (quickStatusFilter || "All") === pill;
          return (
            <button
              key={pill}
              type="button"
              onClick={() => onQuickStatusFilterChange(pill)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                active
                  ? "bg-brand-500 text-white"
                  : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
              }`}
            >
              {pill}
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search Patient Name, ID, Mobile, Ref #, Queue ID..."
          className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-800 placeholder:text-gray-400 focus:border-brand-400 focus:outline-hidden dark:border-gray-700 dark:bg-gray-800 dark:text-white sm:w-72"
        />
        <select
          value={selectedDepartment}
          onChange={(e) => onDepartmentChange(e.target.value)}
          className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <select
          value={selectedDoctor}
          onChange={(e) => onDoctorChange(e.target.value)}
          className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
        >
          <option value="">All Doctors</option>
          {doctors.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <select
          value={visitTypeFilter}
          onChange={(e) => setVisitTypeFilter(e.target.value)}
          className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
        >
          <option value="">All Visit Types</option>
          <option value="Scheduled">Scheduled</option>
          <option value="Walk-in">Walk-in</option>
        </select>
        <select
          value={paymentStatusFilter}
          onChange={(e) => setPaymentStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
        >
          <option value="">All Payment Status</option>
          <option value="Paid">Paid</option>
          <option value="Pending">Pending</option>
          <option value="Unbilled">Unbilled</option>
        </select>
        <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">
          Showing {filteredQueue.length} of {queue.length}
        </span>
      </div>

      {/* Patient Queue Table */}
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
        <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
          <thead className="bg-gray-50 dark:bg-gray-800/80">
            <tr>
              <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Queue / Ref</th>
              <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Patient</th>
              <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Dept & Doctor</th>
              <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Visit & Time</th>
              <th className="px-3.5 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Wait</th>
              <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Fee / Payment</th>
              <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Current Status</th>
              <th className="px-3.5 py-3 text-right font-medium text-gray-600 dark:text-gray-300">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {filteredQueue.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                  No patient check-in records match your filters.
                </td>
              </tr>
            ) : (
              filteredQueue.map((row) => {
                const canCheckIn =
                  row.workflowStatus === "Scheduled" ||
                  row.workflowStatus === "Transferred";
                return (
                  <tr
                    key={row.appointmentId}
                    className="hover:bg-gray-50/70 dark:hover:bg-gray-800/40"
                  >
                    <td className="px-3.5 py-3">
                      <div className="font-mono text-xs font-bold text-gray-900 dark:text-white">
                        {row.queueId ? `#${row.queueId}` : "—"}
                      </div>
                      <div className="font-mono text-[11px] text-gray-500 dark:text-gray-400">
                        {row.referenceNumber}
                      </div>
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-gray-900 dark:text-white">
                          {row.patientName}
                        </span>
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                          {row.patientCategory}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">
                        {row.patientId || "—"} {row.patientPhone ? `· ${row.patientPhone}` : ""}
                      </div>
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="font-medium text-gray-900 dark:text-white">{row.doctor}</div>
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">{row.department}</div>
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            row.visitType === "Walk-in"
                              ? "bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300"
                              : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                          }`}
                        >
                          {row.visitType}
                        </span>
                        <span className="text-xs text-gray-700 dark:text-gray-300">
                          {row.appointmentTime || "—"}
                        </span>
                      </div>
                      {row.checkInTime && (
                        <div className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                          In: <FormattedDateTime value={row.checkInTime} />
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-center font-semibold text-amber-600 dark:text-amber-400">
                      {formatMinutesLabel(row.waitingMinutes)}
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="font-semibold text-gray-900 dark:text-white">
                        {row.consultationFee !== null ? formatCurrency(row.consultationFee) : "—"}
                      </div>
                      <div
                        className={`text-[11px] font-medium ${
                          row.paymentStatus === "Paid"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : row.paymentStatus === "Pending"
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-gray-400"
                        }`}
                      >
                        {row.paymentStatus}
                      </div>
                    </td>
                    <td className="px-3.5 py-3">
                      <WorkflowStatusBadge status={row.workflowStatus} />
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {canCheckIn && (
                          <button
                            type="button"
                            disabled={checkingInId === row.appointmentId}
                            onClick={() => onInitiateScheduledCheckIn(row)}
                            className="rounded-lg bg-brand-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50"
                          >
                            {checkingInId === row.appointmentId ? "..." : "Check-in"}
                          </button>
                        )}
                        {row.checkInTime && (
                          <button
                            type="button"
                            onClick={() => onPrintSlip(row)}
                            className="rounded-lg border border-gray-200 px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                          >
                            Token
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedPatient(row)}
                          className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                        >
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Patient Operational Details Drawer (No confidential clinical notes/diagnoses) */}
      {selectedPatient && (
        <div
          onClick={() => setSelectedPatient(null)}
          className="fixed inset-0 z-[80] flex justify-end bg-black/40 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
          >
            <div className="flex items-start justify-between border-b border-gray-100 pb-4 dark:border-gray-800">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                  {selectedPatient.patientName}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {selectedPatient.patientId || "Pending ID"} · {selectedPatient.referenceNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPatient(null)}
                className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                <span className="font-medium text-gray-600 dark:text-gray-300">Current Status</span>
                <WorkflowStatusBadge status={selectedPatient.workflowStatus} />
              </div>

              <div className="rounded-xl border border-gray-200 p-4 space-y-2 dark:border-gray-800">
                <h4 className="font-semibold text-gray-800 dark:text-white">Visit & Queue Information</h4>
                <div className="grid grid-cols-2 gap-2 text-gray-600 dark:text-gray-300">
                  <div>Queue ID: <strong>{selectedPatient.queueId || "—"}</strong></div>
                  <div>Visit Type: <strong>{selectedPatient.visitType}</strong></div>
                  <div>Category: <strong>{selectedPatient.patientCategory}</strong></div>
                  <div>Consult Type: <strong>{selectedPatient.consultationType}</strong></div>
                  <div>Appt Date: <FormattedDateTime value={selectedPatient.appointmentDate} mode="date" /></div>
                  <div>Appt Time: <strong>{selectedPatient.appointmentTime || "—"}</strong></div>
                  <div>Check-in: <FormattedDateTime value={selectedPatient.checkInTime} /></div>
                  <div>Wait Time: <strong>{formatMinutesLabel(selectedPatient.waitingMinutes)}</strong></div>
                  <div>Consult Start: <FormattedDateTime value={selectedPatient.consultationStartTime} /></div>
                  <div>Consult End: <FormattedDateTime value={selectedPatient.consultationEndTime} /></div>
                </div>
              </div>

              <div className="rounded-xl border border-gray-200 p-4 space-y-1.5 dark:border-gray-800">
                <h4 className="font-semibold text-gray-800 dark:text-white">Assigned Doctor & Fee</h4>
                <div>Department: <strong>{selectedPatient.department}</strong></div>
                <div>Doctor: <strong>{selectedPatient.doctor}</strong></div>
                <div>
                  Consultation Fee:{" "}
                  <strong>
                    {selectedPatient.consultationFee !== null
                      ? formatCurrency(selectedPatient.consultationFee)
                      : "—"}
                  </strong>
                </div>
                <div>
                  Invoice: <strong>{selectedPatient.invoiceNumber || "—"}</strong> · Payment:{" "}
                  <strong>{selectedPatient.paymentStatus}</strong>
                </div>
              </div>

              <div className="rounded-xl border border-gray-200 p-4 space-y-1.5 dark:border-gray-800">
                <h4 className="font-semibold text-gray-800 dark:text-white">Attendant Details</h4>
                {selectedPatient.hasAttendant ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>Name: <strong>{selectedPatient.attendantName || "—"}</strong></div>
                    <div>Phone: <strong>{selectedPatient.attendantPhone || "—"}</strong></div>
                    <div>Gender: <strong>{selectedPatient.attendantGender || "—"}</strong></div>
                    <div>Relation: <strong>{selectedPatient.attendantRelation || "—"}</strong></div>
                  </div>
                ) : (
                  <p className="text-gray-500">No attendant recorded.</p>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                {selectedPatient.checkInTime && (
                  <button
                    type="button"
                    onClick={() => onPrintSlip(selectedPatient)}
                    className="rounded-lg border border-gray-300 px-3 py-2 font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200"
                  >
                    Print Queue Token / Slip
                  </button>
                )}
                {canAccessSchedule && (
                  <button
                    type="button"
                    onClick={onOpenScheduleActions}
                    className="rounded-lg border border-gray-300 px-3 py-2 font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200"
                  >
                    Transfer / Reschedule / Cancel
                  </button>
                )}
                {canAccessBilling && (
                  <button
                    type="button"
                    onClick={onOpenBilling}
                    className="rounded-lg bg-brand-500 px-3 py-2 font-medium text-white hover:bg-brand-600"
                  >
                    Open Consultation Billing
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

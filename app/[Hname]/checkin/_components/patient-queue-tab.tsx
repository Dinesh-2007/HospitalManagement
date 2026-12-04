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
  canAccessSchedule: boolean;
};

type SortField =
  | "queue_time"
  | "patient_name"
  | "waiting_minutes"
  | "consultation_fee"
  | "workflow_status";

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
  canAccessSchedule,
}: PatientQueueTabProps) {
  const [search, setSearch] = useState("");
  const [visitTypeFilter, setVisitTypeFilter] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("");
  const [sortBy, setSortBy] = useState<SortField>("queue_time");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedPatient, setSelectedPatient] = useState<ReceptionQueueRow | null>(null);

  const handleSortToggle = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir("desc");
    }
    setPage(1);
  };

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

  const sortedQueue = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filteredQueue].sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case "patient_name":
          cmp = a.patientName.localeCompare(b.patientName);
          break;
        case "waiting_minutes":
          cmp = (a.waitingMinutes ?? -1) - (b.waitingMinutes ?? -1);
          break;
        case "consultation_fee":
          cmp = (a.consultationFee ?? -1) - (b.consultationFee ?? -1);
          break;
        case "workflow_status":
          cmp = a.workflowStatus.localeCompare(b.workflowStatus);
          break;
        case "queue_time":
        default: {
          const timeA = a.checkInTime || a.appointmentTime || a.referenceNumber || "";
          const timeB = b.checkInTime || b.appointmentTime || b.referenceNumber || "";
          cmp = timeA.localeCompare(timeB);
          if (cmp === 0) {
            cmp = Number(a.appointmentId || 0) - Number(b.appointmentId || 0);
          }
          break;
        }
      }
      return cmp * dir;
    });
  }, [filteredQueue, sortBy, sortDir]);

  const total = sortedQueue.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedQueue = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedQueue.slice(start, start + pageSize);
  }, [sortedQueue, safePage, pageSize]);

  const hasActiveFilters = Boolean(
    search ||
      selectedDepartment ||
      selectedDoctor ||
      visitTypeFilter ||
      paymentStatusFilter ||
      (quickStatusFilter && quickStatusFilter !== "All"),
  );

  return (
    <div className="space-y-4">
      {/* Filters Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-white/[0.02] sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        {/* Search Patient / Ref / Queue */}
        <div className="sm:col-span-2 lg:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Search Patient / Ref / Queue
          </label>
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search patient name, ID, mobile, ref or queue..."
            className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
          />
        </div>

        {/* Status Filter */}
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Status
          </label>
          <select
            value={quickStatusFilter || "All"}
            onChange={(e) => {
              onQuickStatusFilterChange(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            {QUICK_FILTERS.map((statusOpt) => (
              <option key={statusOpt} value={statusOpt}>
                {statusOpt === "All" ? "All Statuses" : statusOpt}
              </option>
            ))}
          </select>
        </div>

        {/* Department Filter */}
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Department
          </label>
          <select
            value={selectedDepartment}
            onChange={(e) => {
              onDepartmentChange(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>

        {/* Doctor Filter */}
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Doctor
          </label>
          <select
            value={selectedDoctor}
            onChange={(e) => {
              onDoctorChange(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            <option value="">All Doctors</option>
            {doctors.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>

        {/* Visit Type Filter */}
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Visit Type
          </label>
          <select
            value={visitTypeFilter}
            onChange={(e) => {
              setVisitTypeFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            <option value="">All Visit Types</option>
            <option value="Scheduled">Scheduled</option>
            <option value="Walk-in">Walk-in</option>
          </select>
        </div>

        {/* Payment Filter */}
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Payment
          </label>
          <select
            value={paymentStatusFilter}
            onChange={(e) => {
              setPaymentStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            <option value="">All Payment Status</option>
            <option value="Paid">Paid</option>
            <option value="Pending">Pending</option>
            <option value="Unbilled">Unbilled</option>
          </select>
        </div>

        {/* Sort By + Direction */}
        <div className="flex flex-col justify-end">
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            Sort By
          </label>
          <div className="flex h-9 items-center overflow-hidden rounded-lg border border-gray-300 bg-white dark:border-gray-700 dark:bg-gray-900">
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as SortField);
                setPage(1);
              }}
              className="h-full flex-1 bg-transparent px-2 text-xs text-gray-700 focus:outline-hidden dark:text-gray-300"
            >
              <option value="queue_time">Queue / Time</option>
              <option value="patient_name">Patient Name</option>
              <option value="waiting_minutes">Wait Time</option>
              <option value="consultation_fee">Fee</option>
              <option value="workflow_status">Status</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((prev) => (prev === "asc" ? "desc" : "asc"))}
              className="h-full border-l border-gray-300 px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
              title="Toggle sort direction"
            >
              {sortDir === "asc" ? "Asc ↑" : "Desc ↓"}
            </button>
          </div>
        </div>
      </div>

      {hasActiveFilters && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              setSearch("");
              onDepartmentChange("");
              onDoctorChange("");
              setVisitTypeFilter("");
              setPaymentStatusFilter("");
              onQuickStatusFilterChange("All");
              setPage(1);
            }}
            className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
          >
            Clear All Filters
          </button>
        </div>
      )}

      {/* Patient Queue Table */}
      <div className="w-full min-w-0 overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
        <table className="w-full min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead className="bg-gray-50 dark:bg-gray-800/50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                <button
                  type="button"
                  onClick={() => handleSortToggle("queue_time")}
                  className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                >
                  Queue / Ref {sortBy === "queue_time" && (sortDir === "asc" ? "↑" : "↓")}
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                <button
                  type="button"
                  onClick={() => handleSortToggle("patient_name")}
                  className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                >
                  Patient {sortBy === "patient_name" && (sortDir === "asc" ? "↑" : "↓")}
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Dept &amp; Doctor
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Visit &amp; Time
              </th>
              <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                <button
                  type="button"
                  onClick={() => handleSortToggle("waiting_minutes")}
                  className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                >
                  Wait {sortBy === "waiting_minutes" && (sortDir === "asc" ? "↑" : "↓")}
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                <button
                  type="button"
                  onClick={() => handleSortToggle("consultation_fee")}
                  className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                >
                  Fee / Payment {sortBy === "consultation_fee" && (sortDir === "asc" ? "↑" : "↓")}
                </button>
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                <button
                  type="button"
                  onClick={() => handleSortToggle("workflow_status")}
                  className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-white"
                >
                  Current Status {sortBy === "workflow_status" && (sortDir === "asc" ? "↑" : "↓")}
                </button>
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
            {paginatedQueue.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                  No patient check-in records match your filters.
                </td>
              </tr>
            ) : (
              paginatedQueue.map((row) => {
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

      {/* Pagination */}
      {total > 0 && (
        <div className="flex flex-col gap-3 border-t border-gray-100 pt-4 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span>
              Showing {(safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, total)} of {total} record(s)
            </span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
            >
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              Previous
            </button>
            <span className="px-2 font-semibold text-gray-800 dark:text-gray-200">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Patient Operational Details Popup Modal (No confidential clinical notes/diagnoses) */}
      {selectedPatient && (
        <div
          onClick={() => setSelectedPatient(null)}
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-y-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl animate-fadeIn dark:border-gray-800 dark:bg-gray-900"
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
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

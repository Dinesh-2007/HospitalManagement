"use client";

import { useMemo, useState } from "react";
import type { ReceptionDepartmentCard, ReceptionQueueRow } from "@/lib/api";
import {
  DepartmentIcon,
  DoctorStatusBadge,
  WorkflowStatusBadge,
  formatMinutesLabel,
} from "./shared-badges";

type DepartmentAvailabilityTabProps = {
  departments: ReceptionDepartmentCard[];
  queue: ReceptionQueueRow[];
  selectedDepartment: string;
  onSelectDepartment: (dept: string) => void;
  onAssignPatient: (dept: string, doctor: string) => void;
  onViewDoctorQueue: (dept: string, doctor: string) => void;
};

export function DepartmentAvailabilityTab({
  departments,
  queue,
  selectedDepartment,
  onSelectDepartment,
  onAssignPatient,
  onViewDoctorQueue,
}: DepartmentAvailabilityTabProps) {
  const [search, setSearch] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState<"all" | "available" | "unavailable">("all");

  const stats = useMemo(() => {
    const availableDepts = departments.filter((d) => d.isAvailable).length;
    const unavailableDepts = departments.length - availableDepts;
    const availableDocs = departments.reduce((s, d) => s + d.availableDoctors, 0);
    const totalDocs = departments.reduce((s, d) => s + d.totalDoctors, 0);
    const consultingDocs = departments.reduce((s, d) => s + d.consultingDoctors, 0);
    const waiting = departments.reduce((s, d) => s + d.patientsWaiting, 0);
    const completed = departments.reduce((s, d) => s + d.completedConsultations, 0);
    const hasOpenCap = departments.some((d) => d.isAvailable && d.remainingCapacity === null);
    const finiteCap = departments.reduce(
      (s, d) => s + (d.isAvailable && d.remainingCapacity !== null ? d.remainingCapacity : 0),
      0,
    );
    return {
      totalDepts: departments.length,
      availableDepts,
      unavailableDepts,
      availableDocs,
      totalDocs,
      consultingDocs,
      waiting,
      completed,
      capacityLabel: hasOpenCap ? "Open" : String(finiteCap),
    };
  }, [departments]);

  const filteredDepartments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return departments.filter((d) => {
      if (availabilityFilter === "available" && !d.isAvailable) return false;
      if (availabilityFilter === "unavailable" && d.isAvailable) return false;
      if (q) {
        return d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q);
      }
      return true;
    });
  }, [departments, search, availabilityFilter]);

  const activeDepartment = useMemo(() => {
    if (!selectedDepartment) return null;
    return departments.find((d) => d.name === selectedDepartment) ?? null;
  }, [departments, selectedDepartment]);

  const visibleDoctors = useMemo(() => {
    if (activeDepartment) return activeDepartment.doctors;
    return filteredDepartments.flatMap((d) => d.doctors);
  }, [activeDepartment, filteredDepartments]);

  const filteredQueue = useMemo(() => {
    if (!activeDepartment) return queue.slice(0, 10);
    return queue.filter((q) => q.department === activeDepartment.name);
  }, [activeDepartment, queue]);

  return (
    <div className="space-y-5">
      {/* Today's Department Availability Summary */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <button
          type="button"
          onClick={() => {
            onSelectDepartment("");
            setAvailabilityFilter("available");
          }}
          className={`rounded-xl border p-3 text-left transition ${
            availabilityFilter === "available" && !selectedDepartment
              ? "border-emerald-500 bg-emerald-50/70 dark:border-emerald-400 dark:bg-emerald-500/15"
              : "border-gray-200 bg-white hover:border-emerald-300 dark:border-gray-800 dark:bg-gray-900/60"
          }`}
        >
          <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
            Available Departments
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {stats.availableDepts}
            </span>
            <span className="text-xs text-gray-400">/ {stats.totalDepts}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectDepartment("");
            setAvailabilityFilter("unavailable");
          }}
          className={`rounded-xl border p-3 text-left transition ${
            availabilityFilter === "unavailable" && !selectedDepartment
              ? "border-gray-500 bg-gray-100/80 dark:border-gray-500 dark:bg-gray-800"
              : "border-gray-200 bg-white hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900/60"
          }`}
        >
          <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
            Unavailable Departments
          </div>
          <div className="mt-1 text-xl font-bold text-gray-700 dark:text-gray-300">
            {stats.unavailableDepts}
          </div>
        </button>

        <div className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
            Available Doctors
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-bold text-brand-600 dark:text-brand-400">
              {stats.availableDocs}
            </span>
            <span className="text-xs text-gray-400">/ {stats.totalDocs}</span>
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
            Consulting Now
          </div>
          <div className="mt-1 text-xl font-bold text-blue-600 dark:text-blue-400">
            {stats.consultingDocs}
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
            Patients Waiting
          </div>
          <div className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400">
            {stats.waiting}
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
            Remaining Capacity
          </div>
          <div className="mt-1 text-xl font-bold text-teal-600 dark:text-teal-400">
            {stats.capacityLabel}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onSelectDepartment("");
              setAvailabilityFilter("all");
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              !selectedDepartment && availabilityFilter === "all"
                ? "bg-brand-500 text-white"
                : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            }`}
          >
            All Departments ({stats.totalDepts})
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectDepartment("");
              setAvailabilityFilter("available");
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              !selectedDepartment && availabilityFilter === "available"
                ? "bg-emerald-600 text-white"
                : "border border-gray-200 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-gray-700 dark:bg-gray-800 dark:text-emerald-400"
            }`}
          >
            Available Today ({stats.availableDepts})
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectDepartment("");
              setAvailabilityFilter("unavailable");
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              !selectedDepartment && availabilityFilter === "unavailable"
                ? "bg-gray-700 text-white"
                : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
            }`}
          >
            Unavailable ({stats.unavailableDepts})
          </button>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            Click any card to inspect its doctors and waiting patients
          </span>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search departments..."
          className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-800 placeholder:text-gray-400 focus:border-brand-400 focus:outline-hidden dark:border-gray-700 dark:bg-gray-800 dark:text-white sm:w-64"
        />
      </div>

      {/* Department Cards Grid */}
      {filteredDepartments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-sm text-gray-500 dark:border-gray-800 dark:text-gray-400">
          No departments found.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredDepartments.map((dept) => {
            const isSelected = selectedDepartment === dept.name;
            return (
              <button
                key={dept.name}
                type="button"
                onClick={() => onSelectDepartment(isSelected ? "" : dept.name)}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                  isSelected
                    ? "border-brand-500 bg-brand-50/70 ring-2 ring-brand-500/20 dark:border-brand-400 dark:bg-brand-500/15"
                    : dept.isAvailable
                      ? "border-gray-200 bg-white hover:border-brand-300 dark:border-gray-800 dark:bg-gray-900/60 dark:hover:border-gray-700"
                      : "border-gray-200 bg-gray-50/80 opacity-80 hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900/30"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        isSelected
                          ? "bg-brand-500 text-white"
                          : dept.isAvailable
                            ? "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400"
                            : "bg-gray-200 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                      }`}
                    >
                      <DepartmentIcon name={dept.name} />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                        {dept.name}
                      </div>
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">
                        {dept.doctorsScheduledToday} scheduled today
                      </div>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      dept.isAvailable
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                    }`}
                  >
                    {dept.isAvailable ? "Accepting" : "Unavailable"}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-x-2 gap-y-2 border-t border-gray-100 pt-2.5 text-[11px] dark:border-gray-800">
                  <div>
                    <span className="block text-gray-400">Total Docs</span>
                    <span className="font-semibold text-gray-800 dark:text-gray-200">{dept.totalDoctors}</span>
                  </div>
                  <div>
                    <span className="block text-gray-400">Available</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">{dept.availableDoctors}</span>
                  </div>
                  <div>
                    <span className="block text-gray-400">Consulting</span>
                    <span className="font-semibold text-blue-600 dark:text-blue-400">{dept.consultingDoctors}</span>
                  </div>
                  <div>
                    <span className="block text-gray-400">Waiting</span>
                    <span className="font-semibold text-amber-600 dark:text-amber-400">{dept.patientsWaiting}</span>
                  </div>
                  <div>
                    <span className="block text-gray-400">Completed</span>
                    <span className="font-semibold text-teal-600 dark:text-teal-400">{dept.completedConsultations}</span>
                  </div>
                  <div>
                    <span className="block text-gray-400">Capacity</span>
                    <span className="font-semibold text-gray-800 dark:text-gray-200">
                      {dept.remainingCapacity === null ? "Open" : dept.remainingCapacity}
                    </span>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between text-[10px] text-gray-400 dark:text-gray-500">
                  <span>Unavailable: {dept.unavailableDoctors}</span>
                  <span>Avg Wait: {formatMinutesLabel(dept.averageWaitingMinutes)}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Doctors in Selected Department */}
      <div className="rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-white">
            {activeDepartment ? `Doctors in ${activeDepartment.name}` : "All Department Doctors"}
          </h3>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {visibleDoctors.length} doctor(s)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
            <thead className="bg-gray-50 dark:bg-gray-800/80">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium text-gray-600 dark:text-gray-300">Doctor</th>
                <th className="px-4 py-2.5 text-left font-medium text-gray-600 dark:text-gray-300">Department</th>
                <th className="px-4 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Assigned</th>
                <th className="px-4 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Waiting</th>
                <th className="px-4 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Completed</th>
                <th className="px-4 py-2.5 text-center font-medium text-gray-600 dark:text-gray-300">Remaining</th>
                <th className="px-4 py-2.5 text-left font-medium text-gray-600 dark:text-gray-300">Status</th>
                <th className="px-4 py-2.5 text-right font-medium text-gray-600 dark:text-gray-300">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {visibleDoctors.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                    No doctors found for this selection.
                  </td>
                </tr>
              ) : (
                visibleDoctors.map((doc) => (
                  <tr key={`${doc.department}-${doc.name}`} className="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900 dark:text-white">{doc.name}</div>
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">
                        {[doc.specialization, doc.consultationHours].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{doc.department}</td>
                    <td className="px-4 py-3 text-center">{doc.totalAssigned}</td>
                    <td className="px-4 py-3 text-center font-semibold text-amber-600 dark:text-amber-400">{doc.waiting}</td>
                    <td className="px-4 py-3 text-center text-teal-600 dark:text-teal-400">{doc.completed}</td>
                    <td className="px-4 py-3 text-center font-semibold">
                      {doc.remainingCapacity === null ? "Open" : doc.remainingCapacity}
                    </td>
                    <td className="px-4 py-3">
                      <DoctorStatusBadge status={doc.availabilityStatus} reason={doc.availabilityReason} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onViewDoctorQueue(doc.department, doc.name)}
                          className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                        >
                          Queue
                        </button>
                        <button
                          type="button"
                          disabled={!doc.acceptingNewPatients}
                          onClick={() => onAssignPatient(doc.department, doc.name)}
                          className="rounded-lg bg-brand-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Assign Walk-in
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Filtered Department Patient Queue Preview */}
      {activeDepartment && (
        <div className="rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800">
            <h3 className="text-sm font-semibold text-gray-800 dark:text-white">
              Patients in {activeDepartment.name}
            </h3>
            <span className="text-xs text-gray-500">{filteredQueue.length} visit(s)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
              <thead className="bg-gray-50 dark:bg-gray-800/80">
                <tr>
                  <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Queue</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Patient</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Doctor</th>
                  <th className="px-4 py-2 text-center font-medium text-gray-600 dark:text-gray-300">Wait</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Current Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredQueue.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
                      No patients recorded in {activeDepartment.name} for this date.
                    </td>
                  </tr>
                ) : (
                  filteredQueue.map((q) => (
                    <tr key={q.appointmentId}>
                      <td className="px-4 py-2 font-mono font-semibold">{q.queueId || "—"}</td>
                      <td className="px-4 py-2">
                        <div className="font-medium text-gray-900 dark:text-white">{q.patientName}</div>
                        <div className="text-[11px] text-gray-500">{q.patientId || q.referenceNumber}</div>
                      </td>
                      <td className="px-4 py-2">{q.doctor}</td>
                      <td className="px-4 py-2 text-center">{formatMinutesLabel(q.waitingMinutes)}</td>
                      <td className="px-4 py-2">
                        <WorkflowStatusBadge status={q.workflowStatus} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

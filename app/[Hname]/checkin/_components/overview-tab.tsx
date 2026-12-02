"use client";

import type {
  ReceptionAlert,
  ReceptionDashboardResponse,
} from "@/lib/api";
import {
  DepartmentIcon,
  DoctorStatusBadge,
  formatMinutesLabel,
} from "./shared-badges";

export type ReceptionTabKey =
  | "overview"
  | "departments"
  | "doctors"
  | "queue"
  | "report";

type OverviewTabProps = {
  data: ReceptionDashboardResponse;
  hname: string;
  canAccess: (key: string) => boolean;
  isAdmin: boolean;
  onNavigateTab: (
    tab: ReceptionTabKey,
    filters?: { department?: string; doctor?: string; queueFilter?: string },
  ) => void;
  onOpenWalkIn: (dept?: string, doctor?: string) => void;
  onOpenBookAppointment: () => void;
  onOpenPatientSearch: () => void;
  onNavigateRoute: (path: string) => void;
};

export function OverviewTab({
  data,
  canAccess,
  isAdmin,
  onNavigateTab,
  onOpenWalkIn,
  onOpenBookAppointment,
  onOpenPatientSearch,
  onNavigateRoute,
}: OverviewTabProps) {
  const { summary, departments, doctors, alerts } = data;
  const allow = (key: string) => isAdmin || canAccess(key);

  const primaryCards = [
    {
      label: "Doctors Available",
      value: summary.doctorsAvailable,
      sub: `${summary.totalDoctorsScheduled} scheduled · ${summary.doctorsConsulting} consulting`,
      accent: "text-emerald-600 dark:text-emerald-400",
      onClick: () => onNavigateTab("doctors"),
    },
    {
      label: "Patients Waiting",
      value: summary.patientsWaiting,
      sub: `Avg wait: ${formatMinutesLabel(summary.averageWaitingMinutes)}`,
      accent: "text-amber-600 dark:text-amber-400",
      onClick: () => onNavigateTab("queue", { queueFilter: "Waiting" }),
    },
    {
      label: "In Consultation",
      value: summary.patientsInConsultation,
      sub: `${summary.doctorsConsulting} active doctor(s)`,
      accent: "text-blue-600 dark:text-blue-400",
      onClick: () => onNavigateTab("queue", { queueFilter: "In Consultation" }),
    },
    {
      label: "Checked-in Today",
      value: summary.totalCheckedIn,
      sub: `${summary.totalScheduledAppointments} scheduled · ${summary.totalWalkIns} walk-in`,
      accent: "text-brand-600 dark:text-brand-400",
      onClick: () => onNavigateTab("queue", { queueFilter: "Checked-in" }),
    },
    {
      label: "Completed Consultations",
      value: summary.completedConsultations,
      sub: `${summary.patientsYetToArrive} yet to arrive`,
      accent: "text-teal-600 dark:text-teal-400",
      onClick: () => onNavigateTab("queue", { queueFilter: "Completed" }),
    },
  ];

  const secondaryStats = [
    { label: "Available Depts", value: `${summary.availableDepartments}/${summary.totalDepartments}`, onClick: () => onNavigateTab("departments") },
    { label: "Scheduled Today", value: summary.totalDoctorsScheduled, onClick: () => onNavigateTab("doctors") },
    { label: "Doctors Consulting", value: summary.doctorsConsulting, onClick: () => onNavigateTab("doctors") },
    { label: "Doctors Unavailable", value: summary.doctorsUnavailable, onClick: () => onNavigateTab("doctors") },
    { label: "Scheduled Appts", value: summary.totalScheduledAppointments, onClick: () => onNavigateTab("queue", { queueFilter: "Scheduled" }) },
    { label: "Walk-in Patients", value: summary.totalWalkIns, onClick: () => onNavigateTab("queue", { queueFilter: "Walk-ins" }) },
    { label: "Yet to Arrive", value: summary.patientsYetToArrive, onClick: () => onNavigateTab("queue", { queueFilter: "Yet to Arrive" }) },
    { label: "Cancelled", value: summary.cancelledAppointments, onClick: () => onNavigateTab("queue", { queueFilter: "Cancelled" }) },
    { label: "No-show", value: summary.noShowPatients, onClick: () => onNavigateTab("queue", { queueFilter: "No-show" }) },
    { label: "Avg Wait Time", value: formatMinutesLabel(summary.averageWaitingMinutes), onClick: () => onNavigateTab("queue") },
  ];

  const quickActions = [
    { label: "Add Walk-in Check-in", show: true, onClick: () => onOpenWalkIn(), primary: true },
    { label: "Book Appointment", show: true, onClick: onOpenBookAppointment },
    { label: "Register New Patient", show: allow("/patient-registration"), onClick: () => onNavigateRoute("/patient-registration") },
    { label: "Search Patient", show: true, onClick: onOpenPatientSearch },
    { label: "Patient Vitals", show: allow("/patient-vitals"), onClick: () => onNavigateRoute("/patient-vitals") },
    { label: "Doctor Consultation", show: allow("/doctor-consultation"), onClick: () => onNavigateRoute("/doctor-consultation") },
    { label: "Doctor Schedule", show: allow("/doctor-schedule"), onClick: () => onNavigateRoute("/doctor-schedule") },
    { label: "OPD Queue", show: allow("/queue-management/out-patient"), onClick: () => onNavigateRoute("/queue-management/out-patient") },
    { label: "Consultation Billing", show: allow("/billing/consultation-billing"), onClick: () => onNavigateRoute("/billing/consultation-billing") },
    {
      label: "Daily Closing Report",
      show: allow("/billing/consultation-billing") || allow("/bed-management/reports"),
      onClick: () => onNavigateTab("report"),
    },
  ].filter((a) => a.show);

  const handleAlertClick = (alert: ReceptionAlert) => {
    onNavigateTab(alert.targetTab, {
      department: alert.department,
      doctor: alert.doctor,
      queueFilter: alert.statusFilter,
    });
  };

  return (
    <div className="space-y-5">
      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {primaryCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.onClick}
            className="rounded-xl border border-gray-200 bg-white p-4 text-left transition hover:border-brand-300 hover:shadow-sm dark:border-gray-800 dark:bg-gray-900/60 dark:hover:border-brand-500/40"
          >
            <div className="text-xs font-medium text-gray-500 dark:text-gray-400">
              {card.label}
            </div>
            <div className={`mt-1.5 text-2xl font-bold ${card.accent}`}>
              {card.value}
            </div>
            <div className="mt-1 truncate text-[11px] text-gray-500 dark:text-gray-400">
              {card.sub}
            </div>
          </button>
        ))}
      </div>

      {/* Compact Secondary Metrics Bar */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-gray-200 bg-gray-50/70 p-3 sm:grid-cols-5 lg:grid-cols-10 dark:border-gray-800 dark:bg-gray-900/40">
        {secondaryStats.map((stat) => (
          <button
            key={stat.label}
            type="button"
            onClick={stat.onClick}
            className="rounded-lg px-2 py-1.5 text-left transition hover:bg-white dark:hover:bg-gray-800"
          >
            <div className="truncate text-[10px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
              {stat.label}
            </div>
            <div className="mt-0.5 text-sm font-bold text-gray-900 dark:text-white">
              {stat.value}
            </div>
          </button>
        ))}
      </div>

      {/* Quick Actions & Operational Alerts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-white">
            Quick Actions
          </h3>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            Frequent reception workflows
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {quickActions.map((act) => (
              <button
                key={act.label}
                type="button"
                onClick={act.onClick}
                className={`rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                  act.primary
                    ? "bg-brand-500 text-white hover:bg-brand-600"
                    : "border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                }`}
              >
                {act.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 lg:col-span-2 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-gray-800 dark:text-white">
                Operational Alerts
              </h3>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Click an alert to filter affected departments, doctors, or patients
              </p>
            </div>
            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300">
              {alerts.length}
            </span>
          </div>
          {alerts.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-gray-200 py-6 text-center text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
              All departments and queues are running normally.
            </div>
          ) : (
            <div className="mt-3 max-h-44 space-y-2 overflow-y-auto pr-1">
              {alerts.map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => handleAlertClick(alert)}
                  className={`flex w-full items-start justify-between gap-3 rounded-lg border px-3 py-2 text-left transition ${
                    alert.severity === "critical"
                      ? "border-rose-200 bg-rose-50/70 hover:bg-rose-50 dark:border-rose-900/50 dark:bg-rose-950/20"
                      : alert.severity === "warning"
                        ? "border-amber-200 bg-amber-50/70 hover:bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/20"
                        : "border-blue-200 bg-blue-50/60 hover:bg-blue-50 dark:border-blue-900/50 dark:bg-blue-950/20"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-gray-900 dark:text-white">
                      {alert.title}
                    </div>
                    <div className="truncate text-[11px] text-gray-600 dark:text-gray-300">
                      {alert.message}
                    </div>
                  </div>
                  <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    {alert.type} →
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Snapshots: Department Availability & Doctor Live Status */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-800 dark:text-white">
              Department Availability
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab("departments")}
              className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
            >
              Open Full View →
            </button>
          </div>
          {departments.length === 0 ? (
            <p className="py-6 text-center text-xs text-gray-500">
              No departments configured yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {departments.slice(0, 6).map((dept) => (
                <button
                  key={dept.name}
                  type="button"
                  onClick={() =>
                    onNavigateTab("departments", { department: dept.name })
                  }
                  className="flex items-center justify-between rounded-lg border border-gray-200 p-3 text-left transition hover:border-brand-300 dark:border-gray-800 dark:hover:border-gray-700"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400">
                      <DepartmentIcon name={dept.name} />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-gray-900 dark:text-white">
                        {dept.name}
                      </div>
                      <div className="text-[11px] text-gray-500 dark:text-gray-400">
                        {dept.availableDoctors}/{dept.totalDoctors} avail · {dept.patientsWaiting} waiting
                      </div>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      dept.isAvailable
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                    }`}
                  >
                    {dept.remainingCapacity === null ? "Open" : `${dept.remainingCapacity} left`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-800 dark:text-white">
              Doctor Live Status
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab("doctors")}
              className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
            >
              Open Full View →
            </button>
          </div>
          {doctors.length === 0 ? (
            <p className="py-6 text-center text-xs text-gray-500">
              No doctors configured yet.
            </p>
          ) : (
            <div className="space-y-2">
              {doctors.slice(0, 6).map((doc) => (
                <div
                  key={doc.name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 px-3 py-2 dark:border-gray-800"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-gray-900 dark:text-white">
                      {doc.name}
                    </div>
                    <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">
                      {doc.department} · {doc.waiting} waiting
                      {doc.currentPatientName ? ` · Consulting: ${doc.currentPatientName}` : ""}
                    </div>
                  </div>
                  <DoctorStatusBadge status={doc.availabilityStatus} reason={doc.availabilityReason} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

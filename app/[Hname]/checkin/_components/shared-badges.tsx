"use client";

import type { OperationalDoctorStatus, WorkflowStatus } from "@/lib/api";

export function formatMinutesLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "—";
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function DoctorStatusBadge({
  status,
  reason,
}: {
  status: OperationalDoctorStatus;
  reason?: string;
}) {
  const styles: Record<OperationalDoctorStatus, string> = {
    Available:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
    "Currently Consulting":
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30",
    "On Break":
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    "Not Yet Started":
      "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30",
    "Off Duty":
      "bg-slate-100 text-slate-600 border-slate-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700",
    Unavailable:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30",
    "Appointment Limit Reached":
      "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30",
  };

  return (
    <span
      title={reason || status}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${styles[status]}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          status === "Available"
            ? "bg-emerald-500"
            : status === "Currently Consulting"
              ? "bg-blue-500 animate-pulse"
              : status === "On Break"
                ? "bg-amber-500"
                : status === "Not Yet Started"
                  ? "bg-indigo-500"
                  : status === "Appointment Limit Reached"
                    ? "bg-orange-500"
                    : status === "Unavailable"
                      ? "bg-rose-500"
                      : "bg-slate-400"
        }`}
      />
      {status}
    </span>
  );
}

export function WorkflowStatusBadge({ status }: { status: WorkflowStatus }) {
  const styles: Record<WorkflowStatus, string> = {
    Scheduled: "bg-slate-100 text-slate-700 dark:bg-gray-800 dark:text-gray-300",
    "Checked-in": "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
    "Vitals Pending": "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    "Waiting for Consultation": "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
    "In Consultation": "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
    "Consultation Completed": "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    "Walked-out": "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
    Cancelled: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    "No-show": "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300",
    Transferred: "bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${styles[status]}`}
    >
      {status}
    </span>
  );
}

export function DepartmentIcon({ name, className = "h-4 w-4" }: { name: string; className?: string }) {
  const lower = name.toLowerCase();
  if (lower.includes("cardio") || lower.includes("heart")) {
    return (
      <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
      </svg>
    );
  }
  if (lower.includes("neuro") || lower.includes("psych")) {
    return (
      <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
      </svg>
    );
  }
  if (lower.includes("ortho") || lower.includes("dental") || lower.includes("surg")) {
    return (
      <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
      </svg>
    );
  }
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
    </svg>
  );
}

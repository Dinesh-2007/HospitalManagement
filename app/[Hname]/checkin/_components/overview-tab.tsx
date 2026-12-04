"use client";

import type { ReceptionDashboardResponse } from "@/lib/api";
import { formatMinutesLabel } from "./shared-badges";

export type ReceptionTabKey =
  | "overview"
  | "departments"
  | "doctors"
  | "queue"
  | "report"
  | "billing";

type OverviewTabProps = {
  data: ReceptionDashboardResponse;
  onNavigateTab: (
    tab: ReceptionTabKey,
    filters?: { department?: string; doctor?: string; queueFilter?: string },
  ) => void;
};

export function OverviewTab({
  data,
  onNavigateTab,
}: OverviewTabProps) {
  const { summary } = data;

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

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
  );
}

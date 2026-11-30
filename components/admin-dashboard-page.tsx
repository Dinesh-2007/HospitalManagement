"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useHospitalCurrency } from "./context/HospitalCurrencyContext";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { useRBAC } from "./context/RBACContext";
import { formatDateOnly, formatDateTime, formatTimeOnly } from "@/lib/date-format";
import { fetchAdminDashboard, type AdminDashboardData } from "@/lib/api";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";

const DASHBOARD_TOPICS = [
  "appointments",
  "vitals",
  "consultations",
  "pharmacy",
  "billing",
  "infrastructure",
] as const;

type MetricKey =
  | "appointments"
  | "walkIns"
  | "doctors"
  | "outpatients"
  | "inpatients"
  | "exited"
  | "pharmacy"
  | "revenue";

type MetricCardConfig = {
  key: MetricKey;
  title: string;
  value: string;
  subtitle: string;
  accentClass: string;
  iconBgClass: string;
};

function StatusBadge({ status }: { status: string }) {
  const normalized = status.trim().toLowerCase();
  let cls = "bg-slate-100 text-slate-700 dark:bg-gray-800 dark:text-gray-300";

  if (
    normalized === "completed" ||
    normalized === "paid" ||
    normalized === "dispensed" ||
    normalized === "consultation completed" ||
    normalized === "op completed"
  ) {
    cls =
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300";
  } else if (
    normalized === "checked in" ||
    normalized === "vitals" ||
    normalized === "conslt" ||
    normalized === "in consultation (draft)" ||
    normalized === "ip discharged"
  ) {
    cls = "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300";
  } else if (
    normalized === "scheduled" ||
    normalized === "rescheduled" ||
    normalized === "pending" ||
    normalized === "partially paid" ||
    normalized === "partially returned"
  ) {
    cls = "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300";
  } else if (normalized === "returned" || normalized === "cancelled") {
    cls = "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  }

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}
    >
      {status}
    </span>
  );
}

export function AdminDashboardPage({
  initialHname,
}: {
  initialHname?: string | null;
}) {
  const params = useParams();
  const hname = decodeURIComponent(
    String(params?.Hname ?? initialHname ?? "").trim(),
  );

  const { formatCurrency } = useHospitalCurrency();
  const { timezone } = useHospitalTimezone();
  const { username: rbacUser, role: rbacRole } = useRBAC();

  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [selectedMetric, setSelectedMetric] =
    useState<MetricKey>("appointments");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const detailRef = useRef<HTMLDivElement | null>(null);

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (!hname) return;
      if (!silent) setIsLoading(true);
      else setIsRefreshing(true);
      setErrorMsg("");

      try {
        const res = await fetchAdminDashboard(hname);
        setData(res);
      } catch (err) {
        if (!silent) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Failed to load admin dashboard.",
          );
        }
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [hname],
  );

  useEffect(() => {
    if (!hname) return;
    const t = window.setTimeout(() => {
      void loadDashboard(false);
    }, 0);
    return () => window.clearTimeout(t);
  }, [hname, loadDashboard]);

  useLiveRefresh(hname, DASHBOARD_TOPICS, () => loadDashboard(true));

  const handleSelectCard = (key: MetricKey) => {
    setSelectedMetric(key);
    setSearchQuery("");
    setStatusFilter("ALL");
    detailRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const staffName = data?.staff.username || rbacUser || "Admin";
  const staffRole = data?.staff.role || rbacRole || "Admin";

  const cards: MetricCardConfig[] = useMemo(() => {
    const c = data?.counts;
    return [
      {
        key: "appointments",
        title: "Appointments Today",
        value: String(c?.appointmentsToday ?? 0),
        subtitle: `${c?.scheduledToday ?? 0} Scheduled · ${c?.walkInsToday ?? 0} Walk-In`,
        accentClass: "text-brand-600 dark:text-brand-400",
        iconBgClass:
          "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400",
      },
      {
        key: "walkIns",
        title: "Walk-Ins Till Now",
        value: String(c?.walkInsToday ?? 0),
        subtitle: "Registered walk-ins today",
        accentClass: "text-violet-600 dark:text-violet-400",
        iconBgClass:
          "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400",
      },
      {
        key: "doctors",
        title: "Doctors Available Today",
        value: String(c?.doctorsAvailableToday ?? 0),
        subtitle: data?.dayName ? `On duty (${data.dayName})` : "Scheduled today",
        accentClass: "text-emerald-600 dark:text-emerald-400",
        iconBgClass:
          "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
      },
      {
        key: "outpatients",
        title: "Outpatients (OP)",
        value: String(c?.outpatientsToday ?? 0),
        subtitle: "OP visits today",
        accentClass: "text-sky-600 dark:text-sky-400",
        iconBgClass:
          "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400",
      },
      {
        key: "inpatients",
        title: "Inpatients (IP)",
        value: String(c?.inpatientsActive ?? 0),
        subtitle: "Currently admitted in beds",
        accentClass: "text-indigo-600 dark:text-indigo-400",
        iconBgClass:
          "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400",
      },
      {
        key: "exited",
        title: "Exited / Discharged",
        value: String(c?.exitedToday ?? 0),
        subtitle: "OP completed + IP discharged",
        accentClass: "text-teal-600 dark:text-teal-400",
        iconBgClass:
          "bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400",
      },
      {
        key: "pharmacy",
        title: "Pharmacy Today",
        value: String(c?.pharmacyToday ?? 0),
        subtitle: `${c?.pendingPrescriptionsToday ?? 0} Pending Rx in queue`,
        accentClass: "text-amber-600 dark:text-amber-400",
        iconBgClass:
          "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
      },
      {
        key: "revenue",
        title: "Revenue Today",
        value: formatCurrency(c?.revenuePaidToday ?? 0),
        subtitle: `${formatCurrency(c?.revenuePendingToday ?? 0)} pending`,
        accentClass: "text-emerald-600 dark:text-emerald-400",
        iconBgClass:
          "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
      },
    ];
  }, [data, formatCurrency]);

  const activeMeta =
    cards.find((c) => c.key === selectedMetric) ?? cards[0];

  const renderMetricIcon = (key: MetricKey) => {
    switch (key) {
      case "appointments":
        return (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        );
      case "walkIns":
        return (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
          </svg>
        );
      case "doctors":
        return (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0zm6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        );
      case "outpatients":
        return (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        );
      case "inpatients":
        return (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
          </svg>
        );
      case "exited":
        return (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        );
      case "pharmacy":
        return (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
          </svg>
        );
      case "revenue":
        return (
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        );
    }
  };

  const q = searchQuery.trim().toLowerCase();

  const statusOptions = useMemo(() => {
    if (!data) return [];
    switch (selectedMetric) {
      case "appointments":
        return ["ALL", "Scheduled", "Checked In", "Vitals", "Conslt", "Pharmacy", "Completed"];
      case "exited":
        return ["ALL", "OP Completed", "IP Discharged"];
      case "pharmacy":
        return ["ALL", "Consultation", "Walk-In"];
      case "revenue":
        return ["ALL", "Paid", "Pending"];
      default:
        return [];
    }
  }, [data, selectedMetric]);

  const filteredAppointments = useMemo(() => {
    const list =
      selectedMetric === "walkIns"
        ? (data?.lists.walkIns ?? [])
        : (data?.lists.appointments ?? []);
    return list.filter((a) => {
      if (statusFilter !== "ALL" && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.patientName.toLowerCase().includes(q) ||
        a.token.toLowerCase().includes(q) ||
        a.doctor.toLowerCase().includes(q) ||
        a.department.toLowerCase().includes(q) ||
        a.patientPhone.toLowerCase().includes(q)
      );
    });
  }, [data, selectedMetric, statusFilter, q]);

  const filteredDoctors = useMemo(() => {
    const list = data?.lists.doctors ?? [];
    if (!q) return list;
    return list.filter(
      (d) =>
        d.doctorName.toLowerCase().includes(q) ||
        d.department.toLowerCase().includes(q) ||
        d.timeRanges.toLowerCase().includes(q) ||
        d.roomNo.toLowerCase().includes(q),
    );
  }, [data, q]);

  const filteredOutpatients = useMemo(() => {
    const list = data?.lists.outpatients ?? [];
    if (!q) return list;
    return list.filter(
      (o) =>
        o.patientName.toLowerCase().includes(q) ||
        o.token.toLowerCase().includes(q) ||
        o.doctor.toLowerCase().includes(q) ||
        o.department.toLowerCase().includes(q) ||
        o.stage.toLowerCase().includes(q),
    );
  }, [data, q]);

  const filteredInpatients = useMemo(() => {
    const list = data?.lists.inpatients ?? [];
    if (!q) return list;
    return list.filter(
      (ip) =>
        ip.patientName.toLowerCase().includes(q) ||
        ip.patientId.toLowerCase().includes(q) ||
        ip.department.toLowerCase().includes(q) ||
        ip.ward.toLowerCase().includes(q) ||
        ip.bed.toLowerCase().includes(q),
    );
  }, [data, q]);

  const filteredExited = useMemo(() => {
    const list = data?.lists.exited ?? [];
    return list.filter((e) => {
      if (statusFilter !== "ALL" && e.exitType !== statusFilter) return false;
      if (!q) return true;
      return (
        e.patientName.toLowerCase().includes(q) ||
        e.patientId.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.detail.toLowerCase().includes(q) ||
        e.tokenOrBed.toLowerCase().includes(q)
      );
    });
  }, [data, statusFilter, q]);

  const filteredPharmacy = useMemo(() => {
    const list = data?.lists.pharmacy ?? [];
    return list.filter((p) => {
      if (statusFilter !== "ALL" && p.source !== statusFilter) return false;
      if (!q) return true;
      return (
        p.patientName.toLowerCase().includes(q) ||
        p.token.toLowerCase().includes(q) ||
        p.patientPhone.toLowerCase().includes(q)
      );
    });
  }, [data, statusFilter, q]);

  const filteredRevenue = useMemo(() => {
    const list = data?.lists.revenue ?? [];
    return list.filter((r) => {
      if (statusFilter !== "ALL" && r.paymentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.patientName.toLowerCase().includes(q) ||
        r.token.toLowerCase().includes(q) ||
        r.billingType.toLowerCase().includes(q)
      );
    });
  }, [data, statusFilter, q]);

  const activeCount = useMemo(() => {
    switch (selectedMetric) {
      case "appointments":
      case "walkIns":
        return filteredAppointments.length;
      case "doctors":
        return filteredDoctors.length;
      case "outpatients":
        return filteredOutpatients.length;
      case "inpatients":
        return filteredInpatients.length;
      case "exited":
        return filteredExited.length;
      case "pharmacy":
        return filteredPharmacy.length;
      case "revenue":
        return filteredRevenue.length;
    }
  }, [
    selectedMetric,
    filteredAppointments.length,
    filteredDoctors.length,
    filteredOutpatients.length,
    filteredInpatients.length,
    filteredExited.length,
    filteredPharmacy.length,
    filteredRevenue.length,
  ]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white px-6 py-5 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-gray-800 dark:bg-gray-900">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
              Welcome, {staffName}
            </h1>
            <span className="inline-flex items-center rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200 dark:bg-brand-500/15 dark:text-brand-300 dark:ring-brand-500/30">
              {staffRole}
            </span>
          </div>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {hname} · Live Operations Overview
            {data?.today ? ` · ${data.dayName}, ${formatDateOnly(data.today)}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Sync
          </span>
          <button
            type="button"
            onClick={() => void loadDashboard(true)}
            disabled={isLoading || isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            {isRefreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* 8 Interactive KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => {
          const isSelected = selectedMetric === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => handleSelectCard(card.key)}
              className={`group flex flex-col justify-between rounded-2xl border p-5 text-left transition-all ${
                isSelected
                  ? "border-brand-500 bg-white ring-2 ring-brand-500/20 shadow-md dark:border-brand-400 dark:bg-gray-900"
                  : "border-gray-200 bg-white shadow-xs hover:border-brand-300 hover:shadow-sm dark:border-gray-800 dark:bg-gray-900 dark:hover:border-gray-700"
              }`}
            >
              <div className="flex w-full items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    {card.title}
                  </p>
                  <p className={`mt-2 text-3xl font-bold tracking-tight ${card.accentClass}`}>
                    {isLoading && !data ? "—" : card.value}
                  </p>
                </div>
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.iconBgClass}`}
                >
                  {renderMetricIcon(card.key)}
                </div>
              </div>

              <div className="mt-4 flex w-full items-center justify-between border-t border-gray-100 pt-3 text-xs dark:border-gray-800">
                <span className="truncate text-gray-500 dark:text-gray-400">
                  {card.subtitle}
                </span>
                <span
                  className={`shrink-0 font-semibold transition ${
                    isSelected
                      ? "text-brand-600 dark:text-brand-400"
                      : "text-gray-400 group-hover:text-brand-600 dark:group-hover:text-brand-400"
                  }`}
                >
                  {isSelected ? "Viewing" : "View →"}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Drill-Down Detail Panel */}
      <div
        ref={detailRef}
        className="rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900"
      >
        <div className="flex flex-col gap-3 border-b border-gray-200 px-6 py-4 lg:flex-row lg:items-center lg:justify-between dark:border-gray-800">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                {activeMeta.title}
              </h2>
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                {activeCount}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              {activeMeta.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {statusOptions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {statusOptions.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setStatusFilter(opt)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      statusFilter === opt
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}

            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter records..."
              className="h-9 w-56 rounded-xl border border-gray-300 bg-white px-3 text-xs text-gray-900 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:bg-gray-950 dark:text-white"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          {isLoading && !data ? (
            <p className="px-6 py-12 text-center text-sm text-gray-500">
              Loading live hospital data...
            </p>
          ) : selectedMetric === "doctors" ? (
            <table className="min-w-full divide-y divide-gray-200 text-left text-xs dark:divide-gray-800">
              <thead className="bg-gray-50 font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3">Doctor Name</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Time Range Available</th>
                  <th className="px-4 py-3">Slot Duration</th>
                  <th className="px-4 py-3">Room No</th>
                  <th className="px-4 py-3 text-right">Today&apos;s Appointments</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredDoctors.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-gray-500">
                      No doctor schedules active for {data?.dayName || "today"}.
                    </td>
                  </tr>
                ) : (
                  filteredDoctors.map((doc) => (
                    <tr key={doc.doctorName} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                      <td className="px-4 py-3 font-semibold text-gray-900 dark:text-white">
                        {doc.doctorName}
                        {doc.code && (
                          <span className="ml-2 text-[11px] font-normal text-gray-500">
                            ({doc.code})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {doc.department}
                      </td>
                      <td className="px-4 py-3 font-medium text-emerald-700 dark:text-emerald-300">
                        {doc.timeRanges}
                      </td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">
                        {doc.slotMinutes ? `${doc.slotMinutes} min` : "—"}
                      </td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">
                        {doc.roomNo}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-gray-900 dark:text-white">
                        {doc.appointmentsCount}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : selectedMetric === "appointments" || selectedMetric === "walkIns" ? (
            <table className="min-w-full divide-y divide-gray-200 text-left text-xs dark:divide-gray-800">
              <thead className="bg-gray-50 font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Doctor</th>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredAppointments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-gray-500">
                      No matching {selectedMetric === "walkIns" ? "walk-ins" : "appointments"} today.
                    </td>
                  </tr>
                ) : (
                  filteredAppointments.map((a) => {
                    const isWalkIn =
                      a.patientType.toLowerCase() === "walk-in" ||
                      a.patientType.toLowerCase() === "walk in";
                    return (
                      <tr key={a.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                        <td className="px-4 py-3 font-mono font-semibold text-gray-900 dark:text-white">
                          {a.token}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-gray-900 dark:text-white">
                            {a.patientName}
                          </div>
                          {a.patientPhone && (
                            <div className="text-[11px] text-gray-500">
                              {a.patientPhone}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              isWalkIn
                                ? "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300"
                                : "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300"
                            }`}
                          >
                            {isWalkIn ? "Walk-In" : "Scheduled"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                          {a.department}
                        </td>
                        <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                          {a.doctor}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-gray-600 dark:text-gray-400">
                          {a.time || (a.checkInTime ? formatTimeOnly(a.checkInTime, timezone) : "—")}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={a.status} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : selectedMetric === "outpatients" ? (
            <table className="min-w-full divide-y divide-gray-200 text-left text-xs dark:divide-gray-800">
              <thead className="bg-gray-50 font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Visit Type</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Doctor</th>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Current Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredOutpatients.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-gray-500">
                      No outpatients recorded today.
                    </td>
                  </tr>
                ) : (
                  filteredOutpatients.map((op) => (
                    <tr key={op.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                      <td className="px-4 py-3 font-mono font-semibold text-gray-900 dark:text-white">
                        {op.token}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-gray-900 dark:text-white">
                          {op.patientName}
                        </div>
                        {op.patientPhone && (
                          <div className="text-[11px] text-gray-500">
                            {op.patientPhone}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {op.visitType}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {op.department}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {op.doctor}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-gray-600 dark:text-gray-400">
                        {op.time || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={op.stage} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : selectedMetric === "inpatients" ? (
            <table className="min-w-full divide-y divide-gray-200 text-left text-xs dark:divide-gray-800">
              <thead className="bg-gray-50 font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3">Patient Name</th>
                  <th className="px-4 py-3">Patient ID</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Ward</th>
                  <th className="px-4 py-3">Room / Bed</th>
                  <th className="px-4 py-3">Admitted At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredInpatients.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-gray-500">
                      No active inpatients admitted currently.
                    </td>
                  </tr>
                ) : (
                  filteredInpatients.map((ip) => (
                    <tr key={ip.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                      <td className="px-4 py-3 font-semibold text-gray-900 dark:text-white">
                        {ip.patientName}
                      </td>
                      <td className="px-4 py-3 font-mono text-gray-700 dark:text-gray-300">
                        {ip.patientId}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {ip.department}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {ip.ward}
                      </td>
                      <td className="px-4 py-3 font-medium text-indigo-700 dark:text-indigo-300">
                        {[ip.room, ip.bed].filter((v) => v && v !== "—").join(" / ") || "—"}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-gray-500">
                        {ip.allocatedAt ? formatDateTime(ip.allocatedAt, timezone) : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : selectedMetric === "exited" ? (
            <table className="min-w-full divide-y divide-gray-200 text-left text-xs dark:divide-gray-800">
              <thead className="bg-gray-50 font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Exit Type</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Doctor / Ward</th>
                  <th className="px-4 py-3">Token / Bed</th>
                  <th className="px-4 py-3">Exited At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredExited.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-gray-500">
                      No patients completed or discharged today yet.
                    </td>
                  </tr>
                ) : (
                  filteredExited.map((item) => (
                    <tr key={item.key} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                      <td className="px-4 py-3 font-semibold text-gray-900 dark:text-white">
                        {item.patientName}
                        {item.patientId && item.patientId !== "—" && (
                          <span className="ml-2 text-[11px] font-normal text-gray-500">
                            ({item.patientId})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={item.exitType} />
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {item.department}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {item.detail}
                      </td>
                      <td className="px-4 py-3 font-mono text-gray-700 dark:text-gray-300">
                        {item.tokenOrBed}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-gray-500">
                        {item.time ? formatTimeOnly(item.time, timezone) : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : selectedMetric === "pharmacy" ? (
            <table className="min-w-full divide-y divide-gray-200 text-left text-xs dark:divide-gray-800">
              <thead className="bg-gray-50 font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Dispense Status</th>
                  <th className="px-4 py-3">Payment Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredPharmacy.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-gray-500">
                      No pharmacy dispensings recorded today.
                    </td>
                  </tr>
                ) : (
                  filteredPharmacy.map((p) => (
                    <tr key={p.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                      <td className="px-4 py-3 font-mono font-semibold text-gray-900 dark:text-white">
                        {p.token}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-gray-900 dark:text-white">
                          {p.patientName}
                        </div>
                        {p.patientPhone && (
                          <div className="text-[11px] text-gray-500">
                            {p.patientPhone}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {p.source}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={p.dispenseStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={p.paymentStatus} />
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-gray-900 dark:text-white">
                        {formatCurrency(p.amount)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-gray-500">
                        {p.createdAt ? formatTimeOnly(p.createdAt, timezone) : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="min-w-full divide-y divide-gray-200 text-left text-xs dark:divide-gray-800">
              <thead className="bg-gray-50 font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-3">Invoice No</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredRevenue.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-gray-500">
                      No invoices generated today.
                    </td>
                  </tr>
                ) : (
                  filteredRevenue.map((inv) => (
                    <tr key={inv.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                      <td className="px-4 py-3 font-mono font-semibold text-gray-900 dark:text-white">
                        {inv.invoiceNumber}
                      </td>
                      <td className="px-4 py-3 font-semibold text-gray-900 dark:text-white">
                        {inv.patientName}
                      </td>
                      <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                        {inv.billingType}
                      </td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">
                        {inv.paymentMethod}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={inv.paymentStatus} />
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-gray-900 dark:text-white">
                        {formatCurrency(inv.payableAmount)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-gray-500">
                        {inv.createdAt ? formatTimeOnly(inv.createdAt, timezone) : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

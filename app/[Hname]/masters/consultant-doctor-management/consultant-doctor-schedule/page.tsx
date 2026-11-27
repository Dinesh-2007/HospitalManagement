"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { PageLayout } from "../../../../../components/page-layout";
import { formatDateOnly } from "../../../../../lib/date-format";

import { PencilIcon, TrashBinIcon } from "../../../../../components/icons";
import {
  createFormRow,
  deleteFormRow,
  fetchFormRows,
  updateFormRow,
  type FormFieldPayload,
} from "@/lib/api";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
type Day = typeof DAYS[number];

const SCHEDULE_FIELDS: FormFieldPayload[] = [
  { id: "scheduleNo", type: "text" },
  { id: "consultantDoctorName", type: "select" },
  { id: "appointmentFromDate", type: "date" },
  { id: "appointmentToDate", type: "date" },
  { id: "availableTimeFrom", type: "time" },
  { id: "availableTimeTo", type: "time" },
  { id: "daysAvailable", type: "checkbox" },
  { id: "timeSlotMinutes", type: "number" },
  { id: "activeFrom", type: "datetime-local" },
  { id: "inactiveFrom", type: "datetime-local" },
  { id: "inactiveReason", type: "textarea" },
];

interface ScheduleFormValues {
  scheduleNo: string;
  consultantDoctorName: string;
  appointmentFromDate: string;
  appointmentToDate: string;
  availableTimeFrom: string;
  availableTimeTo: string;
  daysAvailable: Day[];
  timeSlotMinutes: string;
  activeFrom: string;
  inactiveFrom: string;
  inactiveReason: string;
}

const EMPTY_FORM: ScheduleFormValues = {
  scheduleNo: "",
  consultantDoctorName: "",
  appointmentFromDate: "",
  appointmentToDate: "",
  availableTimeFrom: "",
  availableTimeTo: "",
  daysAvailable: [],
  timeSlotMinutes: "",
  activeFrom: "",
  inactiveFrom: "",
  inactiveReason: "",
};

type SavedRecord = Record<string, unknown>;

function getDaysInRange(from: string, to: string): Day[] {
  if (!from || !to) return [];
  const start = new Date(from + "T00:00:00");
  const end = new Date(to + "T00:00:00");
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return [];
  const presentDays = new Set<number>();
  const current = new Date(start);
  let count = 0;
  while (current <= end && count < 365) {
    presentDays.add(current.getDay());
    current.setDate(current.getDate() + 1);
    count++;
    if (presentDays.size === 7) break;
  }
  return DAYS.filter((_, idx) => presentDays.has(idx));
}

function timeToMinutes(t: string): number | null {
  if (!t) return null;
  const [hStr, mStr] = t.split(":");
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr ?? "0", 10);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}

function minutesToDisplay(m: number): string {
  const h = Math.floor(m / 60);
  const min = m % 60;
  const period = h >= 12 ? "PM" : "AM";
  const displayH = h > 12 ? h - 12 : h === 0 ? 12 : h;
  return `${displayH}:${String(min).padStart(2, "0")} ${period}`;
}

function formatDateTimeLocal(val: unknown): string {
  if (!val) return "";
  const str = String(val).trim();
  if (!str) return "";
  const normalized = str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(normalized) ? normalized.slice(0, 16) : str;
}

export default function ConsultantDoctorSchedulePage() {
  const params = useParams();
  const hname = params?.Hname as string;

  const [doctorOptions, setDoctorOptions] = useState<string[]>([]);
  const [form, setForm] = useState<ScheduleFormValues>(EMPTY_FORM);
  const [records, setRecords] = useState<SavedRecord[]>([]);
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);
  const [isShowingForm, setIsShowingForm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!submitMessage) return;
    const t = setTimeout(() => setSubmitMessage(null), 4000);
    return () => clearTimeout(t);
  }, [submitMessage]);

  useEffect(() => {
    if (!hname) return;
    let active = true;
    fetchFormRows<Record<string, unknown>>(hname, "consultant_doctor_master")
      .then((rows) => {
        if (!active) return;
        const options = rows
          .map((row) => String(row.doctor_consultant_name ?? row.doctorConsultantName ?? row.name ?? "").trim())
          .filter(Boolean);
        setDoctorOptions(options);
      })
      .catch(() => { /* ignore */ });
    return () => {
      active = false;
    };
  }, [hname]);

  const refreshRecords = useCallback(async () => {
    if (!hname) return;
    setIsLoadingRecords(true);
    try {
      const rows = await fetchFormRows<SavedRecord>(hname, "consultant_doctor_schedule");
      setRecords(rows);
    } catch {
      /* ignore */
    } finally {
      setIsLoadingRecords(false);
    }
  }, [hname]);

  useEffect(() => {
    if (!hname) return;
    let active = true;
    fetchFormRows<SavedRecord>(hname, "consultant_doctor_schedule")
      .then((rows) => {
        if (active) setRecords(rows);
      })
      .catch(() => {
        /* ignore */
      })
      .finally(() => {
        if (active) setIsLoadingRecords(false);
      });
    return () => {
      active = false;
    };
  }, [hname]);

  const handleDateChange = (field: "appointmentFromDate" | "appointmentToDate", value: string) => {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (next.appointmentFromDate && next.appointmentToDate) {
        const autodays = getDaysInRange(next.appointmentFromDate, next.appointmentToDate);
        if (autodays.length > 0) {
          next.daysAvailable = autodays;
        }
      }
      return next;
    });
  };

  const fromMinutes = timeToMinutes(form.availableTimeFrom);
  const toMinutes = timeToMinutes(form.availableTimeTo);
  const slotMinutes = parseInt(form.timeSlotMinutes, 10);

  const timeWindowMinutes = useMemo(() => {
    if (fromMinutes !== null && toMinutes !== null && toMinutes > fromMinutes) return toMinutes - fromMinutes;
    return null;
  }, [fromMinutes, toMinutes]);

  const slotsPerDay = useMemo(() => {
    if (timeWindowMinutes !== null && !isNaN(slotMinutes) && slotMinutes > 0) return Math.floor(timeWindowMinutes / slotMinutes);
    return null;
  }, [timeWindowMinutes, slotMinutes]);

  const timeError = useMemo(() => {
    if (fromMinutes !== null && toMinutes !== null && toMinutes <= fromMinutes) return "Available Time To must be after Available Time From.";
    return null;
  }, [fromMinutes, toMinutes]);

  const dateError = useMemo(() => {
    if (form.appointmentFromDate && form.appointmentToDate) {
      if (new Date(form.appointmentToDate) < new Date(form.appointmentFromDate)) return "Appointment To Date must be on or after From Date.";
    }
    return null;
  }, [form.appointmentFromDate, form.appointmentToDate]);

  const toggleDay = (day: Day) => {
    setForm(prev => ({
      ...prev,
      daysAvailable: prev.daysAvailable.includes(day)
        ? prev.daysAvailable.filter(d => d !== day)
        : [...prev.daysAvailable, day],
    }));
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setSubmitError(null);
    setSubmitMessage(null);
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hname) return;
    if (timeError || dateError) { setSubmitError(timeError ?? dateError); return; }
    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitMessage(null);
    try {
      const values = { ...form, daysAvailable: form.daysAvailable };
      if (editingId !== null) {
        await updateFormRow(hname, "consultant_doctor_schedule", {
          id: editingId,
          cardTitle: "Consultant / Doctor Schedule",
          fields: SCHEDULE_FIELDS,
          values,
        });
      } else {
        await createFormRow(hname, "consultant_doctor_schedule", {
          cardTitle: "Consultant / Doctor Schedule",
          fields: SCHEDULE_FIELDS,
          values,
        });
      }
      setSubmitMessage(editingId !== null ? "Schedule updated successfully." : "Schedule saved successfully.");
      resetForm();
      setIsShowingForm(false);
      await refreshRecords();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete(id: number) {
    if (!hname) return;
    if (!confirm("Delete this schedule record?")) return;
    try {
      await deleteFormRow(hname, "consultant_doctor_schedule", id);
      setSubmitMessage("Record deleted.");
      if (editingId === id) { resetForm(); setIsShowingForm(false); }
      await refreshRecords();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to delete.");
    }
  }

  function handleEdit(record: SavedRecord) {
    const daysRaw = record.days_available ?? record.daysAvailable;
    let days: Day[] = [];
    if (Array.isArray(daysRaw)) days = daysRaw.map(String) as Day[];
    else if (typeof daysRaw === "string") {
      try { const p = JSON.parse(daysRaw); days = Array.isArray(p) ? p.map(String) as Day[] : []; } catch { days = []; }
    }
    setForm({
      scheduleNo: String(record.schedule_no ?? record.scheduleNo ?? ""),
      consultantDoctorName: String(record.consultant_doctor_name ?? record.consultantDoctorName ?? ""),
      appointmentFromDate: String(record.appointment_from_date ?? record.appointmentFromDate ?? "").slice(0, 10),
      appointmentToDate: String(record.appointment_to_date ?? record.appointmentToDate ?? "").slice(0, 10),
      availableTimeFrom: String(record.available_time_from ?? record.availableTimeFrom ?? ""),
      availableTimeTo: String(record.available_time_to ?? record.availableTimeTo ?? ""),
      daysAvailable: days,
      timeSlotMinutes: String(record.time_slot_minutes ?? record.timeSlotMinutes ?? ""),
      activeFrom: formatDateTimeLocal(record.active_from ?? record.activeFrom),
      inactiveFrom: formatDateTimeLocal(record.inactive_from ?? record.inactiveFrom),
      inactiveReason: String(record.inactive_reason ?? record.inactiveReason ?? ""),
    });
    setEditingId(Number(record.id));
    setIsShowingForm(true);
    setSubmitError(null);
    setSubmitMessage(null);
  }

  const inputCls = "h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 py-2.5 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-none focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30 dark:focus:border-brand-800";
  const labelCls = "mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400";
  const errorCls = "mt-1 text-xs text-red-500";
  const hintCls = "mt-1 text-xs text-slate-500 dark:text-gray-400";

  const summaryReady = slotsPerDay !== null && form.daysAvailable.length > 0 && !!form.availableTimeFrom && !!form.availableTimeTo && !timeError;

  return (
    <PageLayout title="Masters - Clinical Masters - Consultant Doctor Schedule">
      <section className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-4 border-b border-gray-100 px-6 py-5 dark:border-gray-800 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-medium text-gray-800 dark:text-white/90">Consultant / Doctor Schedule</h3>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Define doctor availability schedules, time slots, and appointment windows.
            </p>
          </div>
          {!isShowingForm && (
            <button
              type="button"
              onClick={() => { resetForm(); setIsShowingForm(true); }}
              className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-500/25"
            >
              Add Doctor Schedule
            </button>
          )}
        </div>

        <div className="p-4 sm:p-6 space-y-6">
          {submitMessage && (
            <div className="rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-700 dark:bg-green-950/30 dark:border-green-900 dark:text-green-400">
              {submitMessage}
            </div>
          )}
          {submitError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/30 dark:border-red-900 dark:text-red-400">
              {submitError}
            </div>
          )}

          {isShowingForm && (
            <form onSubmit={handleSubmit} className="space-y-6">

              {/* Row 1: Schedule No | Doctor Name | From Date */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div>
                  <label className={labelCls}>Schedule No</label>
                  <input
                    type="text"
                    className={inputCls}
                    value={form.scheduleNo}
                    onChange={e => setForm(p => ({ ...p, scheduleNo: e.target.value.replace(/[^a-zA-Z0-9]/g, "") }))}
                    maxLength={50}
                    placeholder="e.g. SCH001"
                  />
                </div>
                <div>
                  <label className={labelCls}>Consultant / Doctor Name</label>
                  <select
                    className={`${inputCls} pr-10`}
                    value={form.consultantDoctorName}
                    onChange={e => setForm(p => ({ ...p, consultantDoctorName: e.target.value }))}
                    required
                  >
                    <option value="" disabled>Select Consultant / Doctor Name</option>
                    {doctorOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Appointment From Date</label>
                  <input
                    type="date"
                    className={inputCls}
                    value={form.appointmentFromDate}
                    onChange={e => handleDateChange("appointmentFromDate", e.target.value)}
                  />
                </div>
              </div>

              {/* Row 2: To Date | Time From | Time To */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div>
                  <label className={labelCls}>Appointment To Date</label>
                  <input
                    type="date"
                    className={inputCls}
                    value={form.appointmentToDate}
                    onChange={e => handleDateChange("appointmentToDate", e.target.value)}
                  />
                  {dateError && <p className={errorCls}>{dateError}</p>}
                  {form.appointmentFromDate && form.appointmentToDate && !dateError && (
                    <p className={hintCls}>
                      {(() => {
                        const diff = Math.round((new Date(form.appointmentToDate).getTime() - new Date(form.appointmentFromDate).getTime()) / 86400000) + 1;
                        return `${diff} day${diff !== 1 ? "s" : ""} in range`;
                      })()}
                    </p>
                  )}
                </div>
                <div>
                  <label className={labelCls}>Available Time From</label>
                  <input
                    type="time"
                    className={inputCls}
                    value={form.availableTimeFrom}
                    onChange={e => setForm(p => ({ ...p, availableTimeFrom: e.target.value }))}
                  />
                  {form.availableTimeFrom && fromMinutes !== null && (
                    <p className={hintCls}>Start: {minutesToDisplay(fromMinutes)}</p>
                  )}
                </div>
                <div>
                  <label className={labelCls}>Available Time To</label>
                  <input
                    type="time"
                    className={`${inputCls} ${timeError ? "border-red-500 focus:border-red-500 focus:ring-red-500/20 dark:border-red-500" : ""}`}
                    value={form.availableTimeTo}
                    onChange={e => setForm(p => ({ ...p, availableTimeTo: e.target.value }))}
                  />
                  {timeError ? (
                    <p className={errorCls}>{timeError}</p>
                  ) : form.availableTimeTo && toMinutes !== null ? (
                    <p className={hintCls}>
                      End: {minutesToDisplay(toMinutes)}
                      {timeWindowMinutes !== null && ` · ${timeWindowMinutes} min window`}
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Row 3: Days Available | Time Slot | Active/Inactive From */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 items-start">
                {/* Days Available */}
                <div>
                  <label className={labelCls}>Days Available</label>
                  {form.appointmentFromDate && form.appointmentToDate && !dateError && (
                    <p className="mb-2 text-xs font-medium text-brand-600 dark:text-brand-400 flex items-center gap-1">
                      <span>✓</span> Auto-detected from date range
                    </p>
                  )}
                  <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50/50 p-3 dark:border-gray-700 dark:bg-gray-900/30">
                    {DAYS.map(day => {
                      const isChecked = form.daysAvailable.includes(day);
                      return (
                        <label key={day} className="flex cursor-pointer items-center gap-2.5 select-none">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleDay(day)}
                            className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                          />
                          <span className={`text-sm ${isChecked ? "font-medium text-gray-800 dark:text-white" : "text-gray-600 dark:text-gray-400"}`}>
                            {day}
                          </span>
                          {isChecked && (
                            <span className="ml-auto inline-block rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
                              Active
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                  {form.daysAvailable.length > 0 && (
                    <p className={hintCls}>{form.daysAvailable.length} day{form.daysAvailable.length !== 1 ? "s" : ""} selected</p>
                  )}
                </div>

                {/* Time Slot + Summary */}
                <div>
                  <label className={labelCls}>Time Slot (In minutes)</label>
                  <input
                    type="number"
                    className={inputCls}
                    value={form.timeSlotMinutes}
                    onChange={e => setForm(p => ({ ...p, timeSlotMinutes: e.target.value }))}
                    min={1}
                    placeholder="e.g. 15"
                  />
                  {!isNaN(slotMinutes) && slotMinutes > 0 && timeWindowMinutes !== null && !timeError && (
                    <p className={hintCls}>
                      {slotsPerDay} slot{slotsPerDay !== 1 ? "s" : ""} per day
                      {timeWindowMinutes % slotMinutes !== 0 && ` · ${timeWindowMinutes % slotMinutes} min unused`}
                    </p>
                  )}

                  {summaryReady && (
                    <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-900/40 dark:bg-brand-950/20 space-y-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">
                        Schedule Summary
                      </h4>
                      <div className="space-y-2 text-xs text-gray-700 dark:text-gray-300">
                        {form.appointmentFromDate && form.appointmentToDate && (
                          <div className="flex justify-between gap-2">
                            <span className="text-gray-500 dark:text-gray-400 shrink-0">Date Range</span>
                            <span className="font-medium text-right">
                              {formatDateOnly(form.appointmentFromDate)}
                              {" → "}
                              {formatDateOnly(form.appointmentToDate)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-500 dark:text-gray-400 shrink-0">Time Window</span>
                          <span className="font-medium">
                            {minutesToDisplay(fromMinutes!)} – {minutesToDisplay(toMinutes!)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-500 dark:text-gray-400 shrink-0">Slot Duration</span>
                          <span className="font-medium">{slotMinutes} min</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-500 dark:text-gray-400 shrink-0">Slots / Day</span>
                          <span className="font-semibold text-brand-700 dark:text-brand-300">{slotsPerDay}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-500 dark:text-gray-400 shrink-0">Active Days</span>
                          <span className="font-medium text-right">{form.daysAvailable.join(", ")}</span>
                        </div>
                        {form.appointmentFromDate && form.appointmentToDate && (
                          <div className="flex justify-between gap-2 border-t border-brand-200 pt-2 dark:border-brand-800/40">
                            <span className="text-gray-500 dark:text-gray-400 shrink-0">Total Slots</span>
                            <span className="font-semibold text-green-700 dark:text-green-400">
                              {(() => {
                                const start = new Date(form.appointmentFromDate + "T00:00:00");
                                const end = new Date(form.appointmentToDate + "T00:00:00");
                                let dayCount = 0;
                                const cur = new Date(start);
                                while (cur <= end) {
                                  if (form.daysAvailable.includes(DAYS[cur.getDay()])) dayCount++;
                                  cur.setDate(cur.getDate() + 1);
                                }
                                return `${dayCount * (slotsPerDay ?? 0)} appointments`;
                              })()}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Active / Inactive From */}
                <div className="space-y-4">
                  <div>
                    <label className={labelCls}>Active From</label>
                    <input
                      type="datetime-local"
                      className={inputCls}
                      value={form.activeFrom}
                      onChange={e => setForm(p => ({ ...p, activeFrom: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Inactive From</label>
                    <input
                      type="datetime-local"
                      className={inputCls}
                      value={form.inactiveFrom}
                      onChange={e => setForm(p => ({ ...p, inactiveFrom: e.target.value }))}
                    />
                  </div>
                </div>
              </div>

              {/* Inactive Reason */}
              <div>
                <label className={labelCls}>Inactive Reason</label>
                <textarea
                  rows={3}
                  className="w-full rounded-lg border border-gray-300 bg-transparent px-4 py-3 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-none focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30 dark:focus:border-brand-800"
                  value={form.inactiveReason}
                  onChange={e => setForm(p => ({ ...p, inactiveReason: e.target.value }))}
                  placeholder="Reason for inactivating this schedule (optional)..."
                />
              </div>

              {/* Form Buttons */}
              <div className="flex flex-col gap-3 border-t border-gray-100 pt-5 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between">
                <Link
                  href={hname ? `/${hname}/masters` : "/masters"}
                  className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                >
                  Back to Masters
                </Link>
                <div className="flex flex-wrap justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => { resetForm(); setIsShowingForm(false); }}
                    className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || !!timeError || !!dateError}
                    className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? "Saving..." : editingId ? "Update Schedule" : "Save Schedule"}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Records Table */}
          {!isShowingForm && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-medium text-gray-800 dark:text-white/90">Saved Schedules</h3>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  All consultant doctor schedules stored in the system.
                </p>
              </div>
              {isLoadingRecords ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">Loading saved records...</p>
              ) : records.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">No schedules saved yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                  <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
                    <thead className="bg-gray-50 dark:bg-gray-800/50">
                      <tr>
                        {["ID", "Schedule No", "Doctor", "From Date", "To Date", "Time From", "Time To", "Slot (min)", "Days", "Actions"].map(h => (
                          <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                      {records.map((rec, idx) => {
                        const daysRaw = rec.days_available ?? rec.daysAvailable;
                        let daysDisplay = "";
                        if (Array.isArray(daysRaw)) daysDisplay = daysRaw.join(", ");
                        else if (typeof daysRaw === "string") {
                          try { const p = JSON.parse(daysRaw); daysDisplay = Array.isArray(p) ? p.join(", ") : daysRaw; } catch { daysDisplay = daysRaw; }
                        }
                        return (
                          <tr key={String(rec.id ?? idx)} className="hover:bg-gray-50/50 dark:hover:bg-gray-900/30">
                            <td className="px-4 py-3 text-gray-500">{String(rec.id ?? "-")}</td>
                            <td className="px-4 py-3">{String(rec.schedule_no ?? rec.scheduleNo ?? "-")}</td>
                            <td className="px-4 py-3 font-medium">{String(rec.consultant_doctor_name ?? rec.consultantDoctorName ?? "-")}</td>
                            <td className="px-4 py-3">{String(rec.appointment_from_date ?? rec.appointmentFromDate ?? "-").slice(0, 10)}</td>
                            <td className="px-4 py-3">{String(rec.appointment_to_date ?? rec.appointmentToDate ?? "-").slice(0, 10)}</td>
                            <td className="px-4 py-3">{String(rec.available_time_from ?? rec.availableTimeFrom ?? "-")}</td>
                            <td className="px-4 py-3">{String(rec.available_time_to ?? rec.availableTimeTo ?? "-")}</td>
                            <td className="px-4 py-3 text-center">{String(rec.time_slot_minutes ?? rec.timeSlotMinutes ?? "-")}</td>
                            <td className="px-4 py-3 max-w-xs truncate text-xs text-gray-600 dark:text-gray-400">{daysDisplay || "-"}</td>
                            <td className="px-4 py-3">
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleEdit(rec)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-brand-300 text-brand-600 transition hover:bg-brand-50 dark:border-brand-800 dark:text-brand-300 dark:hover:bg-brand-500/10"
                                  title="Edit"
                                >
                                  <PencilIcon className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(Number(rec.id))}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-300 text-red-600 transition hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-500/10"
                                  title="Delete"
                                >
                                  <TrashBinIcon className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </PageLayout>
  );
}

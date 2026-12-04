"use client";

import { useState } from "react";
import {
  copyStaffingRequirementsApi,
  deleteStaffingRequirementApi,
  savePolicySettingsApi,
  saveStaffingRequirementApi,
  type DepartmentOptionDto,
  type PolicySettingsDto,
  type ShiftDto,
  type StaffCategoryDto,
  type StaffingRequirementDto,
} from "@/lib/api";

type StaffingRequirementsPanelProps = {
  hname: string;
  today: string;
  departments: DepartmentOptionDto[];
  categories: StaffCategoryDto[];
  shifts: ShiftDto[];
  requirements: StaffingRequirementDto[];
  policy: PolicySettingsDto;
  canConfigure: boolean;
  onRefresh: () => Promise<void>;
};

export function StaffingRequirementsPanel({
  hname,
  today,
  departments,
  categories,
  shifts,
  requirements,
  policy,
  canConfigure,
  onRefresh,
}: StaffingRequirementsPanelProps) {
  const activeDepts = departments.filter((d) => d.isActive);
  const activeCats = categories.filter((c) => c.isActive);
  const activeShifts = shifts.filter((s) => s.isActive);

  const [filterDept, setFilterDept] = useState<string>("");
  const [departmentId, setDepartmentId] = useState<string>(
    activeDepts[0] ? String(activeDepts[0].id) : "",
  );
  const [categoryId, setCategoryId] = useState<string>(
    activeCats[0] ? String(activeCats[0].id) : "",
  );
  const [shiftId, setShiftId] = useState<string>(
    activeShifts[0] ? String(activeShifts[0].id) : "",
  );
  const [requiredCount, setRequiredCount] = useState<number>(1);
  const [dayOfWeek, setDayOfWeek] = useState<string>("ALL");
  const [effectiveFrom, setEffectiveFrom] = useState<string>(today);
  const [effectiveTo, setEffectiveTo] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // Copy across departments
  const [showCopy, setShowCopy] = useState(false);
  const [copySourceId, setCopySourceId] = useState<string>(
    activeDepts[0] ? String(activeDepts[0].id) : "",
  );
  const [copyTargets, setCopyTargets] = useState<number[]>([]);
  const [copyFromDate, setCopyFromDate] = useState<string>(today);
  const [copyOverwrite, setCopyOverwrite] = useState(false);

  // Policy state
  const [minRestHours, setMinRestHours] = useState(policy.minRestHours);
  const [maxDaily, setMaxDaily] = useState<string>(
    policy.maxDailyDutyHours !== null ? String(policy.maxDailyDutyHours) : "",
  );
  const [maxWeekly, setMaxWeekly] = useState<string>(
    policy.maxWeeklyDutyHours !== null ? String(policy.maxWeeklyDutyHours) : "",
  );
  const [allowMulti, setAllowMulti] = useState(policy.allowMultipleShiftsPerDay);
  const [allowShortagePub, setAllowShortagePub] = useState(policy.allowPublishWithShortage);

  const filteredReqs = filterDept
    ? requirements.filter((r) => String(r.departmentId) === filterDept)
    : requirements;

  const handleSaveReq = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      await saveStaffingRequirementApi(hname, {
        departmentId: Number(departmentId),
        categoryId: Number(categoryId),
        shiftId: Number(shiftId),
        requiredCount: Number(requiredCount),
        dayOfWeek,
        effectiveFrom,
        effectiveTo: effectiveTo || null,
        isActive: true,
      });
      setMsg("Staffing requirement saved.");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to save staffing requirement.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteReq = async (id: number) => {
    setErr("");
    try {
      await deleteStaffingRequirementApi(hname, id);
      setMsg("Requirement removed.");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to delete requirement.");
    }
  };

  const handleCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copySourceId || copyTargets.length === 0) return;
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      const res = await copyStaffingRequirementsApi(hname, {
        sourceDepartmentId: Number(copySourceId),
        targetDepartmentIds: copyTargets,
        effectiveFrom: copyFromDate,
        overwriteExisting: copyOverwrite,
      });
      setShowCopy(false);
      setCopyTargets([]);
      setMsg(`Copied ${res.copiedCount} staffing requirement rule(s).`);
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to copy staffing requirements.");
    } finally {
      setSaving(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      await savePolicySettingsApi(hname, {
        minRestHours: Number(minRestHours) || 0,
        maxDailyDutyHours: maxDaily ? Number(maxDaily) : null,
        maxWeeklyDutyHours: maxWeekly ? Number(maxWeekly) : null,
        maxConsecutiveDays: policy.maxConsecutiveDays,
        allowMultipleShiftsPerDay: allowMulti,
        allowPublishWithShortage: allowShortagePub,
      });
      setMsg("Scheduling policy settings updated.");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to update policy.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {err}
        </div>
      )}
      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
          {msg}
        </div>
      )}

      {/* Add Requirement + Policy Grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <form
          onSubmit={handleSaveReq}
          className="xl:col-span-2 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                Configure Department Staffing Requirement
              </h3>
              <p className="text-[11px] text-gray-500">
                Set required headcount per department, category, shift, and effective dates.
              </p>
            </div>
            {canConfigure && (
              <button
                type="button"
                onClick={() => setShowCopy((p) => !p)}
                className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200"
              >
                {showCopy ? "Hide Copy Tool" : "Copy Across Departments"}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-600 dark:text-gray-400">
                Department
              </label>
              <select
                required
                disabled={!canConfigure}
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              >
                {activeDepts.map((d) => (
                  <option key={d.id} value={String(d.id)}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-600 dark:text-gray-400">
                Category
              </label>
              <select
                required
                disabled={!canConfigure}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              >
                {activeCats.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-600 dark:text-gray-400">
                Shift
              </label>
              <select
                required
                disabled={!canConfigure}
                value={shiftId}
                onChange={(e) => setShiftId(e.target.value)}
                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              >
                {activeShifts.map((s) => (
                  <option key={s.id} value={String(s.id)}>{s.shiftCode} – {s.shiftName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-600 dark:text-gray-400">
                Required Staff
              </label>
              <input
                type="number"
                min="0"
                max="500"
                required
                disabled={!canConfigure}
                value={requiredCount}
                onChange={(e) => setRequiredCount(Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-600 dark:text-gray-400">
                Days
              </label>
              <select
                disabled={!canConfigure}
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(e.target.value)}
                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              >
                <option value="ALL">All Days</option>
                <option value="MONDAY,TUESDAY,WEDNESDAY,THURSDAY,FRIDAY">Weekdays (Mon–Fri)</option>
                <option value="SATURDAY,SUNDAY">Weekends (Sat–Sun)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-600 dark:text-gray-400">
                Effective From
              </label>
              <input
                type="date"
                required
                disabled={!canConfigure}
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-gray-500">
              <span>Effective To (optional):</span>
              <input
                type="date"
                disabled={!canConfigure}
                value={effectiveTo}
                onChange={(e) => setEffectiveTo(e.target.value)}
                className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
            </div>
            {canConfigure && (
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-lg bg-brand-500 px-4 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
              >
                {saving ? "Saving..." : "+ Save Requirement"}
              </button>
            )}
          </div>

          {showCopy && canConfigure && (
            <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50/40 p-3.5 dark:border-brand-500/30 dark:bg-brand-500/10">
              <div className="text-xs font-bold text-gray-900 dark:text-white">
                Copy Active Requirements Between Departments
              </div>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-gray-600 dark:text-gray-300">
                    Source Department
                  </label>
                  <select
                    value={copySourceId}
                    onChange={(e) => setCopySourceId(e.target.value)}
                    className="h-8 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  >
                    {activeDepts.map((d) => (
                      <option key={d.id} value={String(d.id)}>{d.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-gray-600 dark:text-gray-300">
                    Effective From
                  </label>
                  <input
                    type="date"
                    value={copyFromDate}
                    onChange={(e) => setCopyFromDate(e.target.value)}
                    className="h-8 w-full rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  />
                </div>
              </div>
              <div className="mt-2">
                <span className="mb-1 block text-[11px] text-gray-600 dark:text-gray-300">
                  Target Departments:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeDepts
                    .filter((d) => String(d.id) !== copySourceId)
                    .map((d) => {
                      const active = copyTargets.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() =>
                            setCopyTargets((prev) =>
                              active ? prev.filter((id) => id !== d.id) : [...prev, d.id],
                            )
                          }
                          className={`rounded-lg border px-2 py-1 text-[11px] ${
                            active
                              ? "border-brand-500 bg-brand-500 text-white"
                              : "border-gray-200 bg-white text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                          }`}
                        >
                          {d.name}
                        </button>
                      );
                    })}
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    checked={copyOverwrite}
                    onChange={(e) => setCopyOverwrite(e.target.checked)}
                  />
                  Deactivate existing future requirements on targets
                </label>
                <button
                  type="button"
                  disabled={saving || copyTargets.length === 0}
                  onClick={(e) => void handleCopy(e)}
                  className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45"
                >
                  Confirm & Copy
                </button>
              </div>
            </div>
          )}
        </form>

        {/* Hospital Roster Policy Rules */}
        <form
          onSubmit={handleSavePolicy}
          className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60"
        >
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">
            Hospital Scheduling Policy
          </h3>
          <p className="text-[11px] text-gray-500">
            Rest gap & duty hour guardrails enforced on roster mutations.
          </p>
          <div className="mt-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <label className="text-gray-700 dark:text-gray-300">Min Rest Period (hrs)</label>
              <input
                type="number"
                min="0"
                max="48"
                step="0.5"
                disabled={!canConfigure}
                value={minRestHours}
                onChange={(e) => setMinRestHours(Number(e.target.value))}
                className="h-8 w-24 rounded-lg border border-gray-200 px-2 text-right dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="text-gray-700 dark:text-gray-300">Max Daily Hours</label>
              <input
                type="number"
                min="1"
                max="24"
                placeholder="None"
                disabled={!canConfigure}
                value={maxDaily}
                onChange={(e) => setMaxDaily(e.target.value)}
                className="h-8 w-24 rounded-lg border border-gray-200 px-2 text-right dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="text-gray-700 dark:text-gray-300">Max Weekly Hours</label>
              <input
                type="number"
                min="1"
                max="168"
                placeholder="None"
                disabled={!canConfigure}
                value={maxWeekly}
                onChange={(e) => setMaxWeekly(e.target.value)}
                className="h-8 w-24 rounded-lg border border-gray-200 px-2 text-right dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
            </div>
            <label className="flex items-center gap-2 pt-1 text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                disabled={!canConfigure}
                checked={allowMulti}
                onChange={(e) => setAllowMulti(e.target.checked)}
              />
              Allow multiple non-overlapping shifts/day
            </label>
            <label className="flex items-center gap-2 text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                disabled={!canConfigure}
                checked={allowShortagePub}
                onChange={(e) => setAllowShortagePub(e.target.checked)}
              />
              Allow publish with shortage acknowledgment
            </label>
            {canConfigure && (
              <button
                type="submit"
                disabled={saving}
                className="mt-2 w-full rounded-lg border border-brand-500 py-1.5 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400"
              >
                Save Policy Settings
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Existing Requirements Table */}
      <div className="rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800">
          <span className="text-xs font-bold text-gray-900 dark:text-white">
            Configured Requirements ({filteredReqs.length})
          </span>
          <select
            value={filterDept}
            onChange={(e) => setFilterDept(e.target.value)}
            className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>{d.name}</option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
            <thead className="bg-gray-50 dark:bg-gray-800/80">
              <tr>
                <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Department</th>
                <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Category</th>
                <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Shift</th>
                <th className="px-4 py-2 text-center font-medium text-gray-600 dark:text-gray-300">Required Count</th>
                <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Days</th>
                <th className="px-4 py-2 text-left font-medium text-gray-600 dark:text-gray-300">Effective Window</th>
                {canConfigure && (
                  <th className="px-4 py-2 text-right font-medium text-gray-600 dark:text-gray-300">Action</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {filteredReqs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-gray-500">
                    No staffing requirements configured yet.
                  </td>
                </tr>
              ) : (
                filteredReqs.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-semibold text-gray-900 dark:text-white">
                      {r.departmentName}
                    </td>
                    <td className="px-4 py-2.5">{r.categoryName}</td>
                    <td className="px-4 py-2.5">
                      {r.shiftCode} – {r.shiftName}
                    </td>
                    <td className="px-4 py-2.5 text-center font-bold text-brand-600 dark:text-brand-400">
                      {r.requiredCount}
                    </td>
                    <td className="px-4 py-2.5 text-gray-500">{r.dayOfWeek}</td>
                    <td className="px-4 py-2.5 text-gray-500">
                      {r.effectiveFrom} {r.effectiveTo ? `to ${r.effectiveTo}` : "onward"}
                    </td>
                    {canConfigure && (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteReq(r.id)}
                          className="text-xs font-medium text-red-600 hover:underline"
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

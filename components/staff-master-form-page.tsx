"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { PageLayout } from "@/components/page-layout";
import { PhoneInputField } from "@/components/ui/phone-input";
import { MultiSelect } from "@/components/ui/multi-select";
import {
  fetchStaffByIdApi,
  fetchStaffMasterApi,
  saveStaffResourceApi,
  type DepartmentOptionDto,
  type PolicySettingsDto,
  type StaffCategoryDto,
  type StaffDeactivationImpactDto,
  type StaffResourceDto,
} from "@/lib/api";

const EMPLOYMENT_TYPES = [
  "Full-Time",
  "Part-Time",
  "Contract",
  "Visiting",
  "On-Call",
  "Not Configured",
] as const;

export function StaffMasterFormPage({ staffId }: { staffId?: number }) {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");
  const encodedHname = encodeURIComponent(hname);
  const returnQs = searchParams.get("return");
  const backHref = returnQs
    ? `/${encodedHname}/masters/administrative-general-masters/staff-master?${returnQs}`
    : `/${encodedHname}/masters/administrative-general-masters/staff-master`;

  const isEdit = Boolean(staffId);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [dirty, setDirty] = useState(false);

  const [categories, setCategories] = useState<StaffCategoryDto[]>([]);
  const [departments, setDepartments] = useState<DepartmentOptionDto[]>([]);
  const [users, setUsers] = useState<Array<{ id: number; username: string; role: string }>>([]);
  const [policy, setPolicy] = useState<PolicySettingsDto | null>(null);
  const [existingStaff, setExistingStaff] = useState<StaffResourceDto | null>(null);
  const [impact, setImpact] = useState<StaffDeactivationImpactDto | null>(null);

  // Form fields
  const [staffCode, setStaffCode] = useState("");
  const [staffName, setStaffName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [designation, setDesignation] = useState("");
  const [primaryDepartmentId, setPrimaryDepartmentId] = useState("");
  const [previousPrimaryDeptId, setPreviousPrimaryDeptId] = useState<string | null>(null);
  const [primaryChangePrompt, setPrimaryChangePrompt] = useState<{
    oldDeptId: number;
    oldDeptName: string;
  } | null>(null);
  const [eligibleDepartmentIds, setEligibleDepartmentIds] = useState<number[]>([]);
  const [employmentType, setEmploymentType] = useState<string>("Full-Time");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [linkedUserId, setLinkedUserId] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [maxWeeklyHours, setMaxWeeklyHours] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [notes, setNotes] = useState("");

  const loadBootstrap = useCallback(async () => {
    if (!hname) return;
    setLoading(true);
    setError("");
    try {
      if (staffId) {
        const res = await fetchStaffByIdApi(hname, staffId);
        setCategories(res.categories);
        setDepartments(res.departments);
        setUsers(res.users);
        setPolicy(res.policy);
        setExistingStaff(res.staff);
        setImpact(res.impact);

        const s = res.staff;
        setStaffCode(s.staffCode);
        setStaffName(s.staffName);
        setCategoryId(String(s.categoryId));
        setDesignation(s.designation);
        const pId = s.primaryDepartmentId ? String(s.primaryDepartmentId) : "";
        setPrimaryDepartmentId(pId);
        setPreviousPrimaryDeptId(pId || null);
        setEligibleDepartmentIds(s.eligibleDepartmentIds);
        setEmploymentType(s.employmentType || "Not Configured");
        setPhone(s.phone || "");
        setEmail(s.email || "");
        setLinkedUserId(s.linkedUserId ? String(s.linkedUserId) : "");
        setMaxWeeklyHours(s.maxWeeklyHours !== null ? String(s.maxWeeklyHours) : "");
        setIsActive(s.isActive);
        setNotes(s.notes || "");
      } else {
        const boot = await fetchStaffMasterApi(hname, false);
        setCategories(boot.categories);
        setDepartments(boot.departments);
        setUsers(boot.users);
        setPolicy(boot.policy);

        const activeCats = boot.categories.filter((c) => c.isActive);
        const activeDepts = boot.departments.filter((d) => d.isActive);
        const defaultCat = activeCats.find((c) => c.code === "NURSE") ?? activeCats[0];
        if (defaultCat) setCategoryId(String(defaultCat.id));
        if (activeDepts[0]) {
          setPrimaryDepartmentId(String(activeDepts[0].id));
          setPreviousPrimaryDeptId(String(activeDepts[0].id));
          setEligibleDepartmentIds([activeDepts[0].id]);
        }
      }
      setDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load staff form.");
    } finally {
      setLoading(false);
    }
  }, [hname, staffId]);

  useEffect(() => {
    const id = window.setTimeout(() => void loadBootstrap(), 0);
    return () => window.clearTimeout(id);
  }, [loadBootstrap]);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const activeDepts = useMemo(() => departments.filter((d) => d.isActive), [departments]);
  const deptNameById = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments],
  );
  const deptIdByName = useMemo(
    () => new Map(activeDepts.map((d) => [d.name, d.id])),
    [activeDepts],
  );

  const selectedDeptNames = useMemo(
    () =>
      eligibleDepartmentIds
        .map((id) => deptNameById.get(id))
        .filter((n): n is string => Boolean(n)),
    [eligibleDepartmentIds, deptNameById],
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) => u.username.toLowerCase().includes(q) || u.role.toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  const handlePrimaryDeptChange = (nextVal: string) => {
    const oldId = previousPrimaryDeptId ? Number(previousPrimaryDeptId) : null;
    const nextId = nextVal ? Number(nextVal) : null;
    setPrimaryDepartmentId(nextVal);
    setDirty(true);

    if (nextId && !eligibleDepartmentIds.includes(nextId)) {
      setEligibleDepartmentIds((prev) => Array.from(new Set([nextId, ...prev])));
    }
    if (isEdit && oldId && nextId && oldId !== nextId && eligibleDepartmentIds.includes(oldId)) {
      setPrimaryChangePrompt({
        oldDeptId: oldId,
        oldDeptName: deptNameById.get(oldId) ?? `Dept #${oldId}`,
      });
    } else {
      setPrimaryChangePrompt(null);
    }
    setPreviousPrimaryDeptId(nextVal || null);
  };

  const handleMultiDeptChange = (names: string[]) => {
    setDirty(true);
    const ids = names
      .map((n) => deptIdByName.get(n))
      .filter((id): id is number => id !== undefined);
    const pId = primaryDepartmentId ? Number(primaryDepartmentId) : null;
    if (pId && !ids.includes(pId)) {
      ids.unshift(pId);
    }
    setEligibleDepartmentIds(Array.from(new Set(ids)));
  };

  const handleCancelOrBack = () => {
    if (dirty && !window.confirm("You have unsaved changes. Leave without saving?")) {
      return;
    }
    router.push(backHref);
  };

  const saveStaff = async (mode: "save" | "saveNext") => {
    setError("");
    setSuccessMsg("");
    if (!primaryDepartmentId) {
      setError("Primary department is mandatory.");
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (maxWeeklyHours.trim() && (Number(maxWeeklyHours) <= 0 || Number(maxWeeklyHours) > 168)) {
      setError("Maximum weekly duty hours must be between 1 and 168.");
      return;
    }

    setSaving(true);
    try {
      const pId = Number(primaryDepartmentId);
      const elig = Array.from(new Set([pId, ...eligibleDepartmentIds]));
      await saveStaffResourceApi(hname, {
        id: staffId,
        staffName: staffName.trim(),
        categoryId: Number(categoryId),
        designation: designation.trim() || null,
        primaryDepartmentId: pId,
        eligibleDepartmentIds: elig,
        employmentType,
        phone: phone.trim() || null,
        email: email.trim() || null,
        isActive,
        linkedUserId: linkedUserId ? Number(linkedUserId) : null,
        maxWeeklyHours: maxWeeklyHours.trim() ? Number(maxWeeklyHours) : null,
        notes: notes.trim() || null,
      });
      setDirty(false);
      if (mode === "saveNext" && !isEdit) {
        setStaffName("");
        setDesignation("");
        setPhone("");
        setEmail("");
        setLinkedUserId("");
        setMaxWeeklyHours("");
        setNotes("");
        setIsActive(true);
        setSuccessMsg("Staff profile saved. Ready to add the next staff member.");
      } else {
        router.push(backHref);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save staff profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveStaff("save");
  };

  return (
    <PageLayout title="Masters - Administrative General Masters - Staff Master">
      <div className="space-y-5">
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xs dark:border-gray-800 dark:bg-gray-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-6 py-4 dark:border-gray-800">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
              {isEdit ? `Edit Staff Member — ${staffName}` : "Add Staff Member"}
            </h2>
            <span className="text-xs text-gray-500">
              {isEdit ? `Edit Mode · ${staffCode}` : "Create Mode"}
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-gray-500">
              Loading staff profile...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6 p-6">
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
                  {error}
                </div>
              )}
              {successMsg && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
                  {successMsg}
                </div>
              )}

              {/* A. Basic Staff Information */}
              <section>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  A. Basic Staff Information
                </h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Staff ID / Code
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={isEdit ? staffCode : "Auto-generated on save (e.g., STF-0001)"}
                    className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Staff Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={staffName}
                    onChange={(e) => {
                      setStaffName(e.target.value);
                      setDirty(true);
                    }}
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Staff Category *
                  </label>
                  <select
                    required
                    value={categoryId}
                    onChange={(e) => {
                      setCategoryId(e.target.value);
                      setDirty(true);
                    }}
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  >
                    <option value="">Select Category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}{!c.isActive ? " (Inactive)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Designation
                  </label>
                  <input
                    type="text"
                    value={designation}
                    onChange={(e) => {
                      setDesignation(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="e.g., Senior Staff Nurse"
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  />
                </div>
              </div>
            </section>

            {/* B. Department & Employment Information */}
            <section className="border-t border-gray-100 pt-5 dark:border-gray-800">
              <h2 className="mb-3 border-b border-gray-100 pb-2 text-sm font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                B. Department & Employment Information
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Primary Department *
                  </label>
                  <select
                    required
                    value={primaryDepartmentId}
                    onChange={(e) => handlePrimaryDeptChange(e.target.value)}
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  >
                    <option value="">Select Primary Department</option>
                    {activeDepts.map((d) => (
                      <option key={d.id} value={String(d.id)}>{d.name}</option>
                    ))}
                  </select>
                  {primaryChangePrompt && (
                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
                      <span>Keep previous primary department (<strong>{primaryChangePrompt.oldDeptName}</strong>) in Eligible Departments?</span>
                      <div className="mt-1.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setPrimaryChangePrompt(null)}
                          className="rounded bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                        >
                          Keep Eligible
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEligibleDepartmentIds((prev) =>
                              prev.filter((id) => id !== primaryChangePrompt.oldDeptId),
                            );
                            setPrimaryChangePrompt(null);
                          }}
                          className="rounded border border-amber-400 px-2 py-0.5 text-[11px] font-medium"
                        >
                          Remove Old Dept
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Employment Type
                  </label>
                  <select
                    value={employmentType}
                    onChange={(e) => {
                      setEmploymentType(e.target.value);
                      setDirty(true);
                    }}
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  >
                    {EMPLOYMENT_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Eligible Departments (Primary department is always included)
                  </label>
                  <MultiSelect
                    id="eligible-departments"
                    options={activeDepts.map((d) => d.name)}
                    value={selectedDeptNames}
                    onChange={handleMultiDeptChange}
                    placeholder="Search & select eligible departments..."
                  />
                </div>
              </div>
            </section>

            {/* C. Contact Information */}
            <section className="border-t border-gray-100 pt-5 dark:border-gray-800">
              <h2 className="mb-3 border-b border-gray-100 pb-2 text-sm font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                C. Contact Information
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Phone Number
                  </label>
                  <PhoneInputField
                    value={phone}
                    onChange={(val) => {
                      setPhone(val);
                      setDirty(true);
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="staff@hospital.com"
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  />
                </div>
              </div>
            </section>

            {/* D. Account & Existing Record Mapping */}
            <section className="border-t border-gray-100 pt-5 dark:border-gray-800">
              <h2 className="mb-3 border-b border-gray-100 pb-2 text-sm font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                D. Account & Existing Record Mapping
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Linked HMS User Account (Optional)
                  </label>
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Filter HMS users..."
                    className="mb-1.5 h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  />
                  <select
                    value={linkedUserId}
                    onChange={(e) => {
                      setLinkedUserId(e.target.value);
                      setDirty(true);
                    }}
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  >
                    <option value="">No User Account Linked (Schedulable without login)</option>
                    {filteredUsers.map((u) => (
                      <option key={u.id} value={String(u.id)}>
                        {u.username} ({u.role})
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-gray-500">
                    Linking a user account does not modify RBAC roles or permissions.
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Linked Doctor Master Record
                  </label>
                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs dark:border-gray-700 dark:bg-gray-800">
                    {existingStaff?.consultantDoctorId ? (
                      <div className="space-y-1">
                        <span className="inline-block rounded bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                          Doctor Master Linked (#{existingStaff.consultantDoctorId})
                        </span>
                        <div className="text-gray-600 dark:text-gray-300">
                          Code: {existingStaff.consultantDoctorCode || "—"} · Identity & specialization stay synchronized from Consultant Doctor Master.
                        </div>
                      </div>
                    ) : (
                      <span className="text-gray-500">
                        Standalone Staff Profile (Not mapped to Consultant Doctor Master).
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* E. Scheduling Configuration */}
            <section className="border-t border-gray-100 pt-5 dark:border-gray-800">
              <h2 className="mb-3 border-b border-gray-100 pb-2 text-sm font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                E. Scheduling Configuration
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Maximum Weekly Duty Hours (Individual Override)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="168"
                    value={maxWeeklyHours}
                    onChange={(e) => {
                      setMaxWeeklyHours(e.target.value);
                      setDirty(true);
                    }}
                    placeholder={
                      policy?.maxWeeklyDutyHours
                        ? `Inherited from policy (${policy.maxWeeklyDutyHours}h)`
                        : "No weekly limit configured"
                    }
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  />
                  <div className="mt-1 text-[11px] text-gray-500">
                    {maxWeeklyHours.trim()
                      ? `Individually configured: ${maxWeeklyHours}h/week`
                      : policy?.maxWeeklyDutyHours
                        ? `Inherited from Hospital Scheduling Policy: ${policy.maxWeeklyDutyHours}h/week`
                        : "Not configured individually or in hospital policy"}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Scheduling Status
                  </label>
                  <label className="flex h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-gray-200 px-3 text-sm dark:border-gray-700">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => {
                        setIsActive(e.target.checked);
                        setDirty(true);
                      }}
                      className="h-4 w-4"
                    />
                    <span className="font-medium text-gray-800 dark:text-white">
                      {isActive ? "Active (Eligible for Duty Roster)" : "Inactive (Excluded from new duties)"}
                    </span>
                  </label>

                  {!isActive && impact && impact.futureDutiesCount > 0 && (
                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
                      Warning: {impact.futureDutiesCount} future duty assignment(s) will be flagged for replacement if saved as Inactive.
                    </div>
                  )}
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Notes
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="Optional internal scheduling notes..."
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  />
                </div>
              </div>
            </section>

            {/* Bottom Action Bar matching standard Masters */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-5 dark:border-gray-800">
              <button
                type="button"
                onClick={handleCancelOrBack}
                className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
              >
                Back to Staff Master
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCancelOrBack}
                  className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                >
                  Cancel
                </button>
                {!isEdit && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveStaff("saveNext")}
                    className="inline-flex items-center justify-center rounded-lg border border-brand-500 px-4 py-2.5 text-sm font-medium text-brand-500 transition hover:bg-brand-50 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25 dark:border-brand-500 dark:text-brand-400 dark:hover:bg-brand-500/10 disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Save Next"}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25 disabled:opacity-50"
                >
                  {saving ? "Saving..." : isEdit ? "Update" : "Save"}
                </button>
              </div>
            </div>
          </form>
        )}
        </div>
      </div>
    </PageLayout>
  );
}

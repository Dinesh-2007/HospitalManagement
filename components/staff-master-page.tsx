"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { PageLayout } from "@/components/page-layout";
import { useRBAC } from "@/components/context/RBACContext";
import { useHospitalTimezone } from "@/components/context/HospitalTimezoneContext";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import {
  fetchStaffByIdApi,
  fetchStaffMasterApi,
  saveStaffCategoryApi,
  saveStaffResourceApi,
  type DepartmentOptionDto,
  type StaffCategoryDto,
  type StaffDeactivationImpactDto,
  type StaffResourceDto,
} from "@/lib/api";

const LIVE_TOPICS = ["resources"] as const;
const EMPLOYMENT_TYPES = [
  "Full-Time",
  "Part-Time",
  "Contract",
  "Visiting",
  "On-Call",
  "Not Configured",
] as const;
const PAGE_SIZE = 15;

export function StaffMasterPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");
  const encodedHname = encodeURIComponent(hname);
  const { timezone } = useHospitalTimezone();
  const { isAdmin, canAccess } = useRBAC();

  const [tab, setTab] = useState<"staff" | "categories">(
    searchParams.get("tab") === "categories" ? "categories" : "staff",
  );
  const [staff, setStaff] = useState<StaffResourceDto[]>([]);
  const [categories, setCategories] = useState<StaffCategoryDto[]>([]);
  const [departments, setDepartments] = useState<DepartmentOptionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // URL-synced filters
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [catFilter, setCatFilter] = useState(searchParams.get("cat") ?? "");
  const [deptFilter, setDeptFilter] = useState(searchParams.get("dept") ?? "");
  const [empFilter, setEmpFilter] = useState(searchParams.get("emp") ?? "");
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "inactive">(
    (searchParams.get("status") as "" | "active" | "inactive") || "",
  );
  const [page, setPage] = useState(Math.max(1, Number(searchParams.get("page") || 1)));
  const [expandedEligId, setExpandedEligId] = useState<number | null>(null);

  // Small deactivation confirm dialog
  const [toggleTarget, setToggleTarget] = useState<{
    staff: StaffResourceDto;
    impact: StaffDeactivationImpactDto | null;
    loading: boolean;
  } | null>(null);
  const [toggling, setToggling] = useState(false);

  // Inline Staff Categories tab form (no popup)
  const [catEditId, setCatEditId] = useState<number | null>(null);
  const [catCode, setCatCode] = useState("");
  const [catName, setCatName] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [catOrder, setCatOrder] = useState(10);
  const [catActive, setCatActive] = useState(true);
  const [savingCat, setSavingCat] = useState(false);

  const canCreate = isAdmin || canAccess("/resource-management/actions/staff-create") || canAccess("/masters/administrative-general-masters/staff-master");
  const canEdit = isAdmin || canAccess("/resource-management/actions/staff-edit") || canAccess("/masters/administrative-general-masters/staff-master");
  const canDeactivate = isAdmin || canAccess("/resource-management/actions/staff-deactivate") || canAccess("/masters/administrative-general-masters/staff-master");
  const canManageCats = isAdmin || canAccess("/resource-management/actions/staff-categories") || canAccess("/masters/administrative-general-masters/staff-master");
  const canSyncDocs = isAdmin || canAccess("/resource-management/actions/staff-sync-doctors") || canAccess("/masters/administrative-general-masters/staff-master");

  const listQueryString = useMemo(() => {
    const qs = new URLSearchParams();
    if (tab !== "staff") qs.set("tab", tab);
    if (search.trim()) qs.set("q", search.trim());
    if (catFilter) qs.set("cat", catFilter);
    if (deptFilter) qs.set("dept", deptFilter);
    if (empFilter) qs.set("emp", empFilter);
    if (statusFilter) qs.set("status", statusFilter);
    if (page > 1) qs.set("page", String(page));
    return qs.toString();
  }, [tab, search, catFilter, deptFilter, empFilter, statusFilter, page]);

  useEffect(() => {
    const base = `/${encodedHname}/masters/administrative-general-masters/staff-master`;
    const nextUrl = listQueryString ? `${base}?${listQueryString}` : base;
    router.replace(nextUrl, { scroll: false });
  }, [encodedHname, listQueryString, router]);

  const loadData = useCallback(
    async (explicitSync = false) => {
      if (!hname) return;
      setLoading(true);
      setError("");
      try {
        const data = await fetchStaffMasterApi(hname, explicitSync);
        setStaff(data.staff);
        setCategories(data.categories);
        setDepartments(data.departments);
        if (explicitSync) {
          setNotice("Doctor Master reconciliation & staff directory refreshed.");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load staff master.");
      } finally {
        setLoading(false);
      }
    },
    [hname],
  );

  useEffect(() => {
    const id = window.setTimeout(() => void loadData(false), 0);
    return () => window.clearTimeout(id);
  }, [loadData]);

  useLiveRefresh(hname, LIVE_TOPICS, () => void loadData(false), { enabled: Boolean(hname) });

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staff.filter((s) => {
      if (catFilter && String(s.categoryId) !== catFilter) return false;
      if (deptFilter && !s.eligibleDepartmentIds.includes(Number(deptFilter))) return false;
      if (empFilter && s.employmentType !== empFilter) return false;
      if (statusFilter === "active" && !s.isActive) return false;
      if (statusFilter === "inactive" && s.isActive) return false;
      if (q) {
        return (
          s.staffName.toLowerCase().includes(q) ||
          s.staffCode.toLowerCase().includes(q) ||
          s.designation.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [staff, catFilter, deptFilter, empFilter, statusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredStaff.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedStaff = useMemo(
    () => filteredStaff.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredStaff, safePage],
  );

  const openToggleConfirm = async (row: StaffResourceDto) => {
    if (!row.isActive) {
      setToggleTarget({ staff: row, impact: null, loading: false });
      return;
    }
    setToggleTarget({ staff: row, impact: null, loading: true });
    try {
      const res = await fetchStaffByIdApi(hname, row.id);
      setToggleTarget({ staff: row, impact: res.impact, loading: false });
    } catch {
      setToggleTarget({ staff: row, impact: null, loading: false });
    }
  };

  const confirmToggleStatus = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    setError("");
    try {
      const s = toggleTarget.staff;
      await saveStaffResourceApi(hname, {
        id: s.id,
        staffName: s.staffName,
        categoryId: s.categoryId,
        designation: s.designation || null,
        primaryDepartmentId: s.primaryDepartmentId,
        eligibleDepartmentIds: s.eligibleDepartmentIds,
        employmentType: s.employmentType,
        phone: s.phone || null,
        email: s.email || null,
        isActive: !s.isActive,
        linkedUserId: s.linkedUserId,
        maxWeeklyHours: s.maxWeeklyHours,
        notes: s.notes || null,
      });
      setToggleTarget(null);
      setNotice(
        s.isActive
          ? `${s.staffName} deactivated. Historical records preserved.`
          : `${s.staffName} reactivated.`,
      );
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update staff status.");
    } finally {
      setToggling(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCat(true);
    setError("");
    setNotice("");
    try {
      await saveStaffCategoryApi(hname, {
        id: catEditId ?? undefined,
        code: catCode.trim().toUpperCase(),
        name: catName.trim(),
        description: catDesc.trim() || null,
        displayOrder: Number(catOrder) || 10,
        isActive: catActive,
      });
      setCatEditId(null);
      setCatCode("");
      setCatName("");
      setCatDesc("");
      setCatOrder(10);
      setCatActive(true);
      setNotice(catEditId ? "Staff category updated." : "Staff category created.");
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save staff category.");
    } finally {
      setSavingCat(false);
    }
  };

  const startEditCategory = (c: StaffCategoryDto) => {
    setCatEditId(c.id);
    setCatCode(c.code);
    setCatName(c.name);
    setCatDesc(c.description ?? "");
    setCatOrder(c.displayOrder);
    setCatActive(c.isActive);
  };

  const resetCategoryForm = () => {
    setCatEditId(null);
    setCatCode("");
    setCatName("");
    setCatDesc("");
    setCatOrder(10);
    setCatActive(true);
  };

  const returnParam = listQueryString ? `?return=${encodeURIComponent(listQueryString)}` : "";

  return (
    <PageLayout title="Staff Master">
      <PageLayout title="Masters - Administrative General Masters - Staff Master">
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white">
                Hospital Staff Master
              </h1>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Authoritative schedulable staff registry for Resource Management ({timezone}).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-gray-800">
                <button
                  type="button"
                  onClick={() => setTab("staff")}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${tab === "staff"
                      ? "bg-white text-gray-900 shadow-xs dark:bg-gray-700 dark:text-white"
                      : "text-gray-600 dark:text-gray-300"
                    }`}
                >
                  Staff Directory ({staff.length})
                </button>
                {canManageCats && (
                  <button
                    type="button"
                    onClick={() => setTab("categories")}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${tab === "categories"
                        ? "bg-white text-gray-900 shadow-xs dark:bg-gray-700 dark:text-white"
                        : "text-gray-600 dark:text-gray-300"
                      }`}
                  >
                    Staff Categories ({categories.length})
                  </button>
                )}
              </div>
              {canSyncDocs && (
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  Sync Doctors & Refresh
                </button>
              )}
              {canCreate && (
                <Link
                  href={`/${encodedHname}/masters/administrative-general-masters/staff-master/new${returnParam}`}
                  className="inline-flex h-9 items-center rounded-lg bg-brand-500 px-3.5 text-xs font-semibold text-white hover:bg-brand-600"
                >
                  + Add Staff Member
                </Link>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-300">
              {notice}
            </div>
          )}

          {tab === "categories" ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {/* Inline Category Form */}
              <form
                onSubmit={handleSaveCategory}
                className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/60 space-y-3 h-fit"
              >
                <div className="flex items-center justify-between border-b border-gray-100 pb-2 dark:border-gray-800">
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                    {catEditId ? "Edit Staff Category" : "Add Staff Category"}
                  </h2>
                  {catEditId && (
                    <button type="button" onClick={resetCategoryForm} className="text-xs text-gray-500 hover:underline">
                      Cancel Edit
                    </button>
                  )}
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <label className="mb-1 block font-medium text-gray-700 dark:text-gray-300">
                      Category Code *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={catCode}
                      onChange={(e) => setCatCode(e.target.value.toUpperCase())}
                      placeholder="e.g., TECH"
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-gray-700 dark:text-gray-300">
                      Category Name *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                      placeholder="e.g., Lab Technician"
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-gray-700 dark:text-gray-300">
                      Description
                    </label>
                    <input
                      type="text"
                      value={catDesc}
                      onChange={(e) => setCatDesc(e.target.value)}
                      placeholder="Optional description"
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block font-medium text-gray-700 dark:text-gray-300">
                        Display Order
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={catOrder}
                        onChange={(e) => setCatOrder(Number(e.target.value))}
                        className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                      />
                    </div>
                    <div className="flex items-end pb-2">
                      <label className="inline-flex items-center gap-2 font-medium text-gray-700 dark:text-gray-300">
                        <input
                          type="checkbox"
                          checked={catActive}
                          onChange={(e) => setCatActive(e.target.checked)}
                        />
                        Active
                      </label>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={savingCat}
                    className="w-full rounded-lg bg-brand-500 py-2 font-semibold text-white hover:bg-brand-600 disabled:opacity-45"
                  >
                    {savingCat ? "Saving..." : catEditId ? "Update Category" : "+ Save Category"}
                  </button>
                </div>
              </form>

              {/* Category Table */}
              <div className="lg:col-span-2 overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
                <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
                  <thead className="bg-gray-50 dark:bg-gray-800/80">
                    <tr>
                      <th className="px-4 py-3 text-left font-medium text-gray-600 dark:text-gray-300">ID / Code</th>
                      <th className="px-4 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Category Name</th>
                      <th className="px-4 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Order</th>
                      <th className="px-4 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Status</th>
                      <th className="px-4 py-3 text-right font-medium text-gray-600 dark:text-gray-300">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {categories.map((c) => (
                      <tr key={c.id} className="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
                        <td className="px-4 py-3 font-mono text-xs text-gray-500">
                          #{c.id} · {c.code}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-gray-900 dark:text-white">{c.name}</div>
                          {c.description && <div className="text-[11px] text-gray-500">{c.description}</div>}
                        </td>
                        <td className="px-4 py-3 text-center">{c.displayOrder}</td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.isActive
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                : "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                              }`}
                          >
                            {c.isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => startEditCategory(c)}
                            className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <>
              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search staff name, code, designation..."
                  className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-800 placeholder:text-gray-400 dark:border-gray-700 dark:bg-gray-800 dark:text-white sm:w-64"
                />
                <select
                  value={catFilter}
                  onChange={(e) => {
                    setCatFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={String(c.id)}>{c.name}</option>
                  ))}
                </select>
                <select
                  value={deptFilter}
                  onChange={(e) => {
                    setDeptFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  <option value="">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={String(d.id)}>{d.name}</option>
                  ))}
                </select>
                <select
                  value={empFilter}
                  onChange={(e) => {
                    setEmpFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  <option value="">All Employment Types</option>
                  {EMPLOYMENT_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as "" | "active" | "inactive");
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  <option value="">All Status</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
                <span className="ml-auto text-xs text-gray-500">
                  Showing {pagedStaff.length} of {filteredStaff.length} staff
                </span>
              </div>

              {/* Staff Directory Table */}
              <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/60">
                <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm dark:divide-gray-800">
                  <thead className="bg-gray-50 dark:bg-gray-800/80">
                    <tr>
                      <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Staff ID / Code</th>
                      <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Staff Name</th>
                      <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Category</th>
                      <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Designation</th>
                      <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Primary Dept</th>
                      <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Eligible Depts</th>
                      <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Employment</th>
                      <th className="px-3.5 py-3 text-left font-medium text-gray-600 dark:text-gray-300">Account / Mapping</th>
                      <th className="px-3.5 py-3 text-center font-medium text-gray-600 dark:text-gray-300">Status</th>
                      <th className="px-3.5 py-3 text-right font-medium text-gray-600 dark:text-gray-300">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {loading ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-8 text-center text-xs text-gray-500">
                          Loading staff directory...
                        </td>
                      </tr>
                    ) : pagedStaff.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-8 text-center text-xs text-gray-500">
                          No staff records match your filters.
                        </td>
                      </tr>
                    ) : (
                      pagedStaff.map((s) => {
                        const firstDept = s.eligibleDepartmentNames[0];
                        const extraCount = Math.max(0, s.eligibleDepartmentNames.length - 1);
                        const isExpanded = expandedEligId === s.id;
                        const mappingLabel = s.consultantDoctorId
                          ? "Doctor Master Linked"
                          : s.linkedUsername
                            ? "User Account Linked"
                            : "Standalone Staff Profile";

                        return (
                          <tr key={s.id} className="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
                            <td className="px-3.5 py-3 font-mono text-xs font-semibold text-gray-600 dark:text-gray-300">
                              {s.staffCode}
                            </td>
                            <td className="px-3.5 py-3 font-semibold text-gray-900 dark:text-white">
                              {s.staffName}
                            </td>
                            <td className="px-3.5 py-3">
                              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                                {s.categoryName}
                              </span>
                            </td>
                            <td className="px-3.5 py-3 text-xs text-gray-600 dark:text-gray-300">
                              {s.designation || "—"}
                            </td>
                            <td className="px-3.5 py-3 text-xs text-gray-700 dark:text-gray-300">
                              {s.primaryDepartmentName}
                            </td>
                            <td className="px-3.5 py-3 text-xs">
                              {s.eligibleDepartmentNames.length === 0 ? (
                                <span className="text-gray-400">None</span>
                              ) : (
                                <div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                                      {firstDept}
                                    </span>
                                    {extraCount > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setExpandedEligId(isExpanded ? null : s.id)}
                                        className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700 hover:underline dark:bg-brand-500/15 dark:text-brand-300"
                                      >
                                        {isExpanded ? "Hide" : `+${extraCount} more`}
                                      </button>
                                    )}
                                  </div>
                                  {isExpanded && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {s.eligibleDepartmentNames.slice(1).map((dn) => (
                                        <span
                                          key={dn}
                                          className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                                        >
                                          {dn}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-3.5 py-3 text-xs text-gray-600 dark:text-gray-300">
                              {s.employmentType}
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="flex flex-wrap gap-1 text-[10px]">
                                <span
                                  className={`rounded px-1.5 py-0.5 font-medium ${s.consultantDoctorId
                                      ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                                      : s.linkedUsername
                                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                        : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                                    }`}
                                >
                                  {mappingLabel}
                                </span>
                                {s.consultantDoctorId && s.linkedUsername && (
                                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                                    User: {s.linkedUsername}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3.5 py-3 text-center">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.isActive
                                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                    : "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                                  }`}
                              >
                                {s.isActive ? "Active" : "Inactive"}
                              </span>
                            </td>
                            <td className="px-3.5 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {canEdit && (
                                  <Link
                                    href={`/${encodedHname}/masters/administrative-general-masters/staff-master/${s.id}${returnParam}`}
                                    className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                                  >
                                    Edit
                                  </Link>
                                )}
                                {canDeactivate && !s.consultantDoctorId && (
                                  <button
                                    type="button"
                                    onClick={() => void openToggleConfirm(s)}
                                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${s.isActive
                                        ? "border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/40 dark:text-red-400"
                                        : "border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/40"
                                      }`}
                                  >
                                    {s.isActive ? "Deactivate" : "Activate"}
                                  </button>
                                )}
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
              {totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>
                    Page {safePage} of {totalPages}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-gray-200 px-3 py-1 disabled:opacity-45 dark:border-gray-700"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="rounded-lg border border-gray-200 px-3 py-1 disabled:opacity-45 dark:border-gray-700"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Small Deactivation Confirmation Dialog */}
          {toggleTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
              <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  {toggleTarget.staff.isActive
                    ? `Deactivate ${toggleTarget.staff.staffName}?`
                    : `Reactivate ${toggleTarget.staff.staffName}?`}
                </h3>
                <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                  {toggleTarget.staff.isActive
                    ? "Inactive staff are excluded from new allocations while historical assignments and reports remain preserved."
                    : "This staff member will become eligible for scheduling again."}
                </p>

                {toggleTarget.loading ? (
                  <div className="mt-3 text-xs text-gray-500">Checking future roster dependencies...</div>
                ) : (
                  toggleTarget.impact &&
                  toggleTarget.impact.futureDutiesCount > 0 && (
                    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
                      <strong>Dependency Warning:</strong> {toggleTarget.impact.futureDutiesCount} future duty assignment(s) ({toggleTarget.impact.publishedFutureDutiesCount} published) will be flagged for replacement in Duty Roster.
                      <ul className="mt-1.5 max-h-24 overflow-y-auto space-y-0.5 text-[11px]">
                        {toggleTarget.impact.affectedDuties.slice(0, 6).map((d) => (
                          <li key={d.id}>
                            • {d.dutyDate} · {d.shiftCode ?? "OFF"} ({d.departmentName}) [{d.rosterStatus}]
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                )}

                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setToggleTarget(null)}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium dark:border-gray-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={toggling || toggleTarget.loading}
                    onClick={() => void confirmToggleStatus()}
                    className={`rounded-lg px-4 py-1.5 text-xs font-semibold text-white ${toggleTarget.staff.isActive ? "bg-red-600 hover:bg-red-700" : "bg-emerald-600 hover:bg-emerald-700"
                      }`}
                  >
                    {toggling ? "Updating..." : toggleTarget.staff.isActive ? "Confirm Deactivate" : "Confirm Activate"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </PageLayout>
      );
}

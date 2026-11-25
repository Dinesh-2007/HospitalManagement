"use client";

import { useCallback, useEffect, useState } from "react";
import { SuperAdminShell } from "../../../components/super-admin/SuperAdminShell";
import { getAssignablePages, PAGE_GROUPS, PAGE_REGISTRY, type PageEntry } from "../../../lib/page-registry";
import {
  createSuperAdminTenantApi,
  deleteTenantApi,
  fetchPageGroupsApi,
  fetchSuperAdminTenantsApi,
  fetchTenantFeaturesApi,
  resetTenantAdminPasswordApi,
  saveTenantFeaturesApi,
  saveTenantSettingsApi,
  updateTenantDetailsApi,
  type SuperAdminPageGroup,
  type SuperAdminTenant,
} from "@/lib/api";

const assignablePages = getAssignablePages();
const allAssignablePageKeys = PAGE_REGISTRY.filter((p) => !p.isAdminOnly).map((p) => p.key);

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number | string;
  color: string;
}) {
  return (
    <div className={`rounded-2xl border ${color} bg-white/[0.02] px-5 py-4`}>
      <div className="text-2xl font-bold text-white">{value}</div>
      <div className="mt-0.5 text-xs text-slate-400">{label}</div>
    </div>
  );
}

function FeatureChecklist({
  selected,
  onChange,
  pageGroups,
}: {
  selected: Set<string>;
  onChange: (keys: Set<string>) => void;
  pageGroups: SuperAdminPageGroup[];
}) {
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    new Set(PAGE_GROUPS.slice(0, 3)),
  );

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };

  const toggleGroup = (pages: PageEntry[]) => {
    const allKeys = pages.map((p) => p.key);
    const allSelected = allKeys.every((k) => selected.has(k));
    const next = new Set(selected);
    for (const k of allKeys) {
      if (allSelected) next.delete(k);
      else next.add(k);
    }
    onChange(next);
  };

  const applyPageGroup = (group: SuperAdminPageGroup) => {
    const next = new Set(selected);
    for (const key of group.page_keys) next.add(key);
    onChange(next);
  };

  const toggleGroupExpand = (group: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-xl border border-violet-500/20 bg-violet-500/5 px-4 py-3">
        <input
          type="checkbox"
          id="full-access"
          checked={selected.size === 0}
          onChange={(e) =>
            onChange(e.target.checked ? new Set() : new Set(allAssignablePageKeys))
          }
          className="h-4 w-4 rounded border-violet-500/30 bg-violet-500/10 text-violet-500 focus:ring-violet-500"
        />
        <label htmlFor="full-access" className="cursor-pointer">
          <div className="text-sm font-medium text-violet-300">
            Full Access (all pages)
          </div>
          <div className="text-xs text-slate-500">
            Leave checked for unrestricted access, or uncheck to restrict to specific pages
          </div>
        </label>
      </div>

      {pageGroups.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <div className="mb-2 text-xs font-medium text-slate-400">
            Quick-apply page groups:
          </div>
          <div className="flex flex-wrap gap-2">
            {pageGroups.map((group) => (
              <button
                key={group.id}
                type="button"
                onClick={() => applyPageGroup(group)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500/10 px-2.5 py-1 text-xs font-medium text-violet-300 transition hover:bg-violet-500/20"
              >
                + {group.name}
                <span className="text-violet-500">({group.page_keys.length})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {selected.size > 0 && (
        <>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {PAGE_GROUPS.filter((g) => assignablePages[g]).map((group) => {
              const subgroups = assignablePages[group];
              const allGroupPages = Object.values(subgroups).flat();
              const checkedCount = allGroupPages.filter((p) => selected.has(p.key)).length;
              const isOpen = expandedGroups.has(group);

              return (
                <div key={group} className="overflow-hidden rounded-xl border border-white/10">
                  <div className="flex items-center gap-2 bg-white/5 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => toggleGroupExpand(group)}
                      className="flex flex-1 items-center gap-2 text-left"
                    >
                      <svg
                        className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                          isOpen ? "rotate-90" : ""
                        }`}
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                      </svg>
                      <span className="text-xs font-semibold text-slate-200">{group}</span>
                      <span className="ml-auto text-xs text-slate-500">
                        {checkedCount}/{allGroupPages.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleGroup(allGroupPages)}
                      className="text-xs text-violet-400 hover:underline"
                    >
                      {checkedCount === allGroupPages.length ? "None" : "All"}
                    </button>
                  </div>
                  {isOpen && (
                    <div className="grid grid-cols-1 gap-y-0.5 px-3 py-2 sm:grid-cols-2">
                      {allGroupPages.map((page) => (
                        <label
                          key={page.key}
                          className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-white/5"
                        >
                          <input
                            type="checkbox"
                            checked={selected.has(page.key)}
                            onChange={() => toggle(page.key)}
                            className="h-3.5 w-3.5 rounded border-white/20 bg-white/10 text-violet-500 focus:ring-violet-500"
                          />
                          <span className="text-xs text-slate-300">{page.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              {selected.size} of {allAssignablePageKeys.length} pages selected
            </span>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => onChange(new Set(allAssignablePageKeys))}
                className="text-violet-400 hover:underline"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => onChange(new Set())}
                className="text-slate-500 hover:underline"
              >
                Full Access
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function CreateTenantModal({
  onClose,
  onCreated,
  pageGroups,
}: {
  onClose: () => void;
  onCreated: () => void;
  pageGroups: SuperAdminPageGroup[];
}) {
  const [form, setForm] = useState({
    hospitalName: "",
    adminMail: "",
    password: "",
    siteName: "",
    phoneNumber: "",
    country: "",
    timezone: "Asia/Kolkata",
    maxUsers: "",
    notes: "",
  });
  const [featureKeys, setFeatureKeys] = useState<Set<string>>(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof typeof form, value: string) =>
    setForm((f) => ({ ...f, [field]: value }));

  async function submit() {
    setIsSubmitting(true);
    setError(null);
    try {
      let parsedMaxUsers: number | null = null;
      if (form.maxUsers.trim()) {
        const num = Number(form.maxUsers);
        if (!Number.isInteger(num) || num <= 0) {
          setError("Max Users must be a positive whole number.");
          setIsSubmitting(false);
          return;
        }
        parsedMaxUsers = num;
      }

      await createSuperAdminTenantApi({
        hospitalName: form.hospitalName,
        adminMail: form.adminMail,
        password: form.password,
        siteName: form.siteName,
        phoneNumber: form.phoneNumber,
        country: form.country || undefined,
        timezone: form.timezone,
        maxUsers: parsedMaxUsers,
        notes: form.notes.trim() || null,
        featureKeys: featureKeys.size > 0 ? [...featureKeys] : undefined,
      });

      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm">
      <div className="my-8 w-full max-w-2xl rounded-2xl border border-white/10 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">Create New Tenant</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              { label: "Hospital Name *", field: "hospitalName" as const, placeholder: "City General Hospital" },
              { label: "Site Name (URL) *", field: "siteName" as const, placeholder: "city-general" },
              { label: "Admin Email *", field: "adminMail" as const, placeholder: "admin@cityhospital.com" },
              { label: "Admin Password *", field: "password" as const, placeholder: "Secure password", type: "password" },
              { label: "Phone Number", field: "phoneNumber" as const, placeholder: "+1 234 567 8900" },
              { label: "Country", field: "country" as const, placeholder: "India" },
            ].map(({ label, field, placeholder, type }) => (
              <div key={field}>
                <label className="mb-1.5 block text-xs font-medium text-slate-400">{label}</label>
                <input
                  type={type ?? "text"}
                  value={form[field]}
                  onChange={(e) => update(field, e.target.value)}
                  placeholder={placeholder}
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>
            ))}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">Max Users</label>
              <input
                type="number"
                min={1}
                value={form.maxUsers}
                onChange={(e) => update("maxUsers", e.target.value)}
                placeholder="Unlimited"
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">Notes</label>
              <input
                value={form.notes}
                onChange={(e) => update("notes", e.target.value)}
                placeholder="Internal notes"
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium text-slate-400">Feature Access</label>
            <FeatureChecklist selected={featureKeys} onChange={setFeatureKeys} pageGroups={pageGroups} />
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 px-4 py-2 text-sm text-slate-400 transition hover:bg-white/5 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting || !form.hospitalName || !form.siteName || !form.adminMail || !form.password}
            onClick={() => void submit()}
            className="rounded-xl bg-violet-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
          >
            {isSubmitting ? "Creating..." : "Create Tenant"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DeleteTenantModal({
  tenant,
  onClose,
  onDeleted,
}: {
  tenant: SuperAdminTenant;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [confirmText, setConfirmText] = useState("");
  const [dropDatabase, setDropDatabase] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setIsDeleting(true);
    setError(null);
    try {
      await deleteTenantApi(tenant.site_name, { dropDatabase });
      onDeleted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete tenant");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-slate-900 p-6 shadow-2xl">
        <h2 className="text-lg font-semibold text-white">Delete Tenant</h2>
        <p className="mt-2 text-sm text-slate-400">
          This will permanently remove{" "}
          <span className="font-semibold text-white">{tenant.hospital_name}</span>{" "}
          (<span className="font-mono text-red-300">/{tenant.site_name}</span>) from
          the tenant directory.
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-400">
              Type <span className="font-mono text-white">{tenant.site_name}</span> to confirm
            </label>
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={tenant.site_name}
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-red-500/50 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-red-500/20 bg-red-500/5 px-3 py-2.5 text-xs text-red-300">
            <input
              type="checkbox"
              checked={dropDatabase}
              onChange={(e) => setDropDatabase(e.target.checked)}
              className="h-4 w-4 rounded border-red-500/40 bg-red-500/10 text-red-500 focus:ring-red-500"
            />
            Also drop tenant PostgreSQL database (irreversible)
          </label>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            {error}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 px-4 py-2 text-sm text-slate-400 transition hover:bg-white/5 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting || confirmText !== tenant.site_name}
            onClick={() => void handleDelete()}
            className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500 disabled:opacity-40"
          >
            {isDeleting ? "Deleting..." : "Delete Tenant"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TenantFeaturesPanel({
  tenant,
  pageGroups,
  onClose,
  onSaved,
}: {
  tenant: SuperAdminTenant;
  pageGroups: SuperAdminPageGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [featureKeys, setFeatureKeys] = useState<Set<string>>(new Set());
  const [maxUsers, setMaxUsers] = useState<string>(tenant.max_users?.toString() ?? "");
  const [notes, setNotes] = useState(tenant.notes ?? "");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [showDetails, setShowDetails] = useState(false);
  const [details, setDetails] = useState({
    hospitalName: tenant.hospital_name,
    adminMail: tenant.admin_mail,
    phoneNumber: tenant.phone_number,
    country: tenant.country ?? "",
    timezone: tenant.timezone,
    currencyCode: tenant.currency_code,
    currencyName: tenant.currency_name,
    currencySymbol: tenant.currency_symbol,
  });
  const [isSavingDetails, setIsSavingDetails] = useState(false);

  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [isResettingPw, setIsResettingPw] = useState(false);

  useEffect(() => {
    let active = true;
    fetchTenantFeaturesApi(tenant.site_name)
      .then((keys) => {
        if (active) setFeatureKeys(new Set(keys));
      })
      .catch(() => {
        if (active) setError("Failed to load feature gates.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenant.site_name]);

  async function save() {
    setIsSaving(true);
    setError(null);
    setMessage(null);
    try {
      let parsedMaxUsers: number | null = null;
      if (maxUsers.trim()) {
        const num = Number(maxUsers);
        if (!Number.isInteger(num) || num <= 0) {
          setError("Max Users must be a positive whole number.");
          setIsSaving(false);
          return;
        }
        parsedMaxUsers = num;
      }

      await Promise.all([
        saveTenantFeaturesApi(tenant.site_name, [...featureKeys]),
        saveTenantSettingsApi(tenant.site_name, {
          max_users: parsedMaxUsers,
          notes: notes.trim() || null,
        }),
      ]);
      setMessage("Saved successfully.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setIsSaving(false);
    }
  }

  async function saveDetails() {
    setIsSavingDetails(true);
    setError(null);
    setMessage(null);
    try {
      await updateTenantDetailsApi(tenant.site_name, {
        ...details,
        country: details.country.trim() || null,
      });
      setMessage("Tenant details updated.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update tenant details");
    } finally {
      setIsSavingDetails(false);
    }
  }

  async function resetAdminPassword() {
    if (newAdminPassword.trim().length < 8) {
      setError("Admin password must be at least 8 characters.");
      return;
    }
    setIsResettingPw(true);
    setError(null);
    setMessage(null);
    try {
      await resetTenantAdminPasswordApi(tenant.site_name, newAdminPassword);
      setNewAdminPassword("");
      setMessage("Tenant admin password reset successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset admin password");
    } finally {
      setIsResettingPw(false);
    }
  }

  return (
    <div className="mt-4 rounded-2xl border border-violet-500/20 bg-violet-500/[0.03] p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="font-semibold text-violet-300">
          Manage Tenant — {tenant.hospital_name}
        </h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-slate-300 transition hover:bg-white/5"
          >
            {showDetails ? "Hide Details" : "Edit Details & Password"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {showDetails && (
        <div className="mb-5 space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Hospital Metadata
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: "Hospital Name", key: "hospitalName" as const },
              { label: "Admin Email", key: "adminMail" as const },
              { label: "Phone Number", key: "phoneNumber" as const },
              { label: "Country", key: "country" as const },
              { label: "Timezone", key: "timezone" as const },
              { label: "Currency Code", key: "currencyCode" as const },
              { label: "Currency Name", key: "currencyName" as const },
              { label: "Currency Symbol", key: "currencySymbol" as const },
            ].map(({ label, key }) => (
              <div key={key}>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  {label}
                </label>
                <input
                  value={details[key]}
                  onChange={(e) =>
                    setDetails((d) => ({ ...d, [key]: e.target.value }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white focus:border-violet-500/50 focus:outline-none"
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={isSavingDetails}
              onClick={() => void saveDetails()}
              className="rounded-lg bg-slate-700 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-600 disabled:opacity-50"
            >
              {isSavingDetails ? "Updating..." : "Update Details"}
            </button>
          </div>

          <div className="border-t border-white/10 pt-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Reset Tenant Admin Password
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder="New admin password (min 8 chars)"
                className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none"
              />
              <button
                type="button"
                disabled={isResettingPw || newAdminPassword.trim().length < 8}
                onClick={() => void resetAdminPassword()}
                className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-40"
              >
                {isResettingPw ? "Resetting..." : "Reset Password"}
              </button>
            </div>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-xl bg-white/5" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">
                Max Users (blank = unlimited)
              </label>
              <input
                type="number"
                min={1}
                value={maxUsers}
                onChange={(e) => setMaxUsers(e.target.value)}
                placeholder="Unlimited"
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400">Notes</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Internal notes"
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
              />
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-slate-400">Feature Access</div>
            <FeatureChecklist
              selected={featureKeys}
              onChange={setFeatureKeys}
              pageGroups={pageGroups}
            />
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-4">
            <div>
              {message && <p className="text-sm text-green-400">{message}</p>}
              {error && <p className="text-sm text-red-400">{error}</p>}
            </div>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void save()}
              className="rounded-xl bg-violet-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
            >
              {isSaving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TenantsPage() {
  const [tenants, setTenants] = useState<SuperAdminTenant[]>([]);
  const [pageGroups, setPageGroups] = useState<SuperAdminPageGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [expandedTenant, setExpandedTenant] = useState<string | null>(null);
  const [togglingTenant, setTogglingTenant] = useState<string | null>(null);
  const [deletingTenant, setDeletingTenant] = useState<SuperAdminTenant | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshData = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    setError(null);
    try {
      const [tenantList, groupList] = await Promise.all([
        fetchSuperAdminTenantsApi(),
        fetchPageGroupsApi(),
      ]);
      setTenants(tenantList);
      setPageGroups(groupList);
    } catch {
      setError("Failed to load tenants.");
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetchSuperAdminTenantsApi(), fetchPageGroupsApi()])
      .then(([tenantList, groupList]) => {
        if (!active) return;
        setTenants(tenantList);
        setPageGroups(groupList);
      })
      .catch(() => {
        if (active) setError("Failed to load tenants.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function toggleEnabled(tenant: SuperAdminTenant) {
    setTogglingTenant(tenant.site_name);
    setError(null);
    try {
      await saveTenantSettingsApi(tenant.site_name, {
        is_enabled: !tenant.is_enabled,
      });
      await refreshData(true);
    } catch {
      setError("Failed to update tenant status.");
    } finally {
      setTogglingTenant(null);
    }
  }

  const filtered = tenants.filter(
    (t) =>
      t.hospital_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.site_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.admin_mail.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const activeCount = tenants.filter((t) => t.is_enabled).length;
  const disabledCount = tenants.length - activeCount;

  return (
    <SuperAdminShell>
      <div className="min-h-screen bg-slate-950 px-6 py-8">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">Tenants</h1>
            <p className="mt-1 text-sm text-slate-400">
              Manage hospital tenants, feature access, and account limits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/20 transition hover:bg-violet-500"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            New Tenant
          </button>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatCard label="Total Tenants" value={tenants.length} color="border-white/10" />
          <StatCard label="Active" value={activeCount} color="border-green-500/20" />
          <StatCard label="Disabled" value={disabledCount} color="border-red-500/20" />
          <StatCard
            label="With Restrictions"
            value={tenants.filter((t) => (t.feature_gate_count ?? 0) > 0).length}
            color="border-violet-500/20"
          />
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <div className="mb-4 flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5">
          <svg className="h-4 w-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803a7.5 7.5 0 0010.607 0z" />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tenants by name, site, or email..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
        </div>

        <div className="space-y-3">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-white/5" />
            ))
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/[0.02] py-16">
              <p className="text-sm text-slate-400">
                {searchQuery ? `No tenants matching "${searchQuery}"` : "No tenants yet."}
              </p>
            </div>
          ) : (
            filtered.map((tenant) => {
              const isExpanded = expandedTenant === tenant.site_name;
              const isToggling = togglingTenant === tenant.site_name;
              const gateCount = tenant.feature_gate_count ?? 0;

              return (
                <div
                  key={tenant.site_name}
                  className="rounded-2xl border border-white/10 bg-white/[0.03] transition"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-semibold text-white">
                          {tenant.hospital_name}
                        </span>
                        <span className="rounded-md bg-white/5 px-2 py-0.5 font-mono text-xs text-slate-400">
                          /{tenant.site_name}
                        </span>
                        {tenant.is_enabled ? (
                          <span className="rounded-full bg-green-500/15 px-2 py-0.5 text-xs font-medium text-green-400">
                            Active
                          </span>
                        ) : (
                          <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-medium text-red-400">
                            Suspended
                          </span>
                        )}
                        {gateCount > 0 && (
                          <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-xs font-medium text-violet-400">
                            {gateCount} features enabled
                          </span>
                        )}
                        {tenant.max_users && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-400">
                            max {tenant.max_users} users
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span>{tenant.admin_mail}</span>
                        {tenant.country && <span>{tenant.country}</span>}
                        <span>Created {new Date(tenant.created_at).toLocaleDateString()}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <a
                        href={`/${encodeURIComponent(tenant.site_name)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 transition hover:bg-white/5 hover:text-white"
                        title="Open tenant site"
                      >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
                        </svg>
                      </a>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTenant(isExpanded ? null : tenant.site_name)
                        }
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
                          isExpanded
                            ? "border-violet-500/50 bg-violet-500/20 text-violet-300"
                            : "border-white/10 text-slate-400 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 6h9.75M10.5 6a1.5 1.5 0 11-3 0m3 0a1.5 1.5 0 10-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-9.75 0h9.75" />
                        </svg>
                        Features
                      </button>

                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => void toggleEnabled(tenant)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition disabled:opacity-50 ${
                          tenant.is_enabled
                            ? "border-red-500/30 text-red-400 hover:bg-red-500/10"
                            : "border-green-500/30 text-green-400 hover:bg-green-500/10"
                        }`}
                      >
                        {isToggling ? "..." : tenant.is_enabled ? "Disable" : "Enable"}
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeletingTenant(tenant)}
                        title="Delete tenant"
                        className="inline-flex h-8 items-center rounded-lg border border-red-500/20 px-2.5 text-xs font-medium text-red-400 transition hover:bg-red-500/10"
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-white/5 px-5 pb-5">
                      <TenantFeaturesPanel
                        tenant={tenant}
                        pageGroups={pageGroups}
                        onClose={() => setExpandedTenant(null)}
                        onSaved={() => void refreshData(true)}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {showCreateModal && (
          <CreateTenantModal
            onClose={() => setShowCreateModal(false)}
            onCreated={() => {
              void refreshData();
            }}
            pageGroups={pageGroups}
          />
        )}

        {deletingTenant && (
          <DeleteTenantModal
            tenant={deletingTenant}
            onClose={() => setDeletingTenant(null)}
            onDeleted={() => {
              if (expandedTenant === deletingTenant.site_name) {
                setExpandedTenant(null);
              }
              void refreshData(true);
            }}
          />
        )}
      </div>
    </SuperAdminShell>
  );
}

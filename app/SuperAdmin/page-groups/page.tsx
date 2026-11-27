"use client";

import { useCallback, useEffect, useState } from "react";
import { SuperAdminShell } from "../../../components/super-admin/SuperAdminShell";
import { getAssignablePages, PAGE_GROUPS, PAGE_REGISTRY, type PageEntry } from "../../../lib/page-registry";
import {
  createPageGroupApi,
  deletePageGroupApi,
  fetchPageGroupsApi,
  updatePageGroupApi,
  type SuperAdminPageGroup,
} from "@/lib/api";

const assignablePages = getAssignablePages();

function PageChecklist({
  selected,
  onChange,
  readOnly = false,
}: {
  selected: Set<string>;
  onChange: (keys: Set<string>) => void;
  readOnly?: boolean;
}) {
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

  return (
      <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
        {PAGE_GROUPS.filter((g) => assignablePages[g]).map((group) => {
          const subgroups = assignablePages[group];
          const allGroupPages = Object.values(subgroups).flat();
          const checkedCount = allGroupPages.filter((p) => selected.has(p.key)).length;

          return (
                  <div key={group} className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
                    <div className="flex items-center gap-2 bg-gray-50 px-4 py-2.5 dark:bg-gray-700/50">
                      <span className="flex-1 text-sm font-semibold text-gray-900 dark:text-white">{group}</span>
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {checkedCount}/{allGroupPages.length}
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => toggleGroup(allGroupPages)}
                          className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
                        >
                          {checkedCount === allGroupPages.length ? "Deselect All" : "Select All"}
                        </button>
                      )}
                    </div>
                      <div className="px-4 py-3 bg-white dark:bg-gray-800">
                        <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                          {allGroupPages.map((page) => (
                            <label
                              key={page.key}
                    className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${readOnly ? "" : "cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50"
                                }`}
                            >
                              <input
                                type="checkbox"
                                checked={selected.has(page.key)}
                                disabled={readOnly}
                                onChange={() => !readOnly && toggle(page.key)}
                                className="h-3.5 w-3.5 rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                              />
                              <span className="text-sm text-gray-700 dark:text-gray-300">{page.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                    );
      })}
                  </div>
                  );
}

                  export default function PageGroupsPage() {
  const [groups, setGroups] = useState<SuperAdminPageGroup[]>([]);
                  const [isLoading, setIsLoading] = useState(true);
                  const [showForm, setShowForm] = useState(false);
                  const [editingGroup, setEditingGroup] = useState<SuperAdminPageGroup | null>(null);
                  const [formName, setFormName] = useState("");
                  const [formDesc, setFormDesc] = useState("");
                  const [formPages, setFormPages] = useState<Set<string>>(new Set());
                    const [isSubmitting, setIsSubmitting] = useState(false);
                    const [error, setError] = useState<string | null>(null);
                    const [message, setMessage] = useState<string | null>(null);

  const refreshGroups = useCallback(async () => {
                      setIsLoading(true);
                    setError(null);
                    try {
      const list = await fetchPageGroupsApi();
                    setGroups(list);
    } catch {
                      setError("Failed to load page groups.");
    } finally {
                      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
                      let active = true;
                    fetchPageGroupsApi()
      .then((list) => {
        if (active) setGroups(list);
      })
      .catch(() => {
        if (active) setError("Failed to load page groups.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
                      active = false;
    };
  }, []);

                    function openCreate() {
                      setEditingGroup(null);
                    setFormName("");
                    setFormDesc("");
                    setFormPages(new Set());
                    setError(null);
                    setMessage(null);
                    setShowForm(true);
  }

                    function openEdit(group: SuperAdminPageGroup) {
                      setEditingGroup(group);
                    setFormName(group.name);
                    setFormDesc(group.description ?? "");
                    setFormPages(new Set(group.page_keys));
                    setError(null);
                    setMessage(null);
                    setShowForm(true);
  }

                    async function saveGroup() {
                      setIsSubmitting(true);
                    setError(null);
                    try {
      if (editingGroup) {
                      await updatePageGroupApi({
                        id: editingGroup.id,
                        name: formName,
                        description: formDesc,
                        pageKeys: [...formPages],
                      });
      } else {
                      await createPageGroupApi({
                        name: formName,
                        description: formDesc,
                        pageKeys: [...formPages],
                      });
      }
                    setMessage(editingGroup ? "Group updated." : "Group created.");
                    setShowForm(false);
                    await refreshGroups();
    } catch (err) {
                      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
                      setIsSubmitting(false);
    }
  }

                    async function deleteGroup(id: number) {
    if (!confirm("Delete this page group?")) return;
                    setError(null);
                    try {
                      await deletePageGroupApi(id);
                    setMessage("Group deleted.");
                    await refreshGroups();
    } catch (err) {
                      setError(err instanceof Error ? err.message : "Failed to delete");
    }
  }

  const totalPages = PAGE_REGISTRY.filter((p) => !p.isAdminOnly).length;

                    return (
                    <SuperAdminShell>
                          <div className="space-y-6">
                            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                              <div>
                                  <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Page Groups</h1>
                                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                                    Create reusable bundles of pages. Apply them to tenants for quick feature assignment.
                                  </p>
                              </div>
                              <button
                                type="button"
                                onClick={openCreate}
                                className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white shadow-theme-xs transition hover:bg-brand-600"
                              >
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                </svg>
                                New Group
                              </button>
                            </div>

                            {message && (
                                <div className="rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-700 dark:border-success-800/40 dark:bg-success-900/20 dark:text-success-300">
                                  {message}
                                </div>
        )}
                                {error && !showForm && (
                                    <div className="rounded-xl border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700 dark:border-error-800/40 dark:bg-error-900/20 dark:text-error-300">
                                      {error}
                                    </div>
        )}

                                    {showForm && (
                                          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-gray-900/50 p-4 backdrop-blur-xs">
                                            <div className="my-8 w-full max-w-2xl rounded-2xl border border-gray-200 bg-white p-6 shadow-theme-lg dark:border-gray-700 dark:bg-gray-800">
                                              <div className="mb-5 flex items-center justify-between">
                                                  <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                                                    {editingGroup ? "Edit Page Group" : "Create Page Group"}
                                                  </h2>
                                                  <button
                                                    type="button"
                                                    onClick={() => setShowForm(false)}
                                                    className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
                                                  >
                                                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                                    </svg>
                                                  </button>
                                              </div>

                                              <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                                                <div>
                                                    <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                                      Group Name <span className="text-error-500">*</span>
                                                    </label>
                                                    <input
                                                      value={formName}
                                                      onChange={(e) => setFormName(e.target.value)}
                                                      placeholder="e.g., Outpatient Bundle"
                                                      className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                                      Description
                                                    </label>
                                                    <input
                                                      value={formDesc}
                                                      onChange={(e) => setFormDesc(e.target.value)}
                                                      placeholder="Optional description"
                                                      className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                                                    />
                                                </div>
                                              </div>

                                              <div className="mb-4">
                                                <div className="mb-2 flex items-center justify-between">
                                                    <label className="text-xs font-medium text-gray-700 dark:text-gray-300">
                                                      Pages ({formPages.size}/{totalPages} selected)
                                                    </label>
                                                    <div className="flex gap-3">
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          setFormPages(
                                                            new Set(PAGE_REGISTRY.filter((p) => !p.isAdminOnly).map((p) => p.key)),
                                                          )
                                                        }
                                                        className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
                                                      >
                                                        Select All
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() => setFormPages(new Set())}
                                                        className="text-xs text-gray-500 hover:underline dark:text-gray-400"
                                                      >
                                                        Clear
                                                      </button>
                                                    </div>
                                                </div>
                                                <PageChecklist selected={formPages} onChange={setFormPages} />
                                              </div>

                                              {error && <p className="mb-3 text-sm text-error-600 dark:text-error-400">{error}</p>}

                                                <div className="flex justify-end gap-3 border-t border-gray-100 dark:border-gray-700 pt-4">
                                                  <button
                                                    type="button"
                                                    onClick={() => setShowForm(false)}
                                                    className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                                                  >
                                                    Cancel
                                                  </button>
                                                  <button
                                                    type="button"
                                                    disabled={isSubmitting || !formName.trim()}
                                                    onClick={() => void saveGroup()}
                                                    className="rounded-xl bg-brand-500 px-5 py-2 text-sm font-semibold text-white shadow-theme-xs transition hover:bg-brand-600 disabled:opacity-50"
                                                  >
                                                    {isSubmitting ? "Saving..." : editingGroup ? "Update Group" : "Create Group"}
                                                  </button>
                                                </div>
                                              </div>
                                            </div>
        )}

                                            {isLoading ? (
                                              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                                {[1, 2, 3].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-800" />
                                                ))}
                                              </div>
                                            ) : groups.length === 0 ? (
                                                    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-white py-20 dark:border-gray-700 dark:bg-gray-800/50">
                                                      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100 dark:bg-gray-700">
                                                        <svg className="h-7 w-7 text-gray-500 dark:text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                                                          <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 7.125C2.25 6.504 2.754 6 3.375 6h6c.621 0 1.125.504 1.125 1.125v3.75c0 .621-.504 1.125-1.125 1.125h-6a1.125 1.125 0 01-1.125-1.125v-3.75zM14.25 8.625c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125v8.25c0 .621-.504 1.125-1.125 1.125h-5.25a1.125 1.125 0 01-1.125-1.125v-8.25zM3.75 16.125c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125v2.25c0 .621-.504 1.125-1.125 1.125h-5.25a1.125 1.125 0 01-1.125-1.125v-2.25z" />
                                                        </svg>
                                                      </div>
                                                        <p className="text-sm font-medium text-gray-700 dark:text-gray-300">No page groups yet</p>
                                                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                                                          Create bundles like &quot;Outpatient&quot; or &quot;Pharmacy&quot; for quick tenant assignment
                                                        </p>
                                                        <button
                                                          type="button"
                                                          onClick={openCreate}
                                                          className="mt-4 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-theme-xs transition hover:bg-brand-600"
                                                        >
                                                          Create First Group
                                                        </button>
                                                    </div>
                                                    ) : (
                                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                                      {groups.map((group) => (
                                                        <div
                                                          key={group.id}
                                                          className="group relative rounded-2xl border border-gray-200 bg-white p-5 shadow-theme-xs dark:border-gray-800 dark:bg-gray-800 transition hover:border-brand-300 dark:hover:border-brand-500/40"
                                                        >
                                                          <div className="flex items-start justify-between">
                                                            <div className="min-w-0 flex-1">
                                                              <h3 className="truncate font-semibold text-gray-900 dark:text-white">{group.name}</h3>
                                                              {group.description && (
                      <p className="mt-0.5 line-clamp-2 text-xs text-gray-500 dark:text-gray-400">
                        {group.description}
                      </p>
                    )}
                  </div>
                  <div className="ml-2 flex items-center gap-1 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <button
                      type="button"
                      title="Edit page group"
                      aria-label={`Edit ${group.name}`}
                      onClick={() => openEdit(group)}
                      className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      title="Delete page group"
                      aria-label={`Delete ${group.name}`}
                      onClick={() => void deleteGroup(group.id)}
                      className="rounded-lg p-1.5 text-error-500 hover:bg-error-50 hover:text-error-600 dark:text-error-400 dark:hover:bg-error-900/20"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                      </svg>
                    </button>
                  </div>
                </div>

                                                            <div className="mt-4 flex items-center gap-2">
                                                                <span className="inline-flex items-center rounded-lg bg-brand-50 border border-brand-200 px-2.5 py-1 text-xs font-medium text-brand-600 dark:bg-brand-500/15 dark:border-brand-500/20 dark:text-brand-400">
                                                                  {group.page_keys.length} pages
                                                                </span>
                                                                  <span className="text-xs text-gray-500 dark:text-gray-400">
                                                                    {new Date(group.created_at).toLocaleDateString()}
                                                                  </span>
                                                                </div>

                                                                {group.page_keys.length > 0 && (
                                                                  <div className="mt-3 flex flex-wrap gap-1">
                                                                    {group.page_keys.slice(0, 4).map((key) => (
                                                                      <span
                                                                        key={key}
                                                                        className="rounded bg-gray-100 dark:bg-gray-700/60 px-1.5 py-0.5 font-mono text-[10px] text-gray-600 dark:text-gray-300"
                                                                      >
                                                                        {key.split("/").pop()}
                                                                      </span>
                                                                    ))}
                                                                    {group.page_keys.length > 4 && (
                                                                        <span className="rounded bg-gray-100 dark:bg-gray-700/60 px-1.5 py-0.5 text-[10px] text-gray-500 dark:text-gray-400">
                                                                          +{group.page_keys.length - 4} more
                                                                        </span>
                    )}
                                                                      </div>
                                                                    )}
                                                                  </div>
                                                                ))}
                                                            </div>
        )}
                                                          </div>
                                                        </SuperAdminShell>
                                                      );
}

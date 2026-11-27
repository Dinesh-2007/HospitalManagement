"use client";

import { useCallback, useEffect, useState } from "react";
import { SuperAdminShell } from "@/components/super-admin/SuperAdminShell";
import { fetchAuditLogsApi, type AuditLogItem } from "@/lib/api";

const PAGE_SIZE = 30;

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [actionFilter, setActionFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(
    async (nextOffset: number, action: string, actor: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const data = await fetchAuditLogsApi({
          limit: PAGE_SIZE,
          offset: nextOffset,
          action: action.trim() || undefined,
          actor: actor.trim() || undefined,
        });
        setLogs(data.logs);
        setTotal(data.total);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load audit logs.");
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    fetchAuditLogsApi({ limit: PAGE_SIZE, offset: 0 })
      .then((data) => {
        if (!active) return;
        setLogs(data.logs);
        setTotal(data.total);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load audit logs.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function applyFilters(e: React.FormEvent) {
    e.preventDefault();
    setOffset(0);
    void loadLogs(0, actionFilter, actorFilter);
  }

  function changePage(nextOffset: number) {
    setOffset(nextOffset);
    void loadLogs(nextOffset, actionFilter, actorFilter);
  }

  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <SuperAdminShell>
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Audit Logs</h1>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Track Super Admin logins, tenant updates, feature gate changes, and admin actions.
                </p>
              </div>

              <form
                onSubmit={applyFilters}
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-theme-xs dark:border-gray-800 dark:bg-gray-800"
              >
                <input
                  type="text"
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  placeholder="Filter by action (e.g. tenant.)..."
                  className="min-w-[200px] flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                />
                <input
                  type="text"
                  value={actorFilter}
                  onChange={(e) => setActorFilter(e.target.value)}
                  placeholder="Filter by actor..."
                  className="min-w-[180px] flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-theme-xs transition hover:bg-brand-600"
                >
                  Search
                </button>
              </form>

              {error && (
                  <div className="rounded-xl border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700 dark:border-error-800/40 dark:bg-error-900/20 dark:text-error-300">
                    {error}
                  </div>
        )}

                    <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-theme-xs dark:border-gray-800 dark:bg-gray-800">
                      <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700/60 text-left text-sm">
                              <thead className="bg-gray-50 dark:bg-gray-700/50 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                                <tr>
                                  <th className="px-4 py-3">Timestamp</th>
                                  <th className="px-4 py-3">Actor</th>
                                  <th className="px-4 py-3">Action</th>
                                  <th className="px-4 py-3">Target</th>
                                  <th className="px-4 py-3">Details</th>
                                </tr>
                              </thead>
                                <tbody className="divide-y divide-gray-100 dark:divide-gray-700/60 text-gray-700 dark:text-gray-300">
                                  {isLoading ? (
                                    <tr>
                                        <td colSpan={5} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                                          Loading audit logs...
                                        </td>
                                    </tr>
                                  ) : logs.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="px-4 py-12 text-center text-gray-500 dark:text-gray-400">
                                          No audit events recorded yet.
                                        </td>
                                    </tr>
                                  ) : (
                                    logs.map((log) => (
                                          <tr key={log.id} className="hover:bg-gray-50/80 dark:hover:bg-gray-700/40 transition">
                                            <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500 dark:text-gray-400">
                                              {new Date(log.created_at).toLocaleString()}
                                            </td>
                                              <td className="whitespace-nowrap px-4 py-3 font-medium text-gray-900 dark:text-white">
                                                {log.actor}
                                              </td>
                                              <td className="whitespace-nowrap px-4 py-3">
                                                  <span className="rounded-md bg-brand-50 border border-brand-200 px-2 py-0.5 font-mono text-xs text-brand-600 dark:bg-brand-500/10 dark:border-brand-500/20 dark:text-brand-400">
                                                    {log.action}
                                                  </span>
                                              </td>
                                                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-gray-600 dark:text-gray-300">
                                                  {log.target_type ? `${log.target_type}${log.target_id ? `:${log.target_id}` : ""}` : "—"}
                                                </td>
                                                  <td className="max-w-xs truncate px-4 py-3 text-xs text-gray-500 dark:text-gray-400" title={log.details ? JSON.stringify(log.details) : ""}>
                                                    {log.details ? JSON.stringify(log.details) : "—"}
                                                  </td>
                                                </tr>
                                                ))
                )}
                                              </tbody>
                                            </table>
                                          </div>

                                          {/* Pagination */}
                                          {total > PAGE_SIZE && (
                                              <div className="flex items-center justify-between border-t border-gray-100 dark:border-gray-700/60 px-4 py-3 text-xs text-gray-500 dark:text-gray-400">
                                                <div>
                                                  Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
                                                </div>
                                                <div className="flex gap-2">
                                                  <button
                                                    type="button"
                                                    disabled={offset === 0 || isLoading}
                                                    onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}
                                                    className="rounded-lg border border-gray-200 bg-white px-3 py-1 text-gray-700 transition hover:bg-gray-50 disabled:opacity-40 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                                                  >
                                                    Previous
                                                  </button>
                                                  <span className="flex items-center px-2">
                                                    Page {currentPage} of {totalPages}
                                                  </span>
                                                  <button
                                                    type="button"
                                                    disabled={offset + PAGE_SIZE >= total || isLoading}
                                                    onClick={() => changePage(offset + PAGE_SIZE)}
                                                    className="rounded-lg border border-gray-200 bg-white px-3 py-1 text-gray-700 transition hover:bg-gray-50 disabled:opacity-40 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                                                  >
                                                    Next
                                                  </button>
                                                </div>
                                              </div>
          )}
                                            </div>
      </div>
                                      </SuperAdminShell>
                                    );
}

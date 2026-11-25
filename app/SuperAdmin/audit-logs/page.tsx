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

  return (
    <SuperAdminShell>
      <div className="min-h-screen bg-slate-950 px-6 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">Audit Logs</h1>
          <p className="mt-1 text-sm text-slate-400">
            Track Super Admin logins, tenant updates, feature gate changes, and admin actions.
          </p>
        </div>

        <form
          onSubmit={applyFilters}
          className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4"
        >
          <input
            type="text"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action (e.g. tenant.)..."
            className="min-w-[200px] flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none"
          />
          <input
            type="text"
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            placeholder="Filter by actor..."
            className="min-w-[180px] flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-violet-500"
          >
            Search
          </button>
        </form>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-white/10 text-left text-sm">
              <thead className="bg-white/[0.02] text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-slate-300">
                {isLoading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Loading audit logs...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                      No audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-white/[0.02]">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-400">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-white">
                        {log.actor}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="rounded-md bg-violet-500/15 px-2 py-0.5 font-mono text-xs text-violet-300">
                          {log.action}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-400">
                        {log.target_type ? `${log.target_type}:${log.target_id ?? ""}` : "-"}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 font-mono text-xs text-slate-500">
                        {log.details ? JSON.stringify(log.details) : "-"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-white/10 px-4 py-3 text-xs text-slate-400">
              <span>
                Showing {offset + 1}–{Math.min(offset + logs.length, total)} of {total}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={offset === 0 || isLoading}
                  onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}
                  className="rounded-lg border border-white/10 px-3 py-1.5 text-slate-300 hover:bg-white/5 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={offset + PAGE_SIZE >= total || isLoading}
                  onClick={() => changePage(offset + PAGE_SIZE)}
                  className="rounded-lg border border-white/10 px-3 py-1.5 text-slate-300 hover:bg-white/5 disabled:opacity-40"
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

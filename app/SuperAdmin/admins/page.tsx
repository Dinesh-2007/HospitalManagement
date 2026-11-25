"use client";

import { useCallback, useEffect, useState } from "react";
import { SuperAdminShell } from "@/components/super-admin/SuperAdminShell";
import {
  changeSuperAdminPasswordApi,
  createSuperAdminApi,
  deleteSuperAdminApi,
  fetchSuperAdminsApi,
  type SuperAdminAccount,
} from "@/lib/api";

export default function SuperAdminsPage() {
  const [admins, setAdmins] = useState<SuperAdminAccount[]>([]);
  const [currentUsername, setCurrentUsername] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const [currentPw, setCurrentPw] = useState("");
  const [nextPw, setNextPw] = useState("");
  const [isChangingPw, setIsChangingPw] = useState(false);

  const refreshAdmins = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    setError(null);
    try {
      const data = await fetchSuperAdminsApi();
      setAdmins(data.admins);
      setCurrentUsername(data.currentUsername);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Super Admins.");
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchSuperAdminsApi()
      .then((data) => {
        if (!active) return;
        setAdmins(data.admins);
        setCurrentUsername(data.currentUsername);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load Super Admins.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setIsCreating(true);
    setError(null);
    setMessage(null);
    try {
      await createSuperAdminApi({
        username: newUsername,
        password: newPassword,
      });
      setNewUsername("");
      setNewPassword("");
      setMessage("Super Admin account created.");
      await refreshAdmins(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create account.");
    } finally {
      setIsCreating(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setIsChangingPw(true);
    setError(null);
    setMessage(null);
    try {
      await changeSuperAdminPasswordApi({
        currentPassword: currentPw,
        newPassword: nextPw,
      });
      setCurrentPw("");
      setNextPw("");
      setMessage("Your password has been updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change password.");
    } finally {
      setIsChangingPw(false);
    }
  }

  async function handleDelete(admin: SuperAdminAccount) {
    if (!confirm(`Delete Super Admin "${admin.username}"?`)) return;
    setError(null);
    setMessage(null);
    try {
      await deleteSuperAdminApi(admin.id);
      setMessage(`Removed Super Admin "${admin.username}".`);
      await refreshAdmins(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete account.");
    }
  }

  return (
    <SuperAdminShell>
      <div className="min-h-screen bg-slate-950 px-6 py-8">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-white">Super Admins</h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage platform administrator accounts and rotate your password.
          </p>
        </div>

        {message && (
          <div className="mb-6 rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-400">
            {message}
          </div>
        )}
        {error && (
          <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleCreate}
            className="rounded-2xl border border-white/10 bg-white/[0.03] p-6"
          >
            <h2 className="mb-4 text-base font-semibold text-white">
              Add Super Admin
            </h2>
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-400">
                  Username
                </label>
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="ops@hsms.io"
                  required
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-400">
                  Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>
              <button
                type="submit"
                disabled={isCreating}
                className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
              >
                {isCreating ? "Creating..." : "Create Admin"}
              </button>
            </div>
          </form>

          <form
            onSubmit={handleChangePassword}
            className="rounded-2xl border border-white/10 bg-white/[0.03] p-6"
          >
            <h2 className="mb-4 text-base font-semibold text-white">
              Change My Password
            </h2>
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-400">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-400">
                  New Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={nextPw}
                  onChange={(e) => setNextPw(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500/50 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>
              <button
                type="submit"
                disabled={isChangingPw}
                className="rounded-xl border border-violet-500/40 bg-violet-500/15 px-4 py-2 text-sm font-semibold text-violet-300 transition hover:bg-violet-500/25 disabled:opacity-50"
              >
                {isChangingPw ? "Updating..." : "Update Password"}
              </button>
            </div>
          </form>
        </div>

        <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03]">
          <div className="border-b border-white/10 px-5 py-4">
            <h2 className="text-base font-semibold text-white">
              Active Super Admin Accounts
            </h2>
          </div>

          {isLoading ? (
            <div className="space-y-2 p-5">
              {[1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-xl bg-white/5" />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {admins.map((admin) => {
                const isSelf = admin.username === currentUsername;
                return (
                  <div
                    key={admin.id}
                    className="flex items-center justify-between px-5 py-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">
                          {admin.username}
                        </span>
                        {isSelf && (
                          <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[11px] font-medium text-violet-300">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        Created {new Date(admin.created_at).toLocaleDateString()}
                      </div>
                    </div>

                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(admin)}
                        className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/10"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </SuperAdminShell>
  );
}

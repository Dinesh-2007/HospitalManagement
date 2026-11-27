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
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Super Admins</h1>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Manage platform administrator accounts and rotate your password.
                </p>
              </div>

              {message && (
                  <div className="rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-700 dark:border-success-800/40 dark:bg-success-900/20 dark:text-success-300">
                    {message}
                  </div>
        )}
                  {error && (
                      <div className="rounded-xl border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700 dark:border-error-800/40 dark:bg-error-900/20 dark:text-error-300">
                        {error}
                      </div>
        )}

                      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                        {/* Add Super Admin Card */}
                        <form
                          onSubmit={handleCreate}
                          className="rounded-2xl border border-gray-200 bg-white p-6 shadow-theme-xs dark:border-gray-800 dark:bg-gray-800"
                        >
                            <h2 className="mb-4 text-base font-semibold text-gray-900 dark:text-white">
                              Add Super Admin
                            </h2>
                            <div className="space-y-4">
                              <div>
                                  <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                    Username
                                  </label>
                                  <input
                                    type="text"
                                    value={newUsername}
                                    onChange={(e) => setNewUsername(e.target.value)}
                                    placeholder="ops@hsms.io"
                                    required
                                    className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                                  />
                              </div>
                              <div>
                                  <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                    Password (min. 8 characters)
                                  </label>
                                  <input
                                    type="password"
                                    minLength={8}
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                    className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                                  />
                              </div>
                              <button
                                type="submit"
                                disabled={isCreating}
                                className="rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white shadow-theme-xs transition hover:bg-brand-600 disabled:opacity-50"
                              >
                                {isCreating ? "Creating..." : "Create Admin"}
                              </button>
                            </div>
                        </form>

                        {/* Change My Password Card */}
                        <form
                          onSubmit={handleChangePassword}
                          className="rounded-2xl border border-gray-200 bg-white p-6 shadow-theme-xs dark:border-gray-800 dark:bg-gray-800"
                        >
                            <h2 className="mb-4 text-base font-semibold text-gray-900 dark:text-white">
                              Change My Password
                            </h2>
                            <div className="space-y-4">
                              <div>
                                  <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                    Current Password
                                  </label>
                                  <input
                                    type="password"
                                    value={currentPw}
                                    onChange={(e) => setCurrentPw(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                    className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                                  />
                              </div>
                              <div>
                                  <label className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300">
                                    New Password (min. 8 characters)
                                  </label>
                                  <input
                                    type="password"
                                    minLength={8}
                                    value={nextPw}
                                    onChange={(e) => setNextPw(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                    className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                                  />
                              </div>
                              <button
                                type="submit"
                                disabled={isChangingPw}
                                className="rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 shadow-theme-xs transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 disabled:opacity-50"
                              >
                                {isChangingPw ? "Updating..." : "Update Password"}
                              </button>
                            </div>
                        </form>
                      </div>

                            {/* Active Super Admin Accounts List */}
                            <div className="rounded-2xl border border-gray-200 bg-white shadow-theme-xs dark:border-gray-800 dark:bg-gray-800 overflow-hidden">
                              <div className="border-b border-gray-100 dark:border-gray-700/60 px-5 py-4">
                                <h2 className="text-base font-semibold text-gray-900 dark:text-white">
                                  Active Super Admin Accounts
                                </h2>
                              </div>

                              {isLoading ? (
                                <div className="space-y-2 p-5">
                                  {[1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-700" />
                                  ))}
                                </div>
                              ) : (
                                  <div className="divide-y divide-gray-100 dark:divide-gray-700/60">
                                    {admins.map((admin) => {
                                      const isSelf = admin.username === currentUsername;
                                      return (
                                        <div
                                          key={admin.id}
                                          className="flex items-center justify-between px-5 py-4"
                                        >
                                          <div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-medium text-gray-900 dark:text-white">
                                                  {admin.username}
                                                </span>
                                                {isSelf && (
                          <span className="rounded-full bg-brand-50 border border-brand-200 px-2 py-0.5 text-[11px] font-medium text-brand-600 dark:bg-brand-500/15 dark:border-brand-500/20 dark:text-brand-400">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        Created {new Date(admin.created_at).toLocaleDateString()}
                      </div>
                    </div>

                    {!isSelf && (
                                                  <button
                                                    type="button"
                                                    onClick={() => void handleDelete(admin)}
                                                    className="rounded-lg border border-error-200 px-3 py-1.5 text-xs font-medium text-error-600 transition hover:bg-error-50 dark:border-error-800/40 dark:text-error-400 dark:hover:bg-error-900/20"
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

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchSuperAdminAuthStatusApi, superAdminLoginApi } from "@/lib/api";

export default function SuperAdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isFirstTime, setIsFirstTime] = useState(false);

  useEffect(() => {
    let active = true;
    fetchSuperAdminAuthStatusApi()
      .then((status) => {
        if (!active) return;
        if (status.authenticated) {
          router.replace("/SuperAdmin/tenants");
          return;
        }
        setIsFirstTime(status.firstTime);
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      await superAdminLoginApi(username, password);
      router.push("/SuperAdmin/tenants");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setIsLoading(false);
    }
  }

  return (
        <div className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-gray-900 px-4 py-12">
          <div className="w-full max-w-md">
            <div className="mb-8 flex flex-col items-center gap-3">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500 shadow-theme-sm text-white font-bold text-xl">
                  SA
                </div>
                <div className="text-center">
                  <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Super Admin</h1>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Hospital Management Control Panel</p>
                </div>
              </div>

                <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-theme-sm dark:border-gray-800 dark:bg-gray-800">
                  <form onSubmit={handleLogin} className="space-y-5">
                    <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Username
                        </label>
                        <input
                          type="text"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="admin@hsms.io"
                          required
                          autoComplete="username"
                          className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                        />
                    </div>

                    <div>
                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                          Password
                        </label>
                        <input
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          required
                          autoComplete="current-password"
                          className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                        />
                    </div>

                    {error && (
                        <div className="flex items-center gap-2 rounded-xl border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700 dark:border-error-800/40 dark:bg-error-900/20 dark:text-error-300">
                          <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                          </svg>
                          {error}
                        </div>
            )}

                        <button
                          type="submit"
                          disabled={isLoading}
                          className="w-full rounded-xl bg-brand-500 py-3 text-sm font-semibold text-white shadow-theme-xs transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/20 disabled:opacity-50"
                        >
                          {isLoading ? "Signing in..." : "Sign In"}
                        </button>
                      </form>

          {isFirstTime && (
                        <p className="mt-5 text-center text-xs text-gray-500 dark:text-gray-400">
                          First login? Enter your desired username &amp; password (min. 8 characters) to create the initial Super Admin account.
                        </p>
          )}
                      </div>
      </div>
              </div>
              );
}

"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { useRBAC } from "@/components/context/RBACContext";
import { PAGE_REGISTRY } from "@/lib/page-registry";

function FeatureUnavailableContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const hname = params?.Hname ? decodeURIComponent(params.Hname as string) : "";
  const deniedPath = searchParams?.get("path") ?? "";
  const { isAdmin, isLoading, canAccess } = useRBAC();

  const dashboardHref = useMemo(() => {
    if (!hname) return "/";
    const prefix = `/${encodeURIComponent(hname)}`;
    if (isLoading) return `${prefix}/masters`;
    if (canAccess("/masters")) return `${prefix}/masters`;
    for (const page of PAGE_REGISTRY) {
      if (page.isAdminOnly) continue;
      if (canAccess(page.key)) return `${prefix}${page.key}`;
    }
    if (isAdmin) return `${prefix}/settings`;
    return prefix;
  }, [hname, isLoading, isAdmin, canAccess]);

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950/30">
        <svg
          className="h-12 w-12 text-amber-500"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"
          />
        </svg>
      </div>

      <h1 className="mb-3 text-3xl font-bold text-gray-900 dark:text-white">
        Feature Not Available
      </h1>

      <p className="mb-2 text-base text-gray-500 dark:text-gray-400">
        This feature hasn&apos;t been enabled for your account.
      </p>

      {deniedPath ? (
        <p className="mb-8 rounded-lg bg-gray-100 px-4 py-2 font-mono text-sm text-gray-600 dark:bg-gray-800 dark:text-gray-400">
          {deniedPath}
        </p>
      ) : (
        <div className="mb-8" />
      )}

      <p className="mb-8 max-w-sm text-sm text-gray-400 dark:text-gray-500">
        Please contact your system administrator to request access to this module.
      </p>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link
          href={dashboardHref}
          className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-600"
        >
          Go to Dashboard
        </Link>

        <button
          type="button"
          onClick={() => window.history.back()}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          Go Back
        </button>
      </div>
    </div>
  );
}

export default function FeatureUnavailablePage() {
  return (
    <Suspense fallback={<div className="flex min-h-[70vh] items-center justify-center" />}>
      <FeatureUnavailableContent />
    </Suspense>
  );
}

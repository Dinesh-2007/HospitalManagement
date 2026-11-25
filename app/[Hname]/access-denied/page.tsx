"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { useRBAC } from "@/components/context/RBACContext";
import { PAGE_REGISTRY } from "@/lib/page-registry";

function AccessDeniedContent() {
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
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-red-50 dark:bg-red-950/30">
        <svg
          className="h-12 w-12 text-red-500"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
          />
        </svg>
      </div>

      <h1 className="mb-3 text-3xl font-bold text-gray-900 dark:text-white">
        Access Denied
      </h1>

      <p className="mb-2 text-base text-gray-500 dark:text-gray-400">
        You do not have permission to view this page.
      </p>

      {deniedPath ? (
        <p className="mb-8 rounded-lg bg-gray-100 px-4 py-2 font-mono text-sm text-gray-600 dark:bg-gray-800 dark:text-gray-400">
          {deniedPath}
        </p>
      ) : (
        <div className="mb-8" />
      )}

      <p className="mb-8 max-w-sm text-sm text-gray-400 dark:text-gray-500">
        Please contact your hospital administrator if you believe you should have access to this module.
      </p>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link
          href={dashboardHref}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-600"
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

export default function AccessDeniedPage() {
  return (
    <Suspense fallback={<div className="flex min-h-[70vh] items-center justify-center" />}>
      <AccessDeniedContent />
    </Suspense>
  );
}

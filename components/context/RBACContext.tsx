"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { fetchMyPermissions } from "@/lib/api";

type RBACContextValue = {
  isAdmin: boolean;
  allowedPages: Set<string>;
  /** Tenant-level feature gates from Super Admin. Empty means full access. */
  tenantFeatureGates: Set<string>;
  isLoading: boolean;
  canAccess: (pageKey: string) => boolean;
  reload: () => Promise<void>;
};

const RBACContext = createContext<RBACContextValue>({
  isAdmin: false,
  allowedPages: new Set(),
  tenantFeatureGates: new Set(),
  isLoading: true,
  canAccess: () => false,
  reload: async () => {},
});

export function useRBAC() {
  return useContext(RBACContext);
}

function matchesPath(pageKey: string, allowedSet: Set<string>): boolean {
  if (allowedSet.has(pageKey)) return true;
  for (const allowed of allowedSet) {
    if (pageKey.startsWith(`${allowed}/`)) return true;
    if (allowed.startsWith(`${pageKey}/`)) return true;
  }
  return false;
}

export function RBACProvider({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const hname = params?.Hname ? decodeURIComponent(params.Hname as string) : null;

  const [isAdmin, setIsAdmin] = useState(false);
  const [allowedPages, setAllowedPages] = useState<Set<string>>(new Set());
  const [tenantFeatureGates, setTenantFeatureGates] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);

  const fetchPermissions = useCallback(async () => {
    if (!hname) {
      setIsAdmin(false);
      setAllowedPages(new Set());
      setTenantFeatureGates(new Set());
      setIsLoading(false);
      return;
    }

    try {
      const data = await fetchMyPermissions(hname);
      if (data.isAdmin) {
        setIsAdmin(true);
        setAllowedPages(new Set(["*"]));
      } else {
        setIsAdmin(false);
        setAllowedPages(new Set(data.allowedPages ?? []));
      }
      setTenantFeatureGates(new Set(data.tenantFeatureGates ?? []));
    } catch {
      setIsAdmin(false);
      setAllowedPages(new Set());
      setTenantFeatureGates(new Set());
    } finally {
      setIsLoading(false);
    }
  }, [hname]);

  useEffect(() => {
    let active = true;
    if (!hname) return;
    fetchMyPermissions(hname)
      .then((data) => {
        if (!active) return;
        if (data.isAdmin) {
          setIsAdmin(true);
          setAllowedPages(new Set(["*"]));
        } else {
          setIsAdmin(false);
          setAllowedPages(new Set(data.allowedPages ?? []));
        }
        setTenantFeatureGates(new Set(data.tenantFeatureGates ?? []));
      })
      .catch(() => {
        if (!active) return;
        setIsAdmin(false);
        setAllowedPages(new Set());
        setTenantFeatureGates(new Set());
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [hname]);

  const canAccess = useCallback(
    (pageKey: string): boolean => {
      if (!hname) return true;
      if (isLoading) return true;

      const isCoreAdminPage =
        pageKey === "/manage-users" ||
        pageKey === "/settings" ||
        pageKey.startsWith("/manage-users/") ||
        pageKey.startsWith("/settings/");

      if (isCoreAdminPage) {
        return isAdmin;
      }

      if (tenantFeatureGates.size > 0 && !matchesPath(pageKey, tenantFeatureGates)) {
        return false;
      }

      if (isAdmin || allowedPages.has("*")) return true;
      if (allowedPages.has(pageKey)) return true;

      return matchesPath(pageKey, allowedPages);
    },
    [hname, isAdmin, allowedPages, tenantFeatureGates, isLoading],
  );

  return (
    <RBACContext.Provider
      value={{
        isAdmin,
        allowedPages,
        tenantFeatureGates,
        isLoading,
        canAccess,
        reload: fetchPermissions,
      }}
    >
      {children}
    </RBACContext.Provider>
  );
}

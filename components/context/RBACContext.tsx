"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useParams, useRouter } from "next/navigation";
import { ApiClientError, fetchMyPermissions } from "@/lib/api";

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

type PermState = {
  hname: string | null;
  isAdmin: boolean;
  allowedPages: Set<string>;
  tenantFeatureGates: Set<string>;
};

const EMPTY_SET = new Set<string>();

export function RBACProvider({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const router = useRouter();
  const hname = params?.Hname ? decodeURIComponent(params.Hname as string) : null;

  const [permState, setPermState] = useState<PermState>({
    hname: null,
    isAdmin: false,
    allowedPages: EMPTY_SET,
    tenantFeatureGates: EMPTY_SET,
  });
  const [reloadNonce, setReloadNonce] = useState(0);

  const fetchPermissions = useCallback(async () => {
    if (!hname) return;
    try {
      const data = await fetchMyPermissions(hname);
      setPermState({
        hname,
        isAdmin: Boolean(data.isAdmin),
        allowedPages: data.isAdmin
          ? new Set(["*"])
          : new Set(data.allowedPages ?? []),
        tenantFeatureGates: new Set(data.tenantFeatureGates ?? []),
      });
    } catch (error) {
      setPermState({
        hname,
        isAdmin: false,
        allowedPages: EMPTY_SET,
        tenantFeatureGates: EMPTY_SET,
      });
      if (error instanceof ApiClientError && error.status === 403) {
        router.replace(`/${encodeURIComponent(hname)}?reason=suspended`);
      }
    }
  }, [hname, router]);

  useEffect(() => {
    if (!hname) return;
    let active = true;
    fetchMyPermissions(hname)
      .then((data) => {
        if (!active) return;
        setPermState({
          hname,
          isAdmin: Boolean(data.isAdmin),
          allowedPages: data.isAdmin
            ? new Set(["*"])
            : new Set(data.allowedPages ?? []),
          tenantFeatureGates: new Set(data.tenantFeatureGates ?? []),
        });
      })
      .catch((error) => {
        if (!active) return;
        setPermState({
          hname,
          isAdmin: false,
          allowedPages: EMPTY_SET,
          tenantFeatureGates: EMPTY_SET,
        });
        if (error instanceof ApiClientError && error.status === 403) {
          router.replace(`/${encodeURIComponent(hname)}?reason=suspended`);
        }
      });
    return () => {
      active = false;
    };
  }, [hname, reloadNonce, router]);

  const isLoading = hname !== null && permState.hname !== hname;
  const isAdmin = !isLoading && permState.hname === hname ? permState.isAdmin : false;
  const allowedPages =
    !isLoading && permState.hname === hname ? permState.allowedPages : EMPTY_SET;
  const tenantFeatureGates =
    !isLoading && permState.hname === hname
      ? permState.tenantFeatureGates
      : EMPTY_SET;

  const reload = useCallback(async () => {
    setReloadNonce((n) => n + 1);
    await fetchPermissions();
  }, [fetchPermissions]);

  const canAccess = useCallback(
    (pageKey: string): boolean => {
      if (!hname) return true;
      if (isLoading) return false;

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

  const contextValue = useMemo<RBACContextValue>(
    () => ({
      isAdmin,
      allowedPages,
      tenantFeatureGates,
      isLoading,
      canAccess,
      reload,
    }),
    [isAdmin, allowedPages, tenantFeatureGates, isLoading, canAccess, reload],
  );

  return (
    <RBACContext.Provider value={contextValue}>
      {children}
    </RBACContext.Provider>
  );
}

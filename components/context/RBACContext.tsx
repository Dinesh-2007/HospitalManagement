"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { ApiClientError, fetchMyPermissions } from "@/lib/api";
import type { RBACSnapshot } from "@/lib/auth/rbac-snapshot";

type RBACContextValue = {
  username: string | null;
  role: string | null;
  isAdmin: boolean;
  allowedPages: Set<string>;
  /** Tenant-level feature gates from Super Admin. Empty means full access. */
  tenantFeatureGates: Set<string>;
  isLoading: boolean;
  canAccess: (pageKey: string) => boolean;
  reload: () => Promise<void>;
  applySnapshot: (snapshot: RBACSnapshot | null) => void;
  clearPermissions: () => void;
};

const RBACContext = createContext<RBACContextValue>({
  username: null,
  role: null,
  isAdmin: false,
  allowedPages: new Set(),
  tenantFeatureGates: new Set(),
  isLoading: true,
  canAccess: () => false,
  reload: async () => {},
  applySnapshot: () => {},
  clearPermissions: () => {},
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
  username: string | null;
  role: string | null;
  isAdmin: boolean;
  allowedPages: Set<string>;
  tenantFeatureGates: Set<string>;
};

const EMPTY_SET = new Set<string>();

const PUBLIC_OR_PORTAL_SUBROUTES = new Set([
  "book-appointment",
  "patient-login",
  "patient-dashboard",
  "patient-book-appointment",
  "patient-appointments",
  "patient-profile",
  "manage-family",
  "access-denied",
  "feature-unavailable",
]);

export function RBACProvider({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const pathname = usePathname();
  const router = useRouter();
  const hname = params?.Hname ? decodeURIComponent(params.Hname as string) : null;

  const pathParts = pathname.split("/").filter(Boolean);
  const isStaffShellRoute =
    hname !== null &&
    pathParts.length > 1 &&
    !PUBLIC_OR_PORTAL_SUBROUTES.has(pathParts[1]);

  const [permState, setPermState] = useState<PermState>({
    hname: null,
    username: null,
    role: null,
    isAdmin: false,
    allowedPages: EMPTY_SET,
    tenantFeatureGates: EMPTY_SET,
  });
  const hydratedHnameRef = useRef<string | null>(null);

  const applySnapshot = useCallback((snapshot: RBACSnapshot | null) => {
    if (!snapshot) {
      hydratedHnameRef.current = null;
      setPermState((prev) => {
        if (prev.hname === null && prev.username === null) return prev;
        return {
          hname: null,
          username: null,
          role: null,
          isAdmin: false,
          allowedPages: EMPTY_SET,
          tenantFeatureGates: EMPTY_SET,
        };
      });
      return;
    }

    hydratedHnameRef.current = snapshot.hname;
    setPermState({
      hname: snapshot.hname,
      username: snapshot.username,
      role: snapshot.role,
      isAdmin: snapshot.isAdmin,
      allowedPages: snapshot.isAdmin
        ? new Set(["*"])
        : new Set(snapshot.allowedPages),
      tenantFeatureGates: new Set(snapshot.tenantFeatureGates),
    });
  }, []);

  const clearPermissions = useCallback(() => {
    hydratedHnameRef.current = null;
    setPermState({
      hname: null,
      username: null,
      role: null,
      isAdmin: false,
      allowedPages: EMPTY_SET,
      tenantFeatureGates: EMPTY_SET,
    });
  }, []);

  const fetchPermissions = useCallback(async () => {
    if (!hname) return;
    try {
      const data = await fetchMyPermissions(hname);
      hydratedHnameRef.current = hname;
      setPermState({
        hname,
        username: data.username ?? null,
        role: data.role ?? null,
        isAdmin: Boolean(data.isAdmin),
        allowedPages: data.isAdmin
          ? new Set(["*"])
          : new Set(data.allowedPages ?? []),
        tenantFeatureGates: new Set(data.tenantFeatureGates ?? []),
      });
    } catch (error) {
      hydratedHnameRef.current = null;
      setPermState({
        hname,
        username: null,
        role: null,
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
    if (!hname || !isStaffShellRoute) return;
    if (permState.hname === hname || hydratedHnameRef.current === hname) return;

    let active = true;
    fetchMyPermissions(hname)
      .then((data) => {
        if (!active) return;
        hydratedHnameRef.current = hname;
        setPermState({
          hname,
          username: data.username ?? null,
          role: data.role ?? null,
          isAdmin: Boolean(data.isAdmin),
          allowedPages: data.isAdmin
            ? new Set(["*"])
            : new Set(data.allowedPages ?? []),
          tenantFeatureGates: new Set(data.tenantFeatureGates ?? []),
        });
      })
      .catch((error) => {
        if (!active) return;
        hydratedHnameRef.current = null;
        setPermState({
          hname,
          username: null,
          role: null,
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
  }, [hname, isStaffShellRoute, permState.hname, router]);

  const isLoading = hname !== null && isStaffShellRoute && permState.hname !== hname;
  const username = !isLoading && permState.hname === hname ? permState.username : null;
  const role = !isLoading && permState.hname === hname ? permState.role : null;
  const isAdmin = !isLoading && permState.hname === hname ? permState.isAdmin : false;
  const allowedPages =
    !isLoading && permState.hname === hname ? permState.allowedPages : EMPTY_SET;
  const tenantFeatureGates =
    !isLoading && permState.hname === hname
      ? permState.tenantFeatureGates
      : EMPTY_SET;

  const reload = useCallback(async () => {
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
      username,
      role,
      isAdmin,
      allowedPages,
      tenantFeatureGates,
      isLoading,
      canAccess,
      reload,
      applySnapshot,
      clearPermissions,
    }),
    [
      username,
      role,
      isAdmin,
      allowedPages,
      tenantFeatureGates,
      isLoading,
      canAccess,
      reload,
      applySnapshot,
      clearPermissions,
    ],
  );

  return (
    <RBACContext.Provider value={contextValue}>
      {children}
    </RBACContext.Provider>
  );
}

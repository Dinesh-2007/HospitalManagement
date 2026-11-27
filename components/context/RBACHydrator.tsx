"use client";

import { useEffect } from "react";
import type { RBACSnapshot } from "@/lib/auth/rbac-snapshot";
import { useRBAC } from "@/components/context/RBACContext";

export function RBACHydrator({ snapshot }: { snapshot: RBACSnapshot | null }) {
  const { applySnapshot } = useRBAC();

  useEffect(() => {
    applySnapshot(snapshot);
  }, [snapshot, applySnapshot]);

  return null;
}

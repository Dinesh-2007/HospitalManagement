import type React from "react";
import { getServerRBACSnapshot } from "@/lib/auth/rbac-snapshot";
import { RBACHydrator } from "@/components/context/RBACHydrator";

export default async function TenantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ Hname: string }>;
}) {
  const { Hname } = await params;
  const hname = decodeURIComponent(Hname);
  const snapshot = await getServerRBACSnapshot(hname);

  return (
    <>
      <RBACHydrator snapshot={snapshot} />
      {children}
    </>
  );
}

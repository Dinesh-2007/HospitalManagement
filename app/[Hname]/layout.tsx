import type React from "react";
import { getServerRBACSnapshot } from "@/lib/auth/rbac-snapshot";
import { warmTenantPool } from "@/lib/db";
import { getHospitalConfig } from "@/lib/hospital-config";
import { RBACHydrator } from "@/components/context/RBACHydrator";
import { HospitalTimezoneProvider } from "@/components/context/HospitalTimezoneContext";
import { HospitalCurrencyProvider } from "@/components/context/HospitalCurrencyContext";

export default async function TenantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ Hname: string }>;
}) {
  const { Hname } = await params;
  const hname = decodeURIComponent(Hname);
  const [snapshot, config] = await Promise.all([
    getServerRBACSnapshot(hname),
    getHospitalConfig(hname),
  ]);

  if (config.exists) {
    warmTenantPool(hname);
  }

  return (
    <HospitalTimezoneProvider
      key={`tz-${hname}`}
      hname={hname}
      initialData={{ timezone: config.timezone, country: config.country }}
    >
      <HospitalCurrencyProvider
        key={`cur-${hname}`}
        hname={hname}
        initialData={config.currency}
      >
        <RBACHydrator snapshot={snapshot} />
        {children}
      </HospitalCurrencyProvider>
    </HospitalTimezoneProvider>
  );
}

import type { Metadata } from "next";
import { AdminDashboardPage } from "../../../components/admin-dashboard-page";

export const metadata: Metadata = {
  title: "Admin Dashboard",
  description:
    "Live daily hospital operations overview with interactive drill-down tables.",
};

export default async function TenantAdminDashboardPage({
  params,
}: {
  params: Promise<{ Hname: string }>;
}) {
  const { Hname } = await params;

  return <AdminDashboardPage initialHname={decodeURIComponent(Hname)} />;
}

import type { Metadata } from "next";
import { PharmacyInventoryPage } from "../../../components/pharmacy-inventory-page";

export const metadata: Metadata = {
  title: "Pharmacy Inventory & Stock",
  description:
    "Receive stock batches (GRN), monitor expiry & reorder levels, adjust stock, and inspect movement ledger.",
};

export default async function TenantPharmacyInventoryPage({
  params,
}: {
  params: Promise<{ Hname: string }>;
}) {
  const { Hname } = await params;

  return <PharmacyInventoryPage initialHname={decodeURIComponent(Hname)} />;
}

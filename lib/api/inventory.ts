import { apiRequest, tenantApiUrl } from "@/lib/api/client";
import type {
  InventorySkuSummary,
  ReceiveGrnInput,
  StockBatchRow,
  StockLedgerRow,
} from "@/lib/services/inventory.service";

export type InventoryOverviewResponse = {
  today: string;
  warehouses: string[];
  summary: {
    totalSkus: number;
    totalUnits: number;
    lowStockCount: number;
    outOfStockCount: number;
    expiringSoonCount: number;
    expiredCount: number;
    totalInventoryValue: number;
  };
  skus: InventorySkuSummary[];
  batches: StockBatchRow[];
};

export type FefoSnapshotResponse = {
  today: string;
  stockByCode: Record<string, number>;
  batchesByCode: Record<string, StockBatchRow[]>;
  latestCostByCode: Record<
    string,
    {
      purchaseCost: number;
      mrp: number;
      vendorName: string;
      taxPercent: number;
      receivedAt: string;
    }
  >;
  codesWithBatches: string[];
};

export async function fetchInventoryOverview(
  hname: string,
  warehouseName?: string,
) {
  const params = new URLSearchParams({ view: "overview" });
  if (warehouseName) params.set("warehouse", warehouseName);
  return apiRequest<InventoryOverviewResponse>(
    tenantApiUrl(hname, `/inventory?${params.toString()}`),
    { cache: "no-store" },
  );
}

export async function fetchInventoryFefo(hname: string) {
  return apiRequest<FefoSnapshotResponse>(
    tenantApiUrl(hname, "/inventory?view=fefo"),
    { cache: "no-store" },
  );
}

export async function fetchStockLedger(
  hname: string,
  filters?: { itemCode?: string; movementType?: string; limit?: number },
) {
  const params = new URLSearchParams({ view: "ledger" });
  if (filters?.itemCode) params.set("itemCode", filters.itemCode);
  if (filters?.movementType) params.set("movementType", filters.movementType);
  if (filters?.limit) params.set("limit", String(filters.limit));
  return apiRequest<{ ledger: StockLedgerRow[] }>(
    tenantApiUrl(hname, `/inventory?${params.toString()}`),
    { cache: "no-store" },
  );
}

export async function submitStockGRN(hname: string, input: ReceiveGrnInput) {
  return apiRequest<{ batches: StockBatchRow[] }>(
    tenantApiUrl(hname, "/inventory"),
    {
      method: "POST",
      body: JSON.stringify({ action: "grn", ...input }),
    },
  );
}

export async function submitStockAdjustment(
  hname: string,
  input: { batchId: number; qtyChange: number; reason: string },
) {
  return apiRequest<{ batch: StockBatchRow }>(
    tenantApiUrl(hname, "/inventory"),
    {
      method: "POST",
      body: JSON.stringify({ action: "adjust", ...input }),
    },
  );
}

"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { PageLayout } from "./page-layout";
import { useHospitalCurrency } from "./context/HospitalCurrencyContext";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { formatDateOnly, formatDateTime } from "@/lib/date-format";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import {
  fetchFormRowsBatch,
  fetchInventoryOverview,
  fetchStockLedger,
  submitStockAdjustment,
  submitStockGRN,
  type InventoryOverviewResponse,
} from "@/lib/api";
import type {
  InventorySkuSummary,
  StockBatchRow,
  StockLedgerRow,
} from "@/lib/services/inventory.service";

const INVENTORY_TOPICS = ["pharmacy"] as const;

type GrnDraftLine = {
  key: number;
  itemCode: string;
  itemName: string;
  genericName: string;
  manufacturer: string;
  purchaseUom: string;
  saleUom: string;
  conversionFactor: string;
  batchNo: string;
  expiryDate: string;
  purchaseQty: string;
  costBasis: "sale" | "purchase";
  enteredCost: string;
  mrp: string;
  taxPercent: string;
};

type ItemMasterLookup = {
  itemCode: string;
  itemName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  manufacturer: string;
  purchaseUom: string;
  saleUom: string;
  conversionFactor: number;
  taxPercent: number;
};

function str(v: unknown): string {
  return String(v ?? "").trim();
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function PharmacyInventoryPage({
  initialHname,
}: {
  initialHname?: string | null;
}) {
  const params = useParams();
  const hname = decodeURIComponent(
    String(params?.Hname ?? initialHname ?? "").trim(),
  );

  const { formatCurrency } = useHospitalCurrency();
  const { todayDate, timezone } = useHospitalTimezone();

  const [activeTab, setActiveTab] = useState<
    "overview" | "grn" | "batches" | "ledger"
  >("overview");

  const [overview, setOverview] = useState<InventoryOverviewResponse | null>(
    null,
  );
  const [ledgerRows, setLedgerRows] = useState<StockLedgerRow[]>([]);
  const [masterItems, setMasterItems] = useState<ItemMasterLookup[]>([]);
  const [vendorOptions, setVendorOptions] = useState<string[]>([]);
  const [warehouseOptions, setWarehouseOptions] = useState<string[]>([
    "Main Pharmacy",
  ]);

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingLedger, setIsLoadingLedger] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Overview filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "LOW_OUT" | "EXPIRING" | "EXPIRED"
  >("ALL");
  const [warehouseFilter, setWarehouseFilter] = useState("ALL");
  const [expandedCode, setExpandedCode] = useState<string | null>(null);

  // Batch filters & adjustment modal
  const [batchFilter, setBatchFilter] = useState<
    "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "ALL"
  >("ACTIVE");
  const [adjustTarget, setAdjustTarget] = useState<StockBatchRow | null>(null);
  const [adjustQty, setAdjustQty] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [isAdjusting, setIsAdjusting] = useState(false);

  // Ledger filters
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerType, setLedgerType] = useState("ALL");

  // GRN form state
  const nextLineKey = useRef(2);
  const createEmptyGrnLine = (key: number): GrnDraftLine => ({
    key,
    itemCode: "",
    itemName: "",
    genericName: "",
    manufacturer: "",
    purchaseUom: "",
    saleUom: "",
    conversionFactor: "1",
    batchNo: "",
    expiryDate: "",
    purchaseQty: "1",
    costBasis: "sale",
    enteredCost: "0",
    mrp: "0",
    taxPercent: "0",
  });

  const [grnWarehouse, setGrnWarehouse] = useState("Main Pharmacy");
  const [grnVendor, setGrnVendor] = useState("");
  const [grnInvoiceNo, setGrnInvoiceNo] = useState("");
  const [grnDate, setGrnDate] = useState(() => todayDate);
  const [grnNotes, setGrnNotes] = useState("");
  const [grnLines, setGrnLines] = useState<GrnDraftLine[]>(() => [
    createEmptyGrnLine(1),
  ]);
  const [isSavingGrn, setIsSavingGrn] = useState(false);

  const loadOverviewAndLookups = useCallback(
    async (silent = false) => {
      if (!hname) return;
      if (!silent) {
        setIsLoading(true);
        setErrorMsg("");
      }

      try {
        const [invData, lookupTables] = await Promise.all([
          fetchInventoryOverview(
            hname,
            warehouseFilter !== "ALL" ? warehouseFilter : undefined,
          ),
          fetchFormRowsBatch<Record<string, unknown>>(hname, [
            "item_master_medicine",
            "vendor_master",
            "warehouse",
          ]).catch(
            () =>
              ({
                item_master_medicine: [],
                vendor_master: [],
                warehouse: [],
              }) as Record<string, Record<string, unknown>[]>,
          ),
        ]);

        setOverview(invData);

        const itemsList: ItemMasterLookup[] = (
          lookupTables.item_master_medicine ?? []
        )
          .filter((r) => str(r.status || "Active").toLowerCase() !== "inactive")
          .map((row) => ({
            itemCode: str(row.item_code ?? row.itemCode),
            itemName: str(row.item_name ?? row.itemName),
            genericName: str(
              row.generic_name ??
                row.genericName ??
                row.medicine_combination ??
                row.medicineCombination,
            ),
            strength: str(row.strength ?? row.item_strength),
            dosageForm: str(row.dosage_form ?? row.dosageForm),
            manufacturer: str(row.manufacturer),
            purchaseUom: str(row.purchase_uom ?? row.purchaseUom),
            saleUom: str(row.sale_uom ?? row.saleUom),
            conversionFactor:
              num(row.conversion_factor ?? row.conversionFactor, 1) || 1,
            taxPercent: num(row.tax_percent ?? row.taxPercent, 0),
          }))
          .filter((m) => m.itemCode && m.itemName);

        setMasterItems(itemsList);

        const vendors = (lookupTables.vendor_master ?? [])
          .filter((v) => str(v.status || "Active").toLowerCase() !== "inactive")
          .map((v) => str(v.vendor_name ?? v.vendorName))
          .filter(Boolean);
        setVendorOptions(Array.from(new Set(vendors)));

        const whNames = [
          "Main Pharmacy",
          ...(lookupTables.warehouse ?? [])
            .map((w) => str(w.warehouse_name ?? w.warehouseName))
            .filter(Boolean),
          ...(invData.warehouses ?? []),
        ];
        setWarehouseOptions(Array.from(new Set(whNames)));
      } catch (err) {
        if (!silent) {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to load inventory.",
          );
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [hname, warehouseFilter],
  );

  const loadLedger = useCallback(async () => {
    if (!hname) return;
    setIsLoadingLedger(true);
    try {
      const res = await fetchStockLedger(hname, {
        itemCode: ledgerSearch || undefined,
        movementType: ledgerType !== "ALL" ? ledgerType : undefined,
        limit: 200,
      });
      setLedgerRows(res.ledger ?? []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load stock ledger.",
      );
    } finally {
      setIsLoadingLedger(false);
    }
  }, [hname, ledgerSearch, ledgerType]);

  useEffect(() => {
    if (!hname) return;
    const t = window.setTimeout(() => {
      void loadOverviewAndLookups();
    }, 0);
    return () => window.clearTimeout(t);
  }, [hname, loadOverviewAndLookups]);

  useEffect(() => {
    if (!hname || activeTab !== "ledger") return;
    const t = window.setTimeout(() => {
      void loadLedger();
    }, 0);
    return () => window.clearTimeout(t);
  }, [hname, activeTab, loadLedger]);

  useLiveRefresh(
    hname,
    INVENTORY_TOPICS,
    () => {
      void loadOverviewAndLookups(true);
      if (activeTab === "ledger") {
        void loadLedger();
      }
    },
    { paused: Boolean(adjustTarget) || activeTab === "grn" },
  );

  const filteredSkus = useMemo(() => {
    const skus = overview?.skus ?? [];
    const q = searchQuery.trim().toLowerCase();
    return skus.filter((s) => {
      if (statusFilter === "LOW_OUT") {
        if (s.stockStatus !== "LOW" && s.stockStatus !== "OUT") return false;
      } else if (statusFilter === "EXPIRING") {
        if (s.expiryAlert !== "EXPIRING_SOON") return false;
      } else if (statusFilter === "EXPIRED") {
        if (s.expiredStock <= 0) return false;
      }

      if (!q) return true;
      return (
        s.itemCode.toLowerCase().includes(q) ||
        s.itemName.toLowerCase().includes(q) ||
        s.genericName.toLowerCase().includes(q) ||
        s.manufacturer.toLowerCase().includes(q) ||
        s.strength.toLowerCase().includes(q)
      );
    });
  }, [overview?.skus, searchQuery, statusFilter]);

  const filteredBatches = useMemo(() => {
    const batches = overview?.batches ?? [];
    const today = overview?.today ?? todayDate;
    const soonDate = (() => {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 60);
      return d.toISOString().slice(0, 10);
    })();
    const q = searchQuery.trim().toLowerCase();

    return batches.filter((b) => {
      const isExpired = Boolean(b.expiry_date && b.expiry_date < today);
      const isExpiring = Boolean(
        b.expiry_date && b.expiry_date >= today && b.expiry_date <= soonDate,
      );

      if (batchFilter === "ACTIVE") {
        if (b.qty_available <= 0 || isExpired) return false;
      } else if (batchFilter === "EXPIRING_SOON") {
        if (b.qty_available <= 0 || !isExpiring) return false;
      } else if (batchFilter === "EXPIRED") {
        if (b.qty_available <= 0 || !isExpired) return false;
      }

      if (!q) return true;
      return (
        b.item_code.toLowerCase().includes(q) ||
        b.item_name.toLowerCase().includes(q) ||
        (b.generic_name ?? "").toLowerCase().includes(q) ||
        b.batch_no.toLowerCase().includes(q) ||
        (b.manufacturer ?? "").toLowerCase().includes(q)
      );
    });
  }, [overview?.batches, overview?.today, todayDate, batchFilter, searchQuery]);

  const handleSelectItemForGrn = (lineKey: number, selectedCode: string) => {
    const item = masterItems.find((m) => m.itemCode === selectedCode);
    setGrnLines((prev) =>
      prev.map((line) => {
        if (line.key !== lineKey) return line;
        if (!item) return { ...line, itemCode: selectedCode };
        return {
          ...line,
          itemCode: item.itemCode,
          itemName: item.itemName,
          genericName: item.genericName,
          manufacturer: item.manufacturer,
          purchaseUom: item.purchaseUom,
          saleUom: item.saleUom,
          conversionFactor: String(item.conversionFactor || 1),
          taxPercent: String(item.taxPercent || 0),
        };
      }),
    );
  };

  const updateGrnLine = (
    lineKey: number,
    patch: Partial<GrnDraftLine>,
  ) => {
    setGrnLines((prev) =>
      prev.map((l) => (l.key === lineKey ? { ...l, ...patch } : l)),
    );
  };

  const handleSaveGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hname || isSavingGrn) return;
    setErrorMsg("");
    setSuccessMsg("");

    if (!grnVendor.trim()) {
      setErrorMsg("Please select or enter a vendor name.");
      return;
    }

    const validLines = grnLines.filter((l) => l.itemCode.trim());
    if (validLines.length === 0) {
      setErrorMsg("Select at least one medicine line.");
      return;
    }

    for (const line of validLines) {
      if (!line.batchNo.trim()) {
        setErrorMsg(`Batch number is required for ${line.itemName || line.itemCode}.`);
        return;
      }
      if (num(line.purchaseQty, 0) <= 0) {
        setErrorMsg(`Quantity must be greater than 0 for ${line.itemName}.`);
        return;
      }
    }

    setIsSavingGrn(true);
    try {
      const payloadLines = validLines.map((l) => {
        const cf = Math.max(num(l.conversionFactor, 1), 1);
        const rawCost = num(l.enteredCost, 0);
        const perSaleUnitCost =
          l.costBasis === "purchase" && cf > 0
            ? Math.round(((rawCost / cf) + Number.EPSILON) * 100) / 100
            : rawCost;

        return {
          itemCode: l.itemCode,
          itemName: l.itemName,
          genericName: l.genericName || undefined,
          manufacturer: l.manufacturer || undefined,
          purchaseUom: l.purchaseUom || undefined,
          saleUom: l.saleUom || undefined,
          conversionFactor: cf,
          batchNo: l.batchNo.trim(),
          expiryDate: l.expiryDate || null,
          purchaseQty: num(l.purchaseQty, 0),
          purchaseCost: perSaleUnitCost,
          mrp: num(l.mrp, 0),
          taxPercent: num(l.taxPercent, 0),
        };
      });

      const res = await submitStockGRN(hname, {
        warehouseName: grnWarehouse.trim() || "Main Pharmacy",
        vendorName: grnVendor.trim(),
        invoiceNumber: grnInvoiceNo.trim() || undefined,
        receivedDate: grnDate || undefined,
        notes: grnNotes.trim() || undefined,
        lines: payloadLines,
      });

      setSuccessMsg(
        `Received ${res.batches.length} batch${res.batches.length === 1 ? "" : "es"} into ${grnWarehouse}.`,
      );
      nextLineKey.current = 2;
      setGrnLines([createEmptyGrnLine(1)]);
      setGrnInvoiceNo("");
      setGrnNotes("");
      await loadOverviewAndLookups(true);
      setActiveTab("overview");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to record Stock-In GRN.",
      );
    } finally {
      setIsSavingGrn(false);
    }
  };

  const handleConfirmAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget || !hname || isAdjusting) return;

    const delta = num(adjustQty, 0);
    if (delta === 0) {
      setErrorMsg("Adjustment quantity cannot be zero.");
      return;
    }
    if (!adjustReason.trim()) {
      setErrorMsg("Please enter a reason for stock adjustment.");
      return;
    }

    setIsAdjusting(true);
    setErrorMsg("");
    try {
      await submitStockAdjustment(hname, {
        batchId: adjustTarget.id,
        qtyChange: delta,
        reason: adjustReason.trim(),
      });
      setSuccessMsg(
        `Adjusted batch ${adjustTarget.batch_no} by ${delta > 0 ? `+${delta}` : delta}.`,
      );
      setAdjustTarget(null);
      setAdjustQty("");
      setAdjustReason("");
      await loadOverviewAndLookups(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to adjust stock batch.",
      );
    } finally {
      setIsAdjusting(false);
    }
  };

  const summary = overview?.summary;

  return (
    <PageLayout title="Pharmacy - Inventory & Stock">
      <div className="space-y-6">
        {successMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
            {successMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900">
            <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
              Active SKUs
            </p>
            <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">
              {summary?.totalSkus ?? 0}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              {summary?.totalUnits ?? 0} sellable units
            </p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900">
            <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
              Stock Value (Cost)
            </p>
            <p className="mt-1 text-2xl font-bold text-brand-600 dark:text-brand-400">
              {formatCurrency(summary?.totalInventoryValue ?? 0)}
            </p>
            <p className="mt-1 text-xs text-gray-500">Non-expired stock</p>
          </div>
          <div
            onClick={() => {
              setActiveTab("overview");
              setStatusFilter("LOW_OUT");
            }}
            className="cursor-pointer rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-sm transition hover:border-amber-300 dark:border-amber-800/40 dark:bg-amber-950/20"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-amber-700 dark:text-amber-300">
              Low / Out of Stock
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300">
              {(summary?.lowStockCount ?? 0) + (summary?.outOfStockCount ?? 0)}
            </p>
            <p className="mt-1 text-xs text-amber-600/80 dark:text-amber-400/80">
              {summary?.outOfStockCount ?? 0} out · {summary?.lowStockCount ?? 0} low
            </p>
          </div>
          <div
            onClick={() => {
              setActiveTab("batches");
              setBatchFilter("EXPIRING_SOON");
            }}
            className="cursor-pointer rounded-2xl border border-orange-200 bg-orange-50/50 p-4 shadow-sm transition hover:border-orange-300 dark:border-orange-800/40 dark:bg-orange-950/20"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-orange-700 dark:text-orange-300">
              Expiring ≤ 60 Days
            </p>
            <p className="mt-1 text-2xl font-bold text-orange-700 dark:text-orange-300">
              {summary?.expiringSoonCount ?? 0}
            </p>
            <p className="mt-1 text-xs text-orange-600/80 dark:text-orange-400/80">
              Batches to prioritize (FEFO)
            </p>
          </div>
          <div
            onClick={() => {
              setActiveTab("batches");
              setBatchFilter("EXPIRED");
            }}
            className="cursor-pointer rounded-2xl border border-red-200 bg-red-50/50 p-4 shadow-sm transition hover:border-red-300 dark:border-red-800/40 dark:bg-red-950/20"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-red-700 dark:text-red-300">
              Expired Batches
            </p>
            <p className="mt-1 text-2xl font-bold text-red-700 dark:text-red-300">
              {summary?.expiredCount ?? 0}
            </p>
            <p className="mt-1 text-xs text-red-600/80 dark:text-red-400/80">
              Blocked from dispensing
            </p>
          </div>
        </div>

        {/* Main Card + Tabs */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-6 py-4 dark:border-gray-800">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "overview", label: "Stock Overview" },
                  { id: "grn", label: "+ Stock-In (GRN)" },
                  { id: "batches", label: "Batches & Expiry" },
                  { id: "ledger", label: "Stock Ledger" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setErrorMsg("");
                    setActiveTab(tab.id);
                  }}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    activeTab === tab.id
                      ? "bg-brand-500 text-white shadow-xs"
                      : "border border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab !== "grn" && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={warehouseFilter}
                  onChange={(e) => setWarehouseFilter(e.target.value)}
                  className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-xs font-medium text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                >
                  <option value="ALL">All Warehouses</option>
                  {warehouseOptions.map((wh) => (
                    <option key={wh} value={wh}>
                      {wh}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Brand, Generic, Code, Manufacturer..."
                  className="h-10 w-64 rounded-xl border border-gray-300 bg-white px-3 text-xs text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                />
              </div>
            )}
          </div>

          <div className="p-6">
            {/* TAB 1: STOCK OVERVIEW */}
            {activeTab === "overview" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: "ALL", label: "All Items" },
                        { id: "LOW_OUT", label: "Low / Out of Stock" },
                        { id: "EXPIRING", label: "Expiring Soon" },
                        { id: "EXPIRED", label: "Has Expired Stock" },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStatusFilter(f.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          statusFilter === f.id
                            ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                            : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-gray-500">
                    Click any row to view its active FEFO batches.
                  </p>
                </div>

                {isLoading ? (
                  <p className="py-8 text-center text-sm text-gray-500">
                    Loading inventory...
                  </p>
                ) : filteredSkus.length === 0 ? (
                  <p className="py-8 text-center text-sm text-gray-500">
                    No inventory items match the current filter. Add medicines in Item Master and receive stock via Stock-In (GRN).
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                    <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                      <thead className="bg-gray-50 text-left font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                        <tr>
                          <th className="px-3 py-2.5">Item / Code</th>
                          <th className="px-3 py-2.5">Generic & Strength</th>
                          <th className="px-3 py-2.5">Manufacturer</th>
                          <th className="px-3 py-2.5 text-right">Sellable Stock</th>
                          <th className="px-3 py-2.5 text-right">Last Cost</th>
                          <th className="px-3 py-2.5 text-right">MRP</th>
                          <th className="px-3 py-2.5">Nearest Expiry</th>
                          <th className="px-3 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                        {filteredSkus.map((sku: InventorySkuSummary) => {
                          const isExpanded = expandedCode === sku.itemCode;
                          return (
                            <Fragment key={sku.itemCode}>
                              <tr
                                onClick={() =>
                                  setExpandedCode(isExpanded ? null : sku.itemCode)
                                }
                                className="cursor-pointer transition hover:bg-gray-50 dark:hover:bg-gray-800/40"
                              >
                                <td className="px-3 py-2.5">
                                  <div className="font-semibold text-gray-900 dark:text-white">
                                    {sku.itemName}
                                  </div>
                                  <div className="text-[11px] text-gray-500">
                                    {sku.itemCode}
                                    {sku.saleUom ? ` · ${sku.saleUom}` : ""}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-gray-700 dark:text-gray-300">
                                  <div>{sku.genericName || "—"}</div>
                                  {(sku.strength || sku.dosageForm) && (
                                    <div className="text-[11px] text-gray-500">
                                      {[sku.strength, sku.dosageForm]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-gray-600 dark:text-gray-400">
                                  {sku.manufacturer || "—"}
                                </td>
                                <td className="px-3 py-2.5 text-right font-bold text-gray-900 dark:text-white">
                                  {sku.nonExpiredStock}
                                  {sku.expiredStock > 0 && (
                                    <span className="ml-1 text-[11px] font-medium text-red-500">
                                      (+{sku.expiredStock} exp)
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right text-gray-700 dark:text-gray-300">
                                  {sku.latestPurchaseCost > 0
                                    ? formatCurrency(sku.latestPurchaseCost)
                                    : "—"}
                                </td>
                                <td className="px-3 py-2.5 text-right text-gray-700 dark:text-gray-300">
                                  {sku.latestMrp > 0
                                    ? formatCurrency(sku.latestMrp)
                                    : "—"}
                                </td>
                                <td className="px-3 py-2.5">
                                  {sku.nearestExpiry
                                    ? formatDateOnly(sku.nearestExpiry)
                                    : "—"}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                        sku.stockStatus === "OUT"
                                          ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
                                          : sku.stockStatus === "LOW"
                                            ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                                            : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                                      }`}
                                    >
                                      {sku.stockStatus === "OUT"
                                        ? "Out of Stock"
                                        : sku.stockStatus === "LOW"
                                          ? `Low (≤${sku.minimumStockQty})`
                                          : "In Stock"}
                                    </span>
                                    {sku.expiryAlert === "EXPIRING_SOON" && (
                                      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-700 dark:bg-orange-900/30 dark:text-orange-300">
                                        Expiring Soon
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              {isExpanded && (
                                <tr key={`${sku.itemCode}-batches`}>
                                  <td
                                    colSpan={8}
                                    className="bg-slate-50 px-4 py-3 dark:bg-gray-950/60"
                                  >
                                    {sku.batches.length === 0 ? (
                                      <p className="text-xs text-gray-500">
                                        No batches recorded for this item yet. Use Stock-In (GRN) to receive stock.
                                      </p>
                                    ) : (
                                      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                                        <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                                          <thead className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                                            <tr>
                                              <th className="px-3 py-1.5 text-left">Batch #</th>
                                              <th className="px-3 py-1.5 text-left">Warehouse</th>
                                              <th className="px-3 py-1.5 text-left">Vendor</th>
                                              <th className="px-3 py-1.5 text-left">Expiry</th>
                                              <th className="px-3 py-1.5 text-right">Available</th>
                                              <th className="px-3 py-1.5 text-right">Cost</th>
                                              <th className="px-3 py-1.5 text-right">MRP</th>
                                              <th className="px-3 py-1.5 text-right">Action</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                                            {sku.batches.map((b) => (
                                              <tr key={b.id}>
                                                <td className="px-3 py-1.5 font-semibold">
                                                  {b.batch_no}
                                                </td>
                                                <td className="px-3 py-1.5">
                                                  {b.warehouse_name}
                                                </td>
                                                <td className="px-3 py-1.5">
                                                  {b.vendor_name || "—"}
                                                </td>
                                                <td className="px-3 py-1.5">
                                                  {b.expiry_date
                                                    ? formatDateOnly(b.expiry_date)
                                                    : "No Expiry"}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-bold">
                                                  {b.qty_available}
                                                </td>
                                                <td className="px-3 py-1.5 text-right">
                                                  {formatCurrency(b.purchase_cost)}
                                                </td>
                                                <td className="px-3 py-1.5 text-right">
                                                  {b.mrp > 0
                                                    ? formatCurrency(b.mrp)
                                                    : "—"}
                                                </td>
                                                <td className="px-3 py-1.5 text-right">
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setAdjustTarget(b);
                                                      setAdjustQty("");
                                                      setAdjustReason("");
                                                    }}
                                                    className="rounded-lg border border-gray-300 px-2.5 py-1 text-[11px] font-medium hover:bg-gray-100 dark:border-gray-700 dark:hover:bg-gray-800"
                                                  >
                                                    Adjust
                                                  </button>
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: STOCK-IN (GRN) */}
            {activeTab === "grn" && (
              <form onSubmit={handleSaveGrn} className="space-y-5">
                <div className="grid gap-4 md:grid-cols-4">
                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Warehouse *</span>
                    <select
                      value={grnWarehouse}
                      onChange={(e) => setGrnWarehouse(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    >
                      {warehouseOptions.map((wh) => (
                        <option key={wh} value={wh}>
                          {wh}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Vendor / Supplier *</span>
                    <input
                      type="text"
                      list="grn-vendors-list"
                      value={grnVendor}
                      onChange={(e) => setGrnVendor(e.target.value)}
                      placeholder="Select or enter supplier name"
                      required
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    />
                    <datalist id="grn-vendors-list">
                      {vendorOptions.map((v) => (
                        <option key={v} value={v} />
                      ))}
                    </datalist>
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Supplier Invoice / GRN No</span>
                    <input
                      type="text"
                      value={grnInvoiceNo}
                      onChange={(e) => setGrnInvoiceNo(e.target.value)}
                      placeholder="e.g. SUP-INV-1042"
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Receipt Date</span>
                    <input
                      type="date"
                      value={grnDate}
                      onChange={(e) => setGrnDate(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                      Received Medicine Batches
                    </h3>
                    <p className="text-xs text-gray-500">
                      Purchase Qty automatically multiplies by Conversion Factor to credit Sale UOM stock.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setGrnLines((prev) => [
                        ...prev,
                        createEmptyGrnLine(nextLineKey.current++),
                      ])
                    }
                    className="rounded-xl border border-gray-300 px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                  >
                    + Add Line
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                  <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                    <thead className="bg-gray-50 text-left font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                      <tr>
                        <th className="px-2.5 py-2 min-w-[220px]">Medicine (SKU) *</th>
                        <th className="px-2.5 py-2 min-w-[120px]">Batch No *</th>
                        <th className="px-2.5 py-2">Expiry Date</th>
                        <th className="px-2.5 py-2">Purchase Qty *</th>
                        <th className="px-2.5 py-2">Conv.</th>
                        <th className="px-2.5 py-2">Sale Units</th>
                        <th className="px-2.5 py-2 min-w-[160px]">Purchase Cost</th>
                        <th className="px-2.5 py-2">MRP / Sale Unit</th>
                        <th className="px-2.5 py-2">Tax %</th>
                        <th className="px-2.5 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {grnLines.map((line) => {
                        const cf = Math.max(num(line.conversionFactor, 1), 1);
                        const pQty = num(line.purchaseQty, 0);
                        const saleUnits = Math.round((pQty * cf + Number.EPSILON) * 100) / 100;
                        const rawCost = num(line.enteredCost, 0);
                        const perSaleCost =
                          line.costBasis === "purchase" && cf > 0
                            ? rawCost / cf
                            : rawCost;

                        return (
                          <tr key={line.key} className="align-top">
                            <td className="px-2.5 py-2">
                              <select
                                value={line.itemCode}
                                onChange={(e) =>
                                  handleSelectItemForGrn(line.key, e.target.value)
                                }
                                required
                                className="h-9 w-full rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                              >
                                <option value="">Select medicine...</option>
                                {masterItems.map((m) => (
                                  <option key={m.itemCode} value={m.itemCode}>
                                    {m.itemName}
                                    {m.genericName ? ` (${m.genericName})` : ""}
                                    {m.strength ? ` · ${m.strength}` : ""}
                                    {m.manufacturer ? ` · ${m.manufacturer}` : ""}
                                  </option>
                                ))}
                              </select>
                              {line.saleUom && (
                                <p className="mt-1 text-[10px] text-gray-500">
                                  {line.purchaseUom || "Pack"} → {line.saleUom}
                                </p>
                              )}
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="text"
                                value={line.batchNo}
                                onChange={(e) =>
                                  updateGrnLine(line.key, { batchNo: e.target.value })
                                }
                                placeholder="e.g. B2026A"
                                required
                                className="h-9 w-full rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="date"
                                value={line.expiryDate}
                                onChange={(e) =>
                                  updateGrnLine(line.key, { expiryDate: e.target.value })
                                }
                                className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={line.purchaseQty}
                                onChange={(e) =>
                                  updateGrnLine(line.key, {
                                    purchaseQty: e.target.value,
                                  })
                                }
                                className="h-9 w-20 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="number"
                                min="1"
                                step="any"
                                value={line.conversionFactor}
                                onChange={(e) =>
                                  updateGrnLine(line.key, {
                                    conversionFactor: e.target.value,
                                  })
                                }
                                className="h-9 w-16 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                              />
                            </td>
                            <td className="px-2.5 py-2 font-semibold text-brand-600 dark:text-brand-400">
                              <div className="pt-2">{saleUnits}</div>
                            </td>
                            <td className="px-2.5 py-2">
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={line.enteredCost}
                                  onChange={(e) =>
                                    updateGrnLine(line.key, {
                                      enteredCost: e.target.value,
                                    })
                                  }
                                  className="h-9 w-20 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                                />
                                <select
                                  value={line.costBasis}
                                  onChange={(e) =>
                                    updateGrnLine(line.key, {
                                      costBasis: e.target.value as "sale" | "purchase",
                                    })
                                  }
                                  className="h-9 rounded-lg border border-gray-300 bg-white px-1.5 text-[11px] dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                                >
                                  <option value="sale">/ Sale UOM</option>
                                  <option value="purchase">/ Pack</option>
                                </select>
                              </div>
                              <p className="mt-1 text-[10px] text-gray-500">
                                Cost/Sale Unit: {formatCurrency(perSaleCost)}
                              </p>
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={line.mrp}
                                onChange={(e) =>
                                  updateGrnLine(line.key, { mrp: e.target.value })
                                }
                                className="h-9 w-24 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.01"
                                value={line.taxPercent}
                                onChange={(e) =>
                                  updateGrnLine(line.key, {
                                    taxPercent: e.target.value,
                                  })
                                }
                                className="h-9 w-16 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <button
                                type="button"
                                disabled={grnLines.length === 1}
                                onClick={() =>
                                  setGrnLines((prev) =>
                                    prev.length > 1
                                      ? prev.filter((l) => l.key !== line.key)
                                      : prev,
                                  )
                                }
                                className="rounded-lg border border-gray-300 px-2 py-1 text-[11px] text-gray-600 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-700 dark:text-gray-300"
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="grid gap-4 md:grid-cols-[1fr_auto] items-end">
                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Receipt Notes</span>
                    <input
                      type="text"
                      value={grnNotes}
                      onChange={(e) => setGrnNotes(e.target.value)}
                      placeholder="Optional delivery challan / remarks"
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={isSavingGrn}
                    className="h-11 rounded-xl bg-brand-500 px-6 text-sm font-semibold text-white transition hover:bg-brand-600 disabled:opacity-60"
                  >
                    {isSavingGrn ? "Receiving Stock..." : "Receive Stock (Save GRN)"}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 3: BATCHES & EXPIRY */}
            {activeTab === "batches" && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "ACTIVE", label: "Active (Non-Expired)" },
                      { id: "EXPIRING_SOON", label: "Expiring ≤ 60 Days" },
                      { id: "EXPIRED", label: "Expired" },
                      { id: "ALL", label: "All Batches" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setBatchFilter(f.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        batchFilter === f.id
                          ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                  <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                    <thead className="bg-gray-50 text-left font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                      <tr>
                        <th className="px-3 py-2">Medicine</th>
                        <th className="px-3 py-2">Batch #</th>
                        <th className="px-3 py-2">Warehouse</th>
                        <th className="px-3 py-2">Vendor</th>
                        <th className="px-3 py-2">Expiry</th>
                        <th className="px-3 py-2 text-right">Avail Qty</th>
                        <th className="px-3 py-2 text-right">Cost</th>
                        <th className="px-3 py-2 text-right">MRP</th>
                        <th className="px-3 py-2 text-right">Adjust</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {filteredBatches.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-3 py-8 text-center text-gray-500">
                            No batches match this filter.
                          </td>
                        </tr>
                      ) : (
                        filteredBatches.map((b) => {
                          const today = overview?.today ?? todayDate;
                          const isExpired = Boolean(
                            b.expiry_date && b.expiry_date < today,
                          );
                          return (
                            <tr key={b.id}>
                              <td className="px-3 py-2">
                                <div className="font-semibold text-gray-900 dark:text-white">
                                  {b.item_name}
                                </div>
                                <div className="text-[11px] text-gray-500">
                                  {b.item_code}
                                  {b.generic_name ? ` · ${b.generic_name}` : ""}
                                </div>
                              </td>
                              <td className="px-3 py-2 font-mono font-semibold">
                                {b.batch_no}
                              </td>
                              <td className="px-3 py-2">{b.warehouse_name}</td>
                              <td className="px-3 py-2">{b.vendor_name || "—"}</td>
                              <td className="px-3 py-2">
                                <span
                                  className={
                                    isExpired
                                      ? "font-semibold text-red-600 dark:text-red-400"
                                      : ""
                                  }
                                >
                                  {b.expiry_date
                                    ? formatDateOnly(b.expiry_date)
                                    : "—"}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-bold">
                                {b.qty_available} {b.sale_uom || ""}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {formatCurrency(b.purchase_cost)}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {b.mrp > 0 ? formatCurrency(b.mrp) : "—"}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjustTarget(b);
                                    setAdjustQty("");
                                    setAdjustReason("");
                                  }}
                                  className="rounded-lg border border-gray-300 px-2.5 py-1 text-[11px] font-medium hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
                                >
                                  Adjust
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 4: STOCK LEDGER */}
            {activeTab === "ledger" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder="Filter by item code or name..."
                    className="h-10 w-64 rounded-xl border border-gray-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                  />
                  <select
                    value={ledgerType}
                    onChange={(e) => setLedgerType(e.target.value)}
                    className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                  >
                    <option value="ALL">All Movements</option>
                    <option value="IN">IN (GRN)</option>
                    <option value="DISPENSE">DISPENSE</option>
                    <option value="RETURN">RETURN</option>
                    <option value="ADJUSTMENT">ADJUSTMENT</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadLedger()}
                    className="h-10 rounded-xl bg-brand-500 px-4 text-xs font-semibold text-white hover:bg-brand-600"
                  >
                    Refresh
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                  <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                    <thead className="bg-gray-50 text-left font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                      <tr>
                        <th className="px-3 py-2">Time</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Item</th>
                        <th className="px-3 py-2">Batch #</th>
                        <th className="px-3 py-2 text-right">Qty Change</th>
                        <th className="px-3 py-2 text-right">Balance</th>
                        <th className="px-3 py-2">Reference</th>
                        <th className="px-3 py-2">Notes</th>
                        <th className="px-3 py-2">By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {isLoadingLedger ? (
                        <tr>
                          <td colSpan={9} className="px-3 py-8 text-center text-gray-500">
                            Loading stock ledger...
                          </td>
                        </tr>
                      ) : ledgerRows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-3 py-8 text-center text-gray-500">
                            No stock movements recorded yet.
                          </td>
                        </tr>
                      ) : (
                        ledgerRows.map((row) => (
                          <tr key={row.id}>
                            <td className="px-3 py-2 whitespace-nowrap text-gray-500">
                              {formatDateTime(row.created_at, timezone)}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  row.movement_type === "IN"
                                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                                    : row.movement_type === "DISPENSE"
                                      ? "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                                      : row.movement_type === "RETURN"
                                        ? "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300"
                                        : "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                                }`}
                              >
                                {row.movement_type}
                              </span>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-gray-900 dark:text-white">
                                {row.item_name}
                              </div>
                              <div className="text-[11px] text-gray-500">
                                {row.item_code}
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono">
                              {row.batch_no || "—"}
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-bold ${
                                row.qty_change > 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-red-600 dark:text-red-400"
                              }`}
                            >
                              {row.qty_change > 0
                                ? `+${row.qty_change}`
                                : row.qty_change}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">
                              {row.balance_after ?? "—"}
                            </td>
                            <td className="px-3 py-2">{row.reference_id || "—"}</td>
                            <td className="px-3 py-2 text-gray-600 dark:text-gray-400">
                              {row.notes || "—"}
                            </td>
                            <td className="px-3 py-2 text-gray-500">
                              {row.created_by || "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stock Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmAdjustment}
            className="w-full max-w-md space-y-4 rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                Adjust Batch Stock
              </h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="text-gray-500 hover:text-gray-700"
              >
                ✕
              </button>
            </div>
            <div className="rounded-xl bg-gray-50 p-3 text-xs dark:bg-gray-800">
              <p className="font-semibold text-gray-900 dark:text-white">
                {adjustTarget.item_name} ({adjustTarget.item_code})
              </p>
              <p className="mt-1 text-gray-500">
                Batch: <strong>{adjustTarget.batch_no}</strong> · Current Available:{" "}
                <strong>{adjustTarget.qty_available}</strong>
              </p>
            </div>
            <label className="block space-y-1 text-xs font-semibold text-gray-600 dark:text-gray-300">
              <span>Quantity Change (positive to add, negative to deduct) *</span>
              <input
                type="number"
                step="any"
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                placeholder="e.g. -5 for damaged units or +10 for count fix"
                className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-950 dark:text-white"
              />
            </label>
            <label className="block space-y-1 text-xs font-semibold text-gray-600 dark:text-gray-300">
              <span>Reason *</span>
              <input
                type="text"
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Expired disposal / Physical stock count reconciliation"
                className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-950 dark:text-white"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isAdjusting}
                className="rounded-xl bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
              >
                {isAdjusting ? "Saving..." : "Apply Adjustment"}
              </button>
            </div>
          </form>
        </div>
      )}
    </PageLayout>
  );
}

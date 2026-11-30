"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { PageLayout } from "./page-layout";
import { useHospitalCurrency } from "./context/HospitalCurrencyContext";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { formatDateOnly } from "@/lib/date-format";
import {
  deactivatePricingRuleApi,
  fetchPricingCatalog,
  savePricingRulesApi,
  type PricingCatalogResponse,
} from "@/lib/api";
import {
  computePricingAmounts,
  type MarginType,
  type PricingMode,
} from "@/lib/pricing-math";
import type { PricingRuleRow } from "@/lib/services/pricing.service";

type PricingManagementPageProps = {
  initialHname?: string | null;
};

type ItemMasterRow = Record<string, unknown>;

type PricingDraftRow = {
  id: string;
  sourceKey: string;
  productCode: string;
  productName: string;
  productType: string;
  genericName: string;
  manufacturer: string;
  strength: string;
  saleUom: string;
  checked: boolean;
  pricingMode: PricingMode;
  baseCost: string;
  mrp: string;
  marginValue: string;
  taxPercent: string;
  manualSellingPrice: string;
};

function str(row: ItemMasterRow, keys: string[]): string {
  for (const key of keys) {
    const v = row[key];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return "";
}

function num(row: ItemMasterRow, keys: string[], fallback = 0): number {
  for (const key of keys) {
    const v = row[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim()) {
      const parsed = Number(v);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function parseDecimal(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function getItemSelectionKey(row: ItemMasterRow): string {
  const code = str(row, ["item_code", "itemCode"]);
  if (code) return code;
  if (row.id != null) return String(row.id);
  return str(row, ["item_name", "itemName"]);
}

export function PricingManagementPage({
  initialHname,
}: PricingManagementPageProps) {
  const params = useParams();
  const resolvedHname = decodeURIComponent(
    String(params?.Hname ?? initialHname ?? "").trim(),
  );

  const { formatCurrency } = useHospitalCurrency();
  const { todayDate } = useHospitalTimezone();

  const [catalog, setCatalog] = useState<PricingCatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [savingRows, setSavingRows] = useState(false);

  const [activeTab, setActiveTab] = useState<"saved" | "builder">("saved");
  const [historyFilter, setHistoryFilter] = useState<"ACTIVE" | "ALL">("ACTIVE");
  const [savedSearch, setSavedSearch] = useState("");

  const [effectiveDate, setEffectiveDate] = useState(() => todayDate);
  const [expiresAt, setExpiresAt] = useState("");
  const [marginType, setMarginType] = useState<MarginType>("percentage");
  const [defaultPricingMode, setDefaultPricingMode] =
    useState<PricingMode>("cost_plus");

  const [tableSearch, setTableSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All Types");
  const [pricingRows, setPricingRows] = useState<PricingDraftRow[]>([]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogSearch, setDialogSearch] = useState("");
  const [selectedProductKeys, setSelectedProductKeys] = useState<string[]>([]);

  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const loadCatalog = useCallback(async () => {
    if (!resolvedHname) return;
    setLoadingCatalog(true);
    setErrorMessage("");
    try {
      const data = await fetchPricingCatalog(resolvedHname);
      setCatalog(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to load pricing catalog.",
      );
    } finally {
      setLoadingCatalog(false);
    }
  }, [resolvedHname]);

  useEffect(() => {
    if (!resolvedHname) return;
    const t = window.setTimeout(() => {
      void loadCatalog();
    }, 0);
    return () => window.clearTimeout(t);
  }, [resolvedHname, loadCatalog]);

  const itemRows = useMemo(() => catalog?.items ?? [], [catalog?.items]);

  const availableTypes = useMemo(() => {
    const types = new Set<string>();
    for (const row of itemRows) {
      types.add(
        str(row, ["item_category", "itemCategory", "dosage_form"]) ||
          "Uncategorized",
      );
    }
    return Array.from(types).sort();
  }, [itemRows]);

  const buildDraftFromItem = useCallback(
    (row: ItemMasterRow, existingRule?: PricingRuleRow): PricingDraftRow => {
      const code = str(row, ["item_code", "itemCode"]);
      const codeKey = code.toLowerCase();
      const batchInfo = catalog?.batchCostByCode?.[codeKey];
      const activeRule =
        existingRule ?? catalog?.activeRuleByCode?.[codeKey];

      const batchCost =
        batchInfo?.purchaseCost ??
        num(row, ["last_purchase_price", "lastPurchasePrice"], 0);
      const mrp = batchInfo?.mrp ?? activeRule?.mrp ?? 0;
      const taxPct =
        num(row, ["tax_percent", "taxPercent", "gst_percentage"], 0) ||
        batchInfo?.taxPercent ||
        activeRule?.tax_percent ||
        0;

      const mode: PricingMode =
        activeRule?.pricing_mode ??
        (mrp > 0 && batchCost === 0 ? "mrp_inclusive" : defaultPricingMode);

      const baseCost = activeRule?.base_cost ?? batchCost;
      const sellingDefault =
        activeRule?.selling_price ?? (mrp > 0 ? mrp : 0);

      return {
        id: crypto.randomUUID(),
        sourceKey: getItemSelectionKey(row),
        productCode: code,
        productName: str(row, ["item_name", "itemName"]),
        productType:
          str(row, ["item_category", "itemCategory", "dosage_form"]) ||
          "Uncategorized",
        genericName: str(row, [
          "generic_name",
          "genericName",
          "medicine_combination",
          "medicineCombination",
        ]),
        manufacturer: str(row, ["manufacturer"]),
        strength: str(row, ["strength", "item_strength"]),
        saleUom: str(row, ["sale_uom", "saleUom", "purchase_uom", "purchaseUom"]),
        checked: true,
        pricingMode: mode,
        baseCost: baseCost.toFixed(2),
        mrp: mrp.toFixed(2),
        marginValue: (activeRule?.margin_value ?? 0).toFixed(2),
        taxPercent: taxPct.toFixed(2),
        manualSellingPrice: sellingDefault.toFixed(2),
      };
    },
    [catalog, defaultPricingMode],
  );

  const addSelectedProducts = () => {
    const selectedSet = new Set(selectedProductKeys);
    const chosen = itemRows.filter((row) =>
      selectedSet.has(getItemSelectionKey(row)),
    );

    setPricingRows((current) => {
      const existingKeys = new Set(current.map((r) => r.sourceKey));
      const next = [...current];
      for (const row of chosen) {
        const key = getItemSelectionKey(row);
        if (existingKeys.has(key)) continue;
        next.push(buildDraftFromItem(row));
      }
      return next;
    });

    setDialogOpen(false);
    setSelectedProductKeys([]);
    setDialogSearch("");
  };

  const handleEditExistingRule = (rule: PricingRuleRow) => {
    const matchingItem = itemRows.find(
      (r) =>
        str(r, ["item_code", "itemCode"]).toLowerCase() ===
        rule.product_code.toLowerCase(),
    );
    const draft: PricingDraftRow = matchingItem
      ? buildDraftFromItem(matchingItem, rule)
      : {
          id: crypto.randomUUID(),
          sourceKey: rule.product_code,
          productCode: rule.product_code,
          productName: rule.product_name,
          productType: rule.product_type || "Uncategorized",
          genericName: rule.generic_name,
          manufacturer: rule.manufacturer,
          strength: rule.strength,
          saleUom: rule.sale_uom,
          checked: true,
          pricingMode: rule.pricing_mode,
          baseCost: rule.base_cost.toFixed(2),
          mrp: rule.mrp.toFixed(2),
          marginValue: rule.margin_value.toFixed(2),
          taxPercent: rule.tax_percent.toFixed(2),
          manualSellingPrice: rule.selling_price.toFixed(2),
        };

    setMarginType(rule.margin_type);
    setEffectiveDate(rule.effective_date || todayDate);
    setExpiresAt(rule.expires_at || "");
    setPricingRows([draft]);
    setActiveTab("builder");
    setErrorMessage("");
    setStatusMessage("");
  };

  const handleDeactivateRule = async (rule: PricingRuleRow) => {
    if (!resolvedHname) return;
    setErrorMessage("");
    setStatusMessage("");
    try {
      await deactivatePricingRuleApi(resolvedHname, rule.id);
      setStatusMessage(`Deactivated pricing for ${rule.product_name}.`);
      await loadCatalog();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to deactivate rule.",
      );
    }
  };

  const updateRow = (
    rowId: string,
    patch: Partial<PricingDraftRow>,
  ) => {
    setPricingRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    );
  };

  const filteredPricingRows = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return pricingRows.filter((r) => {
      if (typeFilter !== "All Types" && r.productType !== typeFilter) return false;
      if (!q) return true;
      return (
        r.productCode.toLowerCase().includes(q) ||
        r.productName.toLowerCase().includes(q) ||
        r.genericName.toLowerCase().includes(q) ||
        r.manufacturer.toLowerCase().includes(q)
      );
    });
  }, [pricingRows, tableSearch, typeFilter]);

  const filteredDialogRows = useMemo(() => {
    const q = dialogSearch.trim().toLowerCase();
    if (!q) return itemRows;
    return itemRows.filter((row) =>
      [
        str(row, ["item_code", "itemCode"]),
        str(row, ["item_name", "itemName"]),
        str(row, ["generic_name", "genericName", "medicine_combination"]),
        str(row, ["manufacturer"]),
        str(row, ["item_category", "itemCategory"]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [itemRows, dialogSearch]);

  const filteredSavedRules = useMemo(() => {
    const rules = catalog?.rules ?? [];
    const q = savedSearch.trim().toLowerCase();
    return rules.filter((r) => {
      if (historyFilter === "ACTIVE" && !r.is_active) return false;
      if (!q) return true;
      return (
        r.product_code.toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q) ||
        r.generic_name.toLowerCase().includes(q) ||
        r.manufacturer.toLowerCase().includes(q)
      );
    });
  }, [catalog?.rules, historyFilter, savedSearch]);

  const savePricingRows = async (addAnotherAfterSave: boolean) => {
    if (!resolvedHname || savingRows) return;
    setErrorMessage("");
    setStatusMessage("");

    if (!effectiveDate) {
      setErrorMessage("Effective date is required.");
      return;
    }
    if (expiresAt && expiresAt < effectiveDate) {
      setErrorMessage("Expires At cannot be earlier than Effective Date.");
      return;
    }

    const checkedRows = pricingRows.filter((r) => r.checked);
    if (checkedRows.length === 0) {
      setErrorMessage("Select at least one product row before saving.");
      return;
    }

    for (const row of checkedRows) {
      const amounts = computePricingAmounts({
        pricingMode: row.pricingMode,
        baseCost: parseDecimal(row.baseCost),
        mrp: parseDecimal(row.mrp),
        marginType,
        marginValue: parseDecimal(row.marginValue),
        taxPercent: parseDecimal(row.taxPercent),
        sellingPrice: parseDecimal(row.manualSellingPrice),
      });
      if (amounts.exceedsMrp) {
        setErrorMessage(
          `Selling Price (${amounts.sellingPrice.toFixed(2)}) for ${row.productName} cannot exceed MRP (${parseDecimal(row.mrp).toFixed(2)}).`,
        );
        return;
      }
      if (amounts.sellingPrice <= 0) {
        setErrorMessage(
          `Selling Price must be greater than 0 for ${row.productName}.`,
        );
        return;
      }
    }

    setSavingRows(true);
    try {
      const res = await savePricingRulesApi(
        resolvedHname,
        checkedRows.map((row) => ({
          productCode: row.productCode,
          productName: row.productName,
          productType: row.productType,
          genericName: row.genericName || undefined,
          manufacturer: row.manufacturer || undefined,
          strength: row.strength || undefined,
          saleUom: row.saleUom || undefined,
          pricingMode: row.pricingMode,
          baseCost: parseDecimal(row.baseCost),
          mrp: parseDecimal(row.mrp),
          marginType,
          marginValue: parseDecimal(row.marginValue),
          taxPercent: parseDecimal(row.taxPercent),
          sellingPrice:
            row.pricingMode === "mrp_inclusive"
              ? parseDecimal(row.manualSellingPrice)
              : undefined,
          effectiveDate,
          expiresAt: expiresAt || null,
        })),
      );

      setStatusMessage(
        `Saved ${res.rules.length} active pricing rule${res.rules.length === 1 ? "" : "s"}. Older versions for those SKUs were automatically superseded.`,
      );
      setPricingRows([]);
      if (!addAnotherAfterSave) {
        setActiveTab("saved");
      }
      await loadCatalog();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to save pricing rules.",
      );
    } finally {
      setSavingRows(false);
    }
  };

  return (
    <PageLayout title="Pharmacy - Pricing">
      <div className="space-y-6">
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex flex-col gap-4 border-b border-gray-200 px-6 py-5 sm:flex-row sm:items-center sm:justify-between dark:border-gray-800">
            <div>
              <h1 className="text-xl font-semibold text-gray-900 dark:text-white">
                Pharmacy Pricing (Per Sale UOM)
              </h1>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Single source of truth for medicine selling prices. Supports Cost + Margin (+ Tax) or MRP Tax-Inclusive pricing with MRP cap enforcement.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("saved")}
                className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  activeTab === "saved"
                    ? "bg-brand-500 text-white"
                    : "border border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300"
                }`}
              >
                Active & History ({catalog?.rules.filter((r) => r.is_active).length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("builder")}
                className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  activeTab === "builder"
                    ? "bg-brand-500 text-white"
                    : "border border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300"
                }`}
              >
                + Set / Update Pricing
              </button>
            </div>
          </div>

          <div className="space-y-5 p-6">
            {statusMessage && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                {statusMessage}
              </div>
            )}
            {errorMessage && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                {errorMessage}
              </div>
            )}

            {activeTab === "builder" ? (
              <>
                <div className="grid gap-4 md:grid-cols-4">
                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Effective Date *</span>
                    <input
                      type="date"
                      value={effectiveDate}
                      onChange={(e) => setEffectiveDate(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Expires At (Optional)</span>
                    <input
                      type="date"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Default Pricing Mode</span>
                    <select
                      value={defaultPricingMode}
                      onChange={(e) =>
                        setDefaultPricingMode(e.target.value as PricingMode)
                      }
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    >
                      <option value="cost_plus">Cost + Margin (+ Tax)</option>
                      <option value="mrp_inclusive">MRP / Fixed (Tax-Inclusive)</option>
                    </select>
                  </label>

                  <label className="space-y-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                    <span>Margin Type (Cost-Plus)</span>
                    <select
                      value={marginType}
                      onChange={(e) => setMarginType(e.target.value as MarginType)}
                      className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="amount">Fixed Amount</option>
                    </select>
                  </label>
                </div>

                <div className="grid gap-3 md:grid-cols-[1fr_180px_auto]">
                  <input
                    type="text"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder="Filter added rows by product, generic, code, manufacturer..."
                    className="h-11 rounded-xl border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                  />
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="h-11 rounded-xl border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                  >
                    <option value="All Types">All Types</option>
                    {availableTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setDialogOpen(true)}
                    disabled={loadingCatalog}
                    className="h-11 rounded-xl bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
                  >
                    {loadingCatalog ? "Loading..." : "+ Select Medicines"}
                  </button>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800">
                  <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                    <thead className="bg-gray-50 text-left font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                      <tr>
                        <th className="px-3 py-2.5">Save</th>
                        <th className="px-3 py-2.5">SKU / Medicine</th>
                        <th className="px-3 py-2.5">Mode</th>
                        <th className="px-3 py-2.5">Base Cost</th>
                        <th className="px-3 py-2.5">MRP</th>
                        <th className="px-3 py-2.5">Margin</th>
                        <th className="px-3 py-2.5">Tax %</th>
                        <th className="px-3 py-2.5 text-right">Taxable Unit Price</th>
                        <th className="px-3 py-2.5 text-right">Tax Amt</th>
                        <th className="px-3 py-2.5 min-w-[130px] text-right">
                          Selling Price
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {filteredPricingRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={10}
                            className="px-4 py-10 text-center text-sm text-gray-500"
                          >
                            Click <strong>+ Select Medicines</strong> to pick SKUs from Item Master (Base Cost and MRP auto-fill from latest GRN batches).
                          </td>
                        </tr>
                      ) : (
                        filteredPricingRows.map((row) => {
                          const amounts = computePricingAmounts({
                            pricingMode: row.pricingMode,
                            baseCost: parseDecimal(row.baseCost),
                            mrp: parseDecimal(row.mrp),
                            marginType,
                            marginValue: parseDecimal(row.marginValue),
                            taxPercent: parseDecimal(row.taxPercent),
                            sellingPrice: parseDecimal(row.manualSellingPrice),
                          });

                          return (
                            <tr key={row.id} className="align-top">
                              <td className="px-3 py-3">
                                <input
                                  type="checkbox"
                                  checked={row.checked}
                                  onChange={() =>
                                    updateRow(row.id, { checked: !row.checked })
                                  }
                                  className="mt-2 h-4 w-4 rounded border-gray-300 text-brand-500"
                                />
                              </td>
                              <td className="px-3 py-3">
                                <div className="font-semibold text-gray-900 dark:text-white">
                                  {row.productName}
                                </div>
                                <div className="text-[11px] text-gray-500">
                                  {[
                                    row.productCode,
                                    row.genericName,
                                    row.strength,
                                    row.manufacturer,
                                    row.saleUom ? `per ${row.saleUom}` : "",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <select
                                  value={row.pricingMode}
                                  onChange={(e) =>
                                    updateRow(row.id, {
                                      pricingMode: e.target.value as PricingMode,
                                    })
                                  }
                                  className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                                >
                                  <option value="cost_plus">Cost + Margin</option>
                                  <option value="mrp_inclusive">MRP Incl. Tax</option>
                                </select>
                              </td>
                              <td className="px-3 py-3">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={row.baseCost}
                                  onChange={(e) =>
                                    updateRow(row.id, { baseCost: e.target.value })
                                  }
                                  className="h-9 w-24 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                                />
                              </td>
                              <td className="px-3 py-3">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={row.mrp}
                                  onChange={(e) =>
                                    updateRow(row.id, { mrp: e.target.value })
                                  }
                                  className="h-9 w-24 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                                />
                              </td>
                              <td className="px-3 py-3">
                                {row.pricingMode === "cost_plus" ? (
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={row.marginValue}
                                    onChange={(e) =>
                                      updateRow(row.id, {
                                        marginValue: e.target.value,
                                      })
                                    }
                                    className="h-9 w-20 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                                  />
                                ) : (
                                  <div className="pt-2 text-gray-500">
                                    {formatCurrency(amounts.marginAmount)}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-3">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.01"
                                  value={row.taxPercent}
                                  onChange={(e) =>
                                    updateRow(row.id, { taxPercent: e.target.value })
                                  }
                                  className="h-9 w-16 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                                />
                              </td>
                              <td className="px-3 py-3 text-right font-medium">
                                <div className="pt-2">
                                  {formatCurrency(amounts.unitPrice)}
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right">
                                <div className="pt-2">
                                  {formatCurrency(amounts.taxAmount)}
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right">
                                {row.pricingMode === "mrp_inclusive" ? (
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={row.manualSellingPrice}
                                    onChange={(e) =>
                                      updateRow(row.id, {
                                        manualSellingPrice: e.target.value,
                                      })
                                    }
                                    className={`h-9 w-24 rounded-lg border bg-white px-2 text-right text-xs font-bold dark:bg-gray-950 ${
                                      amounts.exceedsMrp
                                        ? "border-red-500 text-red-600"
                                        : "border-gray-300 text-gray-900 dark:border-gray-700 dark:text-white"
                                    }`}
                                  />
                                ) : (
                                  <div
                                    className={`pt-2 font-bold ${
                                      amounts.exceedsMrp
                                        ? "text-red-600"
                                        : "text-emerald-600 dark:text-emerald-400"
                                    }`}
                                  >
                                    {formatCurrency(amounts.sellingPrice)}
                                  </div>
                                )}
                                {amounts.exceedsMrp && (
                                  <p className="mt-1 text-[10px] font-semibold text-red-500">
                                    Exceeds MRP
                                  </p>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setPricingRows([]);
                      setActiveTab("saved");
                    }}
                    className="rounded-xl border border-gray-300 px-5 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void savePricingRows(true)}
                    disabled={savingRows}
                    className="rounded-xl border border-brand-200 bg-brand-50 px-5 py-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-100 disabled:opacity-60 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-300"
                  >
                    {savingRows ? "Saving..." : "Save & Add More"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void savePricingRows(false)}
                    disabled={savingRows}
                    className="rounded-xl bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
                  >
                    {savingRows ? "Saving..." : "Save Active Prices"}
                  </button>
                </div>
              </>
            ) : (
              /* SAVED ACTIVE & HISTORY VIEW */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex gap-2">
                    {(
                      [
                        { id: "ACTIVE", label: "Active Rules" },
                        { id: "ALL", label: "All History" },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setHistoryFilter(f.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          historyFilter === f.id
                            ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                            : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={savedSearch}
                    onChange={(e) => setSavedSearch(e.target.value)}
                    placeholder="Search saved pricing..."
                    className="h-10 w-64 rounded-xl border border-gray-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                  />
                </div>

                <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800">
                  <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                    <thead className="bg-gray-50 text-left font-semibold uppercase tracking-wider text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                      <tr>
                        <th className="px-3 py-2.5">Medicine / SKU</th>
                        <th className="px-3 py-2.5">Mode</th>
                        <th className="px-3 py-2.5 text-right">Base Cost</th>
                        <th className="px-3 py-2.5 text-right">MRP</th>
                        <th className="px-3 py-2.5 text-right">Tax %</th>
                        <th className="px-3 py-2.5 text-right">Unit Price</th>
                        <th className="px-3 py-2.5 text-right">Selling Price</th>
                        <th className="px-3 py-2.5">Effective / Expiry</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {loadingCatalog ? (
                        <tr>
                          <td colSpan={10} className="px-3 py-8 text-center text-gray-500">
                            Loading saved pricing rules...
                          </td>
                        </tr>
                      ) : filteredSavedRules.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="px-3 py-8 text-center text-gray-500">
                            No pricing rules found. Click <strong>+ Set / Update Pricing</strong> to configure medicine selling prices.
                          </td>
                        </tr>
                      ) : (
                        filteredSavedRules.map((rule) => (
                          <tr key={rule.id}>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-gray-900 dark:text-white">
                                {rule.product_name}
                              </div>
                              <div className="text-[11px] text-gray-500">
                                {[
                                  rule.product_code,
                                  rule.generic_name,
                                  rule.manufacturer,
                                  rule.sale_uom ? `per ${rule.sale_uom}` : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              {rule.pricing_mode === "mrp_inclusive"
                                ? "MRP Incl. Tax"
                                : "Cost + Margin"}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {formatCurrency(rule.base_cost)}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {rule.mrp > 0 ? formatCurrency(rule.mrp) : "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {rule.tax_percent}%
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {formatCurrency(rule.unit_price)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold text-gray-900 dark:text-white">
                              {formatCurrency(rule.selling_price)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {rule.effective_date
                                ? formatDateOnly(rule.effective_date)
                                : "Always"}
                              {rule.expires_at
                                ? ` → ${formatDateOnly(rule.expires_at)}`
                                : ""}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  rule.is_active
                                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                                    : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                                }`}
                              >
                                {rule.is_active ? "Active" : "Superseded"}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleEditExistingRule(rule)}
                                  className="rounded-lg border border-gray-300 px-2.5 py-1 text-[11px] font-medium hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
                                >
                                  Update
                                </button>
                                {rule.is_active && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeactivateRule(rule)}
                                    className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:border-red-900/40 dark:text-red-400"
                                  >
                                    Deactivate
                                  </button>
                                )}
                              </div>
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

      {/* Item Master Selection Modal */}
      {dialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-gray-900">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-800">
              <div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                  Select Medicines from Item Master
                </h2>
                <p className="text-xs text-gray-500">
                  Base Cost, MRP, and Tax % pre-fill from latest GRN batches & Item Master.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDialogOpen(false)}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium dark:border-gray-700"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-auto p-5 space-y-4">
              <input
                type="text"
                value={dialogSearch}
                onChange={(e) => setDialogSearch(e.target.value)}
                placeholder="Search by item code, brand name, generic, manufacturer..."
                className="h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-950 dark:text-white"
              />
              <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                  <thead className="bg-gray-50 dark:bg-gray-800">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        <input
                          type="checkbox"
                          checked={
                            filteredDialogRows.length > 0 &&
                            filteredDialogRows.every((r) =>
                              selectedProductKeys.includes(getItemSelectionKey(r)),
                            )
                          }
                          onChange={() => {
                            const visibleKeys = filteredDialogRows.map(getItemSelectionKey);
                            const allSelected = visibleKeys.every((k) =>
                              selectedProductKeys.includes(k),
                            );
                            setSelectedProductKeys((prev) =>
                              allSelected
                                ? prev.filter((k) => !visibleKeys.includes(k))
                                : Array.from(new Set([...prev, ...visibleKeys])),
                            );
                          }}
                        />
                      </th>
                      <th className="px-3 py-2 text-left">Code</th>
                      <th className="px-3 py-2 text-left">Brand Name</th>
                      <th className="px-3 py-2 text-left">Generic / Salt</th>
                      <th className="px-3 py-2 text-left">Manufacturer</th>
                      <th className="px-3 py-2 text-left">Sale UOM</th>
                      <th className="px-3 py-2 text-right">Last Batch Cost</th>
                      <th className="px-3 py-2 text-right">Batch MRP</th>
                      <th className="px-3 py-2 text-right">Current Selling</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {filteredDialogRows.map((row) => {
                      const key = getItemSelectionKey(row);
                      const codeKey = str(row, ["item_code", "itemCode"]).toLowerCase();
                      const batchInfo = catalog?.batchCostByCode?.[codeKey];
                      const activeRule = catalog?.activeRuleByCode?.[codeKey];
                      return (
                        <tr
                          key={key}
                          onClick={() =>
                            setSelectedProductKeys((prev) =>
                              prev.includes(key)
                                ? prev.filter((k) => k !== key)
                                : [...prev, key],
                            )
                          }
                          className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/40"
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={selectedProductKeys.includes(key)}
                              onChange={() => {}}
                            />
                          </td>
                          <td className="px-3 py-2 font-mono">
                            {str(row, ["item_code", "itemCode"])}
                          </td>
                          <td className="px-3 py-2 font-semibold">
                            {str(row, ["item_name", "itemName"])}
                          </td>
                          <td className="px-3 py-2">
                            {str(row, ["generic_name", "genericName", "medicine_combination"]) ||
                              "—"}
                          </td>
                          <td className="px-3 py-2">
                            {str(row, ["manufacturer"]) || "—"}
                          </td>
                          <td className="px-3 py-2">
                            {str(row, ["sale_uom", "saleUom", "purchase_uom"]) || "—"}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {batchInfo?.purchaseCost
                              ? formatCurrency(batchInfo.purchaseCost)
                              : "—"}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {batchInfo?.mrp ? formatCurrency(batchInfo.mrp) : "—"}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                            {activeRule?.selling_price
                              ? formatCurrency(activeRule.selling_price)
                              : "Not Set"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-gray-200 px-5 py-4 dark:border-gray-800">
              <p className="text-xs text-gray-500">
                {selectedProductKeys.length} medicine(s) selected
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  className="rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold dark:border-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={addSelectedProducts}
                  disabled={selectedProductKeys.length === 0}
                  className="rounded-xl bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
                >
                  Add Selected
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PageLayout>
  );
}

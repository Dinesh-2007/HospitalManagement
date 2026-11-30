import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { tableExists } from "@/lib/db/helpers";
import { getHospitalTimezone, getTodayInTimezone } from "@/lib/timezone";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { NotFoundError, ValidationError } from "@/lib/api/response";
import {
  computePricingAmounts,
  type MarginType,
  type PricingMode,
} from "@/lib/pricing-math";

export type PricingRuleRow = {
  id: number;
  product_code: string;
  product_name: string;
  product_type: string;
  generic_name: string;
  manufacturer: string;
  strength: string;
  sale_uom: string;
  pricing_mode: PricingMode;
  base_cost: number;
  mrp: number;
  margin_type: MarginType;
  margin_value: number;
  tax_percent: number;
  tax_inclusive: boolean;
  margin_amount: number;
  tax_amount: number;
  unit_price: number;
  landed_price: number;
  selling_price: number;
  effective_date: string | null;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ActivePriceEntry = {
  ruleId: number | null;
  itemCode: string;
  itemName: string;
  sellingPrice: number;
  unitPrice: number;
  taxPercent: number;
  taxAmount: number;
  taxInclusive: boolean;
  mrp: number;
  pricingMode: PricingMode;
  source: "pricing" | "item_master_fallback";
};

export type SavePricingRuleInput = {
  productCode: string;
  productName: string;
  productType?: string;
  genericName?: string;
  manufacturer?: string;
  strength?: string;
  saleUom?: string;
  pricingMode: PricingMode;
  baseCost: number;
  mrp?: number;
  marginType: MarginType;
  marginValue: number;
  taxPercent: number;
  sellingPrice?: number;
  effectiveDate: string;
  expiresAt?: string | null;
};

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toStr(v: unknown): string {
  return String(v ?? "").trim();
}

function normalizePricingRow(row: Record<string, unknown>): PricingRuleRow {
  const pricingMode: PricingMode =
    row.pricing_mode === "mrp_inclusive" ? "mrp_inclusive" : "cost_plus";
  const marginType: MarginType =
    row.margin_type === "amount" ? "amount" : "percentage";

  return {
    id: Number(row.id),
    product_code: toStr(row.product_code),
    product_name: toStr(row.product_name),
    product_type: toStr(row.product_type),
    generic_name: toStr(row.generic_name),
    manufacturer: toStr(row.manufacturer),
    strength: toStr(row.strength),
    sale_uom: toStr(row.sale_uom),
    pricing_mode: pricingMode,
    base_cost: toNum(row.base_cost, 0),
    mrp: toNum(row.mrp, 0),
    margin_type: marginType,
    margin_value: toNum(row.margin_value, 0),
    tax_percent: toNum(row.tax_percent, 0),
    tax_inclusive: Boolean(row.tax_inclusive),
    margin_amount: toNum(row.margin_amount, 0),
    tax_amount: toNum(row.tax_amount, 0),
    unit_price: toNum(row.unit_price, 0),
    landed_price: toNum(row.landed_price, 0),
    selling_price: toNum(row.selling_price, 0),
    effective_date: row.effective_date ? String(row.effective_date).slice(0, 10) : null,
    expires_at: row.expires_at ? String(row.expires_at).slice(0, 10) : null,
    is_active: row.is_active !== false,
    created_at: row.created_at ? String(row.created_at) : "",
    updated_at: row.updated_at ? String(row.updated_at) : "",
  };
}

function isRuleEffectiveOnDate(rule: PricingRuleRow, today: string): boolean {
  if (!rule.is_active) return false;
  if (rule.effective_date && rule.effective_date > today) return false;
  if (rule.expires_at && rule.expires_at < today) return false;
  return true;
}

/**
 * Resolves active selling prices keyed by lowercase itemCode and lowercase itemName,
 * strictly respecting is_active + effective/expiry window, with item_master sales_price fallback.
 */
export async function getActivePrices(hname: string) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const hasItemMaster = await tableExists(pool, "item_master_medicine");

  const [pricingRes, itemMasterRes] = await Promise.all([
    pool.query<Record<string, unknown>>(
      `SELECT * FROM pricing
       WHERE COALESCE(is_active, TRUE) = TRUE
         AND (effective_date IS NULL OR effective_date <= $1::date)
         AND (expires_at IS NULL OR expires_at >= $1::date)
       ORDER BY id DESC`,
      [today],
    ),
    hasItemMaster
      ? pool.query<Record<string, unknown>>(
          `SELECT * FROM item_master_medicine ORDER BY id ASC`,
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
  ]);

  const byCode: Record<string, ActivePriceEntry> = {};
  const byName: Record<string, ActivePriceEntry> = {};

  for (const raw of pricingRes.rows) {
    const rule = normalizePricingRow(raw);
    if (!isRuleEffectiveOnDate(rule, today)) continue;
    const sellingPrice = rule.selling_price;
    if (sellingPrice <= 0) continue;

    const entry: ActivePriceEntry = {
      ruleId: rule.id,
      itemCode: rule.product_code,
      itemName: rule.product_name,
      sellingPrice,
      unitPrice: rule.unit_price > 0 ? rule.unit_price : sellingPrice,
      taxPercent: rule.tax_percent,
      taxAmount: rule.tax_amount,
      taxInclusive: rule.tax_inclusive,
      mrp: rule.mrp,
      pricingMode: rule.pricing_mode,
      source: "pricing",
    };

    const codeKey = rule.product_code.toLowerCase();
    const nameKey = rule.product_name.toLowerCase();
    if (codeKey && !byCode[codeKey]) byCode[codeKey] = entry;
    if (nameKey && !byName[nameKey]) byName[nameKey] = entry;
  }

  for (const row of itemMasterRes.rows) {
    const code = toStr(row.item_code ?? row.itemCode);
    const name = toStr(row.item_name ?? row.itemName);
    const legacyPrice = toNum(row.sales_price ?? row.salesPrice, 0);
    const taxPct = toNum(row.tax_percent ?? row.taxPercent, 0);
    if (legacyPrice <= 0) continue;

    const codeKey = code.toLowerCase();
    const nameKey = name.toLowerCase();
    if ((codeKey && byCode[codeKey]) || (nameKey && byName[nameKey])) continue;

    const fallbackEntry: ActivePriceEntry = {
      ruleId: null,
      itemCode: code,
      itemName: name,
      sellingPrice: legacyPrice,
      unitPrice: legacyPrice,
      taxPercent: taxPct,
      taxAmount: 0,
      taxInclusive: false,
      mrp: 0,
      pricingMode: "cost_plus",
      source: "item_master_fallback",
    };

    if (codeKey && !byCode[codeKey]) byCode[codeKey] = fallbackEntry;
    if (nameKey && !byName[nameKey]) byName[nameKey] = fallbackEntry;
  }

  return { today, byCode, byName };
}

export async function getPricingCatalog(hname: string) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const hasItemMaster = await tableExists(pool, "item_master_medicine");

  const [itemsRes, pricingRes, latestBatchRes] = await Promise.all([
    hasItemMaster
      ? pool.query<Record<string, unknown>>(
          `SELECT * FROM item_master_medicine ORDER BY item_name ASC NULLS LAST, id ASC`,
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    pool.query<Record<string, unknown>>(
      `SELECT * FROM pricing ORDER BY id DESC`,
    ),
    pool.query<Record<string, unknown>>(
      `SELECT DISTINCT ON (LOWER(item_code))
              item_code, purchase_cost, mrp, tax_percent, vendor_name
       FROM stock_batches
       ORDER BY LOWER(item_code), id DESC`,
    ),
  ]);

  const batchCostByCode: Record<
    string,
    { purchaseCost: number; mrp: number; taxPercent: number; vendorName: string }
  > = {};
  for (const row of latestBatchRes.rows) {
    const key = toStr(row.item_code).toLowerCase();
    if (!key) continue;
    batchCostByCode[key] = {
      purchaseCost: toNum(row.purchase_cost, 0),
      mrp: toNum(row.mrp, 0),
      taxPercent: toNum(row.tax_percent, 0),
      vendorName: toStr(row.vendor_name),
    };
  }

  const rules = pricingRes.rows.map(normalizePricingRow);
  const activeRuleByCode: Record<string, PricingRuleRow> = {};
  for (const rule of rules) {
    const key = rule.product_code.toLowerCase();
    if (key && !activeRuleByCode[key] && isRuleEffectiveOnDate(rule, today)) {
      activeRuleByCode[key] = rule;
    }
  }

  return {
    today,
    items: itemsRes.rows,
    rules,
    activeRuleByCode,
    batchCostByCode,
  };
}

export async function savePricingRules(
  hname: string,
  rules: SavePricingRuleInput[],
) {
  if (!rules || rules.length === 0) {
    throw new ValidationError("Select at least one product row before saving pricing.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const inserted = await withTransaction(pool, async (client) => {
    const savedRows: PricingRuleRow[] = [];

    for (const input of rules) {
      if (input.expiresAt && input.expiresAt < input.effectiveDate) {
        throw new ValidationError(
          `Expiry date cannot be earlier than effective date for ${input.productName}.`,
        );
      }

      const amounts = computePricingAmounts({
        pricingMode: input.pricingMode,
        baseCost: input.baseCost,
        mrp: input.mrp,
        marginType: input.marginType,
        marginValue: input.marginValue,
        taxPercent: input.taxPercent,
        sellingPrice: input.sellingPrice,
      });

      if (amounts.exceedsMrp) {
        throw new ValidationError(
          `Selling price (${amounts.sellingPrice.toFixed(2)}) for ${input.productName} cannot exceed MRP (${Number(input.mrp ?? 0).toFixed(2)}).`,
        );
      }

      if (amounts.sellingPrice <= 0) {
        throw new ValidationError(
          `Selling price must be greater than 0 for ${input.productName}.`,
        );
      }

      await client.query(
        `UPDATE pricing
         SET is_active = FALSE, updated_at = NOW()
         WHERE LOWER(product_code) = LOWER($1)
           AND COALESCE(is_active, TRUE) = TRUE`,
        [input.productCode.trim()],
      );

      const insRes = await client.query<Record<string, unknown>>(
        `INSERT INTO pricing (
           product_code, product_name, product_type,
           generic_name, manufacturer, strength, sale_uom,
           pricing_mode, base_cost, mrp, margin_type, margin_value,
           tax_percent, tax_inclusive, margin_amount, tax_amount,
           unit_price, landed_price, selling_price,
           effective_date, expires_at, is_active
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::date,$21::date,TRUE)
         RETURNING *`,
        [
          input.productCode.trim(),
          input.productName.trim(),
          input.productType?.trim() || "Uncategorized",
          input.genericName?.trim() || null,
          input.manufacturer?.trim() || null,
          input.strength?.trim() || null,
          input.saleUom?.trim() || null,
          input.pricingMode,
          input.baseCost,
          input.mrp ?? 0,
          input.marginType,
          input.marginValue,
          input.taxPercent,
          amounts.taxInclusive,
          amounts.marginAmount,
          amounts.taxAmount,
          amounts.unitPrice,
          amounts.landedPrice,
          amounts.sellingPrice,
          input.effectiveDate.slice(0, 10),
          input.expiresAt ? input.expiresAt.slice(0, 10) : null,
        ],
      );
      savedRows.push(normalizePricingRow(insRes.rows[0]));
    }

    return savedRows;
  });

  publishTenantEvent(hname, ["pharmacy"]);
  return inserted;
}

export async function deactivatePricingRule(hname: string, id: number) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const res = await pool.query<Record<string, unknown>>(
    `UPDATE pricing
     SET is_active = FALSE, updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id],
  );
  if ((res.rowCount ?? 0) === 0) {
    throw new NotFoundError("Pricing rule not found.");
  }

  publishTenantEvent(hname, ["pharmacy"]);
  return normalizePricingRow(res.rows[0]);
}

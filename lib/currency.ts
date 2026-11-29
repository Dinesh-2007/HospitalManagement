/**
 * Hospital Currency Utility
 *
 * All monetary formatting in the HMS must go through these helpers instead of
 * using hardcoded currency symbols such as ₹, $, or €.
 *
 * This ensures every module (Billing, Pharmacy, Records, Invoice, etc.) uses
 * the hospital's configured ISO 4217 currency as the single source of truth —
 * regardless of which hospital (tenant) is being accessed.
 *
 * Architecture mirrors lib/timezone.ts exactly.
 */

import { clearHospitalConfigCache, getHospitalConfig } from "@/lib/hospital-config";

// ─── Types ────────────────────────────────────────────────────────────────────

export type HospitalCurrency = {
  code: string;   // ISO 4217, e.g. "INR"
  name: string;   // e.g. "Indian Rupee"
  symbol: string; // e.g. "₹"
};

// ─── Defaults ─────────────────────────────────────────────────────────────────

/**
 * Retrieves the ISO 4217 currency configured for the hospital.
 * Falls back to INR / Indian Rupee / ₹ if not set.
 *
 * @param hname - The site_name / Hname identifier (decoded, any case)
 */
export async function getHospitalCurrency(hname: string): Promise<HospitalCurrency> {
  const config = await getHospitalConfig(hname);
  return config.currency;
}

/**
 * Clears the currency cache for a specific hospital (call after currency update).
 */
export function clearCurrencyCache(hname: string) {
  clearHospitalConfigCache(hname);
}

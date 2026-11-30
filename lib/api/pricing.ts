import { apiRequest, tenantApiUrl } from "@/lib/api/client";
import type {
  ActivePriceEntry,
  PricingRuleRow,
  SavePricingRuleInput,
} from "@/lib/services/pricing.service";

export type PricingCatalogResponse = {
  today: string;
  items: Record<string, unknown>[];
  rules: PricingRuleRow[];
  activeRuleByCode: Record<string, PricingRuleRow>;
  batchCostByCode: Record<
    string,
    { purchaseCost: number; mrp: number; taxPercent: number; vendorName: string }
  >;
};

export type ActivePricingResponse = {
  today: string;
  byCode: Record<string, ActivePriceEntry>;
  byName: Record<string, ActivePriceEntry>;
};

export async function fetchPricingCatalog(hname: string) {
  return apiRequest<PricingCatalogResponse>(
    tenantApiUrl(hname, "/pricing?mode=catalog"),
    { cache: "no-store" },
  );
}

export async function fetchActivePricing(hname: string) {
  return apiRequest<ActivePricingResponse>(
    tenantApiUrl(hname, "/pricing?mode=active"),
    { cache: "no-store" },
  );
}

export async function savePricingRulesApi(
  hname: string,
  rules: SavePricingRuleInput[],
) {
  return apiRequest<{ rules: PricingRuleRow[] }>(
    tenantApiUrl(hname, "/pricing"),
    {
      method: "POST",
      body: JSON.stringify({ rules }),
    },
  );
}

export async function deactivatePricingRuleApi(hname: string, id: number) {
  return apiRequest<{ rule: PricingRuleRow }>(
    tenantApiUrl(hname, "/pricing"),
    {
      method: "PATCH",
      body: JSON.stringify({ id }),
    },
  );
}

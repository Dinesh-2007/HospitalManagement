export type PricingMode = "cost_plus" | "mrp_inclusive";
export type MarginType = "percentage" | "amount";

export type PricingMathInput = {
  pricingMode: PricingMode;
  baseCost: number;
  mrp?: number;
  marginType: MarginType;
  marginValue: number;
  taxPercent: number;
  sellingPrice?: number;
};

export type PricingMathResult = {
  marginAmount: number;
  unitPrice: number;
  taxAmount: number;
  landedPrice: number;
  sellingPrice: number;
  taxInclusive: boolean;
  exceedsMrp: boolean;
};

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes consistent unit price, tax, and selling price across Pricing UI and backend validation.
 */
export function computePricingAmounts(input: PricingMathInput): PricingMathResult {
  const baseCost = Number.isFinite(input.baseCost) && input.baseCost > 0 ? input.baseCost : 0;
  const mrp = Number.isFinite(input.mrp) && (input.mrp ?? 0) > 0 ? Number(input.mrp) : 0;
  const marginValue =
    Number.isFinite(input.marginValue) && input.marginValue > 0 ? input.marginValue : 0;
  const taxPercent =
    Number.isFinite(input.taxPercent) && input.taxPercent > 0 ? input.taxPercent : 0;

  if (input.pricingMode === "mrp_inclusive") {
    const providedSelling =
      typeof input.sellingPrice === "number" &&
      Number.isFinite(input.sellingPrice) &&
      input.sellingPrice > 0
        ? input.sellingPrice
        : mrp;
    const sellingPrice = roundMoney(providedSelling);
    const unitPrice = roundMoney(
      taxPercent > 0 ? sellingPrice / (1 + taxPercent / 100) : sellingPrice,
    );
    const taxAmount = roundMoney(sellingPrice - unitPrice);
    const marginAmount = roundMoney(unitPrice - baseCost);
    const exceedsMrp = mrp > 0 && sellingPrice > mrp + 0.005;

    return {
      marginAmount,
      unitPrice,
      taxAmount,
      landedPrice: sellingPrice,
      sellingPrice,
      taxInclusive: true,
      exceedsMrp,
    };
  }

  const rawMargin =
    input.marginType === "amount" ? marginValue : (baseCost * marginValue) / 100;
  const marginAmount = roundMoney(rawMargin);
  const unitPrice = roundMoney(baseCost + marginAmount);
  const taxAmount = roundMoney((unitPrice * taxPercent) / 100);
  const landedPrice = roundMoney(unitPrice + taxAmount);
  const sellingPrice = landedPrice;
  const exceedsMrp = mrp > 0 && sellingPrice > mrp + 0.005;

  return {
    marginAmount,
    unitPrice,
    taxAmount,
    landedPrice,
    sellingPrice,
    taxInclusive: false,
    exceedsMrp,
  };
}

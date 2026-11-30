import { formatDateOnly } from "@/lib/date-format";
import type { ActivePriceEntry } from "@/lib/services/pricing.service";

export type ConsultationRecord = {
  id: number;
  token_number?: string | null;
  patient_details?: string | null;
  prescription_lines?: string | null;
  prescription_data?: string | null;
  status?: string | null;
  patient_type?: string | null;
};

export type DispensingBillRecord = {
  id: number;
  token_number?: string | null;
  patient_name?: string | null;
  patient_id?: string | null;
  payment_status?: string | null;
  dispense_status?: string | null;
  billing_amount?: string | number | null;
  subtotal_amount?: string | number | null;
  tax_amount?: string | number | null;
  returned_amount?: string | number | null;
  medicine_lines?: string | null;
  created_at?: string | null;
  pharmacy_only?: string | null;
  patient_phone?: string | null;
};

export type MedicineRow = {
  id: number;
  itemCode: string;
  medicineName: string;
  genericName: string;
  manufacturer: string;
  strength: string;
  saleUom: string;
  batchId: number | null;
  batchNo: string;
  expiryDate: string;
  prescribedQty: string;
  receivedQty: string;
  perUnitPrice: string;
  taxPercent: number;
  taxAmount: number;
  taxInclusive: boolean;
  lineSubtotal: number;
  medicineAmount: string;
  substitutedFrom: string;
  isFromPrescription?: boolean;
};

export type SerializedPrescriptionLine = {
  itemCode?: string;
  medicineName?: string;
  genericName?: string;
  manufacturer?: string;
  strength?: string;
  uom?: string;
  totalQty?: string;
  prescribedQty?: string;
  price?: number | string | null;
  salesPrice?: number | string | null;
  perUnitPrice?: number | string | null;
};

export type PatientRow = {
  id?: number;
  patient_id?: string | null;
  patient_name?: string | null;
  mobile?: string | null;
  dob?: string | null;
  gender?: string | null;
};

export type ItemMasterMedicine = {
  id: string;
  code: string;
  name: string;
  genericName: string;
  manufacturer: string;
  type: string;
  strength: string;
  uom: string;
  stock: number;
  taxPercent: number;
  price: number;
};

export type ItemMasterRow = {
  id?: number | string | null;
  item_code?: string | null;
  itemCode?: string | null;
  item_name?: string | null;
  itemName?: string | null;
  item_category?: string | null;
  itemCategory?: string | null;
  dosage_form?: string | null;
  dosageForm?: string | null;
  purchase_uom?: string | null;
  purchaseUom?: string | null;
  sale_uom?: string | null;
  saleUom?: string | null;
  generic_name?: string | null;
  genericName?: string | null;
  medicine_combination?: string | null;
  medicineCombination?: string | null;
  strength?: string | null;
  item_strength?: string | null;
  manufacturer?: string | null;
  tax_percent?: number | string | null;
  taxPercent?: number | string | null;
  current_stock?: number | string | null;
  currentStock?: number | string | null;
  sales_price?: number | string | null;
  salesPrice?: number | string | null;
  status?: string | null;
};

export const paymentStatusOptions = ["Partially Paid", "Paid", "Cancelled"];

export function normalizeMedicineName(value: string): string {
  return value.trim().toLowerCase();
}

export function resolveActivePriceEntry(
  itemCode: string,
  medicineName: string,
  byCode: Record<string, ActivePriceEntry>,
  byName: Record<string, ActivePriceEntry>,
): ActivePriceEntry | null {
  const cKey = itemCode.trim().toLowerCase();
  if (cKey && byCode[cKey]) return byCode[cKey];

  const nKey = normalizeMedicineName(medicineName);
  if (!nKey) return null;
  if (byName[nKey]) return byName[nKey];

  for (const [key, entry] of Object.entries(byName)) {
    if (entry.sellingPrice <= 0) continue;
    if (nKey.startsWith(key) || key.startsWith(nKey)) return entry;
  }
  return null;
}

export function computeMedicineLineFinancials(
  qty: number,
  perUnitPrice: number,
  taxPercent: number,
  taxInclusive: boolean,
): { lineSubtotal: number; taxAmount: number; total: number } {
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(perUnitPrice) || perUnitPrice <= 0) {
    return { lineSubtotal: 0, taxAmount: 0, total: 0 };
  }
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  if (taxInclusive) {
    const total = round2(qty * perUnitPrice);
    const lineSubtotal =
      taxPercent > 0 ? round2(total / (1 + taxPercent / 100)) : total;
    return {
      lineSubtotal,
      taxAmount: round2(total - lineSubtotal),
      total,
    };
  }
  // When pricing comes from cost_plus, active selling_price already includes taxPercent.
  // Compute taxable value vs total cleanly so tax is never double-charged.
  const total = round2(qty * perUnitPrice);
  const lineSubtotal =
    taxPercent > 0 ? round2(total / (1 + taxPercent / 100)) : total;
  return {
    lineSubtotal,
    taxAmount: round2(total - lineSubtotal),
    total,
  };
}

export function parsePrescriptionLines(
  value?: string | null,
): Omit<MedicineRow, "id">[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as SerializedPrescriptionLine[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((line) => {
      const rawPrice = Number(
        line.price ?? line.salesPrice ?? line.perUnitPrice ?? 0,
      );
      const unitPrice =
        Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0;
      const prescribedQty = line.totalQty || line.prescribedQty || "";
      return {
        itemCode: line.itemCode ?? "",
        medicineName: line.medicineName || line.genericName || "",
        genericName: line.genericName ?? "",
        manufacturer: line.manufacturer ?? "",
        strength: line.strength ?? "",
        saleUom: line.uom ?? "",
        batchId: null,
        batchNo: "",
        expiryDate: "",
        prescribedQty,
        receivedQty: "",
        perUnitPrice: unitPrice > 0 ? formatMoney(unitPrice) : "",
        taxPercent: 0,
        taxAmount: 0,
        taxInclusive: true,
        lineSubtotal: 0,
        medicineAmount: "",
        substitutedFrom: "",
        isFromPrescription: false,
      };
    });
  } catch {
    return [];
  }
}

export function formatMoney(value: number): string {
  return value.toFixed(2);
}

export function formatDate(value?: string | null): string {
  return formatDateOnly(value);
}

export function normalizeText(value: unknown): string {
  return String(value ?? "").trim();
}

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
  billing_amount?: string | number | null;
  medicine_lines?: string | null;
  created_at?: string | null;
  pharmacy_only?: string | null;
  patient_phone?: string | null;
};

export type PricingRecord = {
  product_name?: string | null;
  selling_price?: string | number | null;
};

export type MedicineRow = {
  id: number;
  medicineName: string;
  prescribedQty: string;
  receivedQty: string;
  perUnitPrice: string;
  medicineAmount: string;
};

export type DispensingField = {
  id: string;
  type: "text" | "number" | "select" | "textarea";
};

export type SerializedPrescriptionLine = {
  medicineName?: string;
  genericName?: string;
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
  type: string;
  strength: string;
  uom: string;
  stock: number;
  salesPrice?: number;
};

export type ItemMasterRow = {
  id?: number | string | null;
  item_code?: string | null;
  itemCode?: string | null;
  item_name?: string | null;
  itemName?: string | null;
  item_category?: string | null;
  itemCategory?: string | null;
  purchase_uom?: string | null;
  purchaseUom?: string | null;
  sale_uom?: string | null;
  saleUom?: string | null;
  medicine_combination?: string | null;
  medicineCombination?: string | null;
  current_stock?: number | string | null;
  currentStock?: number | string | null;
  sales_price?: number | string | null;
  salesPrice?: number | string | null;
  last_purchase_price?: number | string | null;
  lastPurchasePrice?: number | string | null;
};

export const paymentStatusOptions = ["Partially Paid", "Paid", "Cancelled"];

export const DISPENSING_FIELDS: DispensingField[] = [
  { id: "tokenNumber", type: "text" },
  { id: "patientName", type: "text" },
  { id: "paymentStatus", type: "select" },
  { id: "billingAmount", type: "number" },
  { id: "medicineLines", type: "textarea" },
];

export function parsePrescriptionLines(value?: string | null): Omit<MedicineRow, "id">[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as SerializedPrescriptionLine[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((line) => {
      const rawPrice = Number(line.price ?? line.salesPrice ?? line.perUnitPrice ?? 0);
      const unitPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0;
      const prescribedQty = line.totalQty || line.prescribedQty || "";
      const qty = Number(prescribedQty || 0);
      return {
        medicineName: line.medicineName || line.genericName || "",
        prescribedQty,
        receivedQty: "",
        perUnitPrice: unitPrice > 0 ? formatMoney(unitPrice) : "",
        medicineAmount: unitPrice > 0 && qty > 0 ? formatMoney(unitPrice * qty) : "",
      };
    });
  } catch {
    return [];
  }
}

export function normalizeMedicineName(value: string): string {
  return value.trim().toLowerCase();
}

export function getMedicinePrice(name: string, pricingMap: Record<string, number>): number {
  if (!name) return 0;
  const normalized = normalizeMedicineName(name);
  if (pricingMap[normalized] && pricingMap[normalized] > 0) {
    return pricingMap[normalized];
  }

  // Exact word boundary or prefix/substring matching
  for (const [key, price] of Object.entries(pricingMap)) {
    if (price <= 0) continue;
    if (key === normalized) return price;
    if (normalized.startsWith(key) || key.startsWith(normalized)) return price;
    if (normalized.includes(key) || key.includes(normalized)) return price;
  }
  return 0;
}

export function formatMoney(value: number): string {
  return value.toFixed(2);
}

import { formatDateOnly } from "@/lib/date-format";

export function formatDate(value?: string | null): string {
  return formatDateOnly(value);
}

export function normalizeText(value: unknown): string {
  return String(value ?? "").trim();
}

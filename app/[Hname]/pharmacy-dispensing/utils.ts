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
};

export type ItemMasterRow = {
  id?: number | string | null;
  item_code?: string | null;
  item_name?: string | null;
  item_category?: string | null;
  purchase_uom?: string | null;
  sale_uom?: string | null;
  medicine_combination?: string | null;
  current_stock?: number | string | null;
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
    return parsed.map((line) => ({
      medicineName: line.medicineName || line.genericName || "",
      prescribedQty: line.totalQty || line.prescribedQty || "",
      receivedQty: "",
      perUnitPrice: "",
      medicineAmount: "",
    }));
  } catch {
    return [];
  }
}

export function normalizeMedicineName(value: string): string {
  return value.trim().toLowerCase();
}

export function formatMoney(value: number): string {
  return value.toFixed(2);
}

export function formatDate(value?: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString("en-IN");
  } catch {
    return value;
  }
}

export function normalizeText(value: unknown): string {
  return String(value ?? "").trim();
}

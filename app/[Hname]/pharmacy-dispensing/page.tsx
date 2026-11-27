"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { PageLayout } from "../../../components/page-layout";
import { FormattedDateTime } from "../../../components/ui/formatted-date-time";
import { PhoneInputField } from "../../../components/ui/phone-input";
import { isValidPhoneNumber } from "libphonenumber-js";
import {
  createDispenseRecord,
  createFormRow,
  fetchFormRows,
  lookupDispensePatient,
} from "@/lib/api";
import { MedicinePickerModal } from "./_components/medicine-picker-modal";
import {
  type ConsultationRecord,
  DISPENSING_FIELDS,
  type DispensingBillRecord,
  formatDate,
  formatMoney,
  getMedicinePrice,
  type ItemMasterMedicine,
  type ItemMasterRow,
  type MedicineRow,
  normalizeMedicineName,
  normalizeText,
  parsePrescriptionLines,
  type PatientRow,
  paymentStatusOptions,
  type PricingRecord,
} from "./utils";

// ─── Main Component ───────────────────────────────────────────────────────────

export default function PharmacyDispensingPage() {
  const router = useRouter();
  const params = useParams();
  const hname = params?.Hname as string;

  // ── View state ──────────────────────────────────────────────────────────────
  // Extends the original "records" | "form" | "bills" with two new states
  const [activeView, setActiveView] = useState<
    "records" | "form" | "bills" | "add-dispense" | "dispense-history"
  >("records");

  // ── Existing data ───────────────────────────────────────────────────────────
  const [consultationRecords, setConsultationRecords] = useState<ConsultationRecord[]>([]);
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);
  const [dispensingBills, setDispensingBills] = useState<DispensingBillRecord[]>([]);
  const [isLoadingBills, setIsLoadingBills] = useState(true);
  const [pricingMap, setPricingMap] = useState<Record<string, number>>({});
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // ── Dispensing form fields ──────────────────────────────────────────────────
  const [selectedConsultationId, setSelectedConsultationId] = useState<number | null>(null);
  const [tokenNumber, setTokenNumber] = useState("");
  const [patientName, setPatientName] = useState("");
  const [paymentStatus, setPaymentStatus] = useState(paymentStatusOptions[0]);
  const [isPharmacyOnly, setIsPharmacyOnly] = useState(false);
  const [pharmacyPatientPhone, setPharmacyPatientPhone] = useState("");
  const [pharmacyPatientDob, setPharmacyPatientDob] = useState("");

  const nextRowId = useRef(2);

  const createMedicineRow = (overrides?: Partial<Omit<MedicineRow, "id">>): MedicineRow => ({
    id: nextRowId.current++,
    medicineName: "",
    prescribedQty: "",
    receivedQty: "",
    perUnitPrice: "",
    medicineAmount: "",
    ...overrides,
  });

  const [medicineRows, setMedicineRows] = useState<MedicineRow[]>([
    { id: 1, medicineName: "", prescribedQty: "", receivedQty: "", perUnitPrice: "", medicineAmount: "" },
  ]);

  // ── Add Dispense flow state ─────────────────────────────────────────────────
  const [addDispensePhone, setAddDispensePhone] = useState("");
  const [addDispenseName, setAddDispenseName] = useState("");
  const [addDispenseDob, setAddDispenseDob] = useState("");
  const [addDispenseStep, setAddDispenseStep] = useState<"phone" | "new-patient" | "found">("phone");
  const [addDispenseLoading, setAddDispenseLoading] = useState(false);
  const [addDispenseError, setAddDispenseError] = useState("");
  const [foundPatient, setFoundPatient] = useState<PatientRow | null>(null);
  const [dispenseHistory, setDispenseHistory] = useState<DispensingBillRecord[]>([]);
  const [selectedBill, setSelectedBill] = useState<DispensingBillRecord | null>(null);

  // ── Bills date filter (defaults to today) ───────────────────────────────────
  const [billsDateFilter, setBillsDateFilter] = useState<string>(
    () => new Date().toISOString().slice(0, 10)
  );

  // ── Medicine selection modal state ───────────────────────────────────────────
  const [isMedicineModalOpen, setIsMedicineModalOpen] = useState(false);
  const [itemMasterMedicines, setItemMasterMedicines] = useState<ItemMasterMedicine[]>([]);
  const [isLoadingItemMaster, setIsLoadingItemMaster] = useState(false);
  const [itemMasterError, setItemMasterError] = useState<string | null>(null);
  const [medicineSearchQuery, setMedicineSearchQuery] = useState("");
  const [selectedMedicineIds, setSelectedMedicineIds] = useState<Set<string>>(new Set());
  const [modalCurrentPage, setModalCurrentPage] = useState(1);
  const modalItemsPerPage = 10;

  const loadItemMasterMedicines = async () => {
    if (!hname) return;
    setIsLoadingItemMaster(true);
    setItemMasterError(null);
    try {
      const rows = await fetchFormRows<ItemMasterRow>(hname, "item_master_medicine");

      const nextMedicines: ItemMasterMedicine[] = rows
        .map((row, index): ItemMasterMedicine | null => {
            const code = String(row.item_code ?? row.itemCode ?? "").trim();
            const name = String(row.item_name ?? row.itemName ?? "").trim();
            if (!name) return null;
            const rawPrice = Number(
              row.sales_price ??
              row.salesPrice ??
              row.last_purchase_price ??
              row.lastPurchasePrice ??
              0
            );
            const salesPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0;
            return {
              id: String((row.id ?? code) || `medicine-${index}`),
              code,
              name,
              genericName: String(row.medicine_combination ?? "").trim(),
              type: String(row.item_category ?? "").trim(),
              genericName: String(row.medicine_combination ?? row.medicineCombination ?? "").trim(),
              type: String(row.item_category ?? row.itemCategory ?? "").trim(),
              strength: "",
              uom: String(row.sale_uom ?? row.purchase_uom ?? "").trim(),
              stock: Number(row.current_stock ?? 0) || 0,
              uom: String(row.sale_uom ?? row.purchase_uom ?? row.saleUom ?? row.purchaseUom ?? "").trim(),
              stock: Number(row.current_stock ?? row.currentStock ?? 0) || 0,
              salesPrice,
            };
          })
        .filter((m): m is ItemMasterMedicine => m !== null);

      setItemMasterMedicines(nextMedicines);
    } catch (err: unknown) {
      setItemMasterError(err instanceof Error ? err.message : "Failed to load medicines from item master.");
      setItemMasterMedicines([]);
    } finally {
      setIsLoadingItemMaster(false);
    }
  };

  const filteredItemMasterMedicines = useMemo(() => {
    return itemMasterMedicines.filter(
      (m) =>
        m.name.toLowerCase().includes(medicineSearchQuery.toLowerCase()) ||
        m.code.toLowerCase().includes(medicineSearchQuery.toLowerCase()) ||
        m.genericName.toLowerCase().includes(medicineSearchQuery.toLowerCase()) ||
        m.type.toLowerCase().includes(medicineSearchQuery.toLowerCase())
    );
  }, [itemMasterMedicines, medicineSearchQuery]);

  const modalTotalPages = Math.ceil(filteredItemMasterMedicines.length / modalItemsPerPage);
  const currentModalMedicines = filteredItemMasterMedicines.slice(
    (modalCurrentPage - 1) * modalItemsPerPage,
    modalCurrentPage * modalItemsPerPage
  );

  const toggleMedicineSelection = (id: string) => {
    const newSelected = new Set(selectedMedicineIds);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedMedicineIds(newSelected);
  };

  const toggleAllMedicineSelections = () => {
    if (selectedMedicineIds.size === currentModalMedicines.length && currentModalMedicines.length > 0) {
      setSelectedMedicineIds(new Set());
    } else {
      setSelectedMedicineIds(new Set(currentModalMedicines.map((m) => m.id)));
    }
  };

  const handleAddSelectedMedicines = () => {
    const medicinesToAdd = itemMasterMedicines.filter((m) => selectedMedicineIds.has(m.id));
    if (medicinesToAdd.length === 0) return;

    setMedicineRows((currentRows) => {
      const isFirstRowEmpty =
        currentRows.length === 1 &&
        !currentRows[0].medicineName.trim() &&
        !currentRows[0].prescribedQty.trim() &&
        !currentRows[0].receivedQty.trim();

      const newRowsToAdd = medicinesToAdd.map((m) =>
        createMedicineRow({
          const newRowsToAdd = medicinesToAdd.map((m) => {
            const unitPrice =
              (m.salesPrice && m.salesPrice > 0) ? m.salesPrice : getMedicinePrice(m.name, pricingMap);
            return createMedicineRow({
              medicineName: m.name,
              prescribedQty: "",
              receivedQty: "",
              perUnitPrice: "",
              medicineAmount: "",
            })
      );
          receivedQty: "1",
          perUnitPrice: unitPrice > 0 ? formatMoney(unitPrice) : "",
          medicineAmount: unitPrice > 0 ? formatMoney(unitPrice) : "",
        });
    });

    if (isFirstRowEmpty) {
      return newRowsToAdd;
    }
    return [...currentRows, ...newRowsToAdd];
  });

  setIsMedicineModalOpen(false);
  setSelectedMedicineIds(new Set());
  setMedicineSearchQuery("");
  setModalCurrentPage(1);
};

// ─── Data loaders ────────────────────────────────────────────────────────────

useEffect(() => {
  let isMounted = true;
  async function loadPricing() {
    try {
      const rows = await fetchFormRows<PricingRecord>(hname, "pricing");
      const nextPricingMap = rows.reduce<Record<string, number>>((acc, row) => {
        const [pricingRows, itemMasterRows] = await Promise.all([
          fetchFormRows<PricingRecord>(hname, "pricing").catch(() => []),
          fetchFormRows<ItemMasterRow>(hname, "item_master_medicine").catch(() => []),
        ]);

        const nextPricingMap: Record<string, number> = {};

        // 1. Load from Item Master Medicine first
        for (const item of itemMasterRows) {
          const rawPrice = Number(
            item.sales_price ??
            item.salesPrice ??
            item.last_purchase_price ??
            item.lastPurchasePrice
          );
          if (Number.isFinite(rawPrice) && rawPrice > 0) {
            const name = normalizeMedicineName(String(item.item_name ?? item.itemName ?? ""));
            const code = normalizeMedicineName(String(item.item_code ?? item.itemCode ?? ""));
            const combo = normalizeMedicineName(String(item.medicine_combination ?? item.medicineCombination ?? ""));
            if (name) nextPricingMap[name] = rawPrice;
            if (code) nextPricingMap[code] = rawPrice;
            if (combo) nextPricingMap[combo] = rawPrice;
          }
        }

        // 2. Overlay / complement from pricing table
        for (const row of pricingRows) {
          const name = normalizeMedicineName(String(row.product_name ?? ""));
          const price = Number(row.selling_price);
          if (name && Number.isFinite(price)) acc[name] = price;
          return acc;
        }, { });
      if (name && Number.isFinite(price) && price > 0) {
        nextPricingMap[name] = price;
      }
    }

        if (isMounted) setPricingMap(nextPricingMap);
  } catch {
    if (isMounted) setPricingMap({});
  }
}
    if (hname) void loadPricing();
return () => { isMounted = false; };
  }, [hname]);

useEffect(() => {
  let isMounted = true;
  async function loadConsultationRecords() {
    setIsLoadingRecords(true);
    setSubmitError(null);
    try {
      const rows = await fetchFormRows<ConsultationRecord>(hname, "doctor_consultation_entry");
      if (isMounted) {
        const sentRecords = rows.filter(
          (r) => (r as ConsultationRecord & { sended?: string }).sended === "Yes"
        );
        setConsultationRecords(sentRecords);
      }
    } catch (error) {
      if (isMounted) setSubmitError(error instanceof Error ? error.message : "Failed to load doctor consultation records.");
    } finally {
      if (isMounted) setIsLoadingRecords(false);
    }
  }
  if (hname) void loadConsultationRecords();
  return () => { isMounted = false; };
}, [hname]);

useEffect(() => {
  let isMounted = true;
  async function loadDispensingBills() {
    setIsLoadingBills(true);
    try {
      const rows = await fetchFormRows<DispensingBillRecord>(hname, "pharmacy_dispensing");
      if (isMounted) setDispensingBills(rows);
    } catch (error) {
      if (isMounted) setSubmitError(error instanceof Error ? error.message : "Failed to load dispensing bills.");
    } finally {
      if (isMounted) setIsLoadingBills(false);
    }
  }
  if (hname) void loadDispensingBills();
  return () => { isMounted = false; };
}, [hname]);

// ─── Medicine row helpers ─────────────────────────────────────────────────

const billingAmount = useMemo(() => {
  const total = medicineRows.reduce((sum, row) => {
    const amount = Number(row.medicineAmount);
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0);
  return total.toFixed(2);
}, [medicineRows]);

const medicineQtyTotals = useMemo(() => {
  return medicineRows.reduce(
    (totals, row) => {
      const prescribed = Number(row.prescribedQty);
      const received = Number(row.receivedQty);
      return {
        prescribed: totals.prescribed + (Number.isFinite(prescribed) ? prescribed : 0),
        received: totals.received + (Number.isFinite(received) ? received : 0),
      };
    },
    { prescribed: 0, received: 0 }
  );
}, [medicineRows]);

useEffect(() => {
  Promise.resolve().then(() => {
    setMedicineRows((currentRows) =>
      currentRows.map((row) => {
        const sellingPrice = pricingMap[normalizeMedicineName(row.medicineName)] ?? 0;
        const receivedQty = Number(row.receivedQty);
        const mapPrice = getMedicinePrice(row.medicineName, pricingMap);
        const currentUnit = Number(row.perUnitPrice) || 0;
        const unitPrice = mapPrice > 0 ? mapPrice : currentUnit;
        const qty = Number(row.receivedQty || row.prescribedQty || 0);
        return {
          ...row,
          perUnitPrice: sellingPrice > 0 ? formatMoney(sellingPrice) : "",
          perUnitPrice: unitPrice > 0 ? formatMoney(unitPrice) : row.perUnitPrice,
          medicineAmount:
            Number.isFinite(receivedQty) && receivedQty > 0 && sellingPrice > 0
              ? formatMoney(sellingPrice * receivedQty)
              qty > 0 && unitPrice > 0
          ? formatMoney(unitPrice * qty)
          : "",
          };
  })
      );
    });
  }, [pricingMap]);

// Auto-update payment status based on billing amount
useEffect(() => {
  const amount = Number(billingAmount);
  const t = window.setTimeout(() => {
    setPaymentStatus(Number.isFinite(amount) && amount > 0 ? "Paid" : "Not Paid");
  }, 0);
  return () => window.clearTimeout(t);
}, [billingAmount]);

const updateMedicineRow = (rowId: number, field: keyof Omit<MedicineRow, "id">, value: string) => {
  setMedicineRows((currentRows) =>
    currentRows.map((row) => {
      if (row.id !== rowId) return row;
      const nextRow = { ...row, [field]: value };
      const sellingPrice = pricingMap[normalizeMedicineName(nextRow.medicineName)] ?? 0;
      const receivedQty = Number(nextRow.receivedQty);
      const mapPrice = getMedicinePrice(nextRow.medicineName, pricingMap);
      const currentUnit = Number(field === "perUnitPrice" ? value : nextRow.perUnitPrice) || 0;
      const unitPrice = field === "perUnitPrice" ? (Number(value) || 0) : (mapPrice > 0 ? mapPrice : currentUnit);
      const qty = Number(nextRow.receivedQty || nextRow.prescribedQty || 0);
      return {
        ...nextRow,
        perUnitPrice: sellingPrice > 0 ? formatMoney(sellingPrice) : "",
        perUnitPrice: unitPrice > 0 ? formatMoney(unitPrice) : nextRow.perUnitPrice,
        medicineAmount:
          Number.isFinite(receivedQty) && receivedQty > 0 && sellingPrice > 0
            ? formatMoney(sellingPrice * receivedQty)
            qty > 0 && unitPrice > 0
        ? formatMoney(unitPrice * qty)
        : "",
        };
})
    );
  };

const addMedicineRow = () => setMedicineRows((rows) => [...rows, createMedicineRow()]);
const removeMedicineRow = (rowId: number) =>
  setMedicineRows((rows) => (rows.length > 1 ? rows.filter((r) => r.id !== rowId) : rows));

// ─── Reset helpers ────────────────────────────────────────────────────────

const resetForm = () => {
  nextRowId.current = 2;
  setSelectedConsultationId(null);
  setTokenNumber("");
  setPatientName("");
  setPaymentStatus(paymentStatusOptions[0]);
  setIsPharmacyOnly(false);
  setPharmacyPatientPhone("");
  setPharmacyPatientDob("");
  setMedicineRows([{ id: 1, medicineName: "", prescribedQty: "", receivedQty: "", perUnitPrice: "", medicineAmount: "" }]);
  setSubmitMessage(null);
  setSubmitError(null);
  setIsSubmitting(false);
};

const resetAddDispense = () => {
  setAddDispensePhone("");
  setAddDispenseName("");
  setAddDispenseDob("");
  setAddDispenseStep("phone");
  setAddDispenseError("");
  setFoundPatient(null);
  setDispenseHistory([]);
};

// ─── Open consultation-based dispensing form ──────────────────────────────

const openDispensingForm = (record: ConsultationRecord) => {
  const nextRows = parsePrescriptionLines(record.prescription_data ?? record.prescription_lines);
  nextRowId.current = 1;
  const hydratedRows = nextRows.map((row) => createMedicineRow(row));
  const hydratedRows = nextRows.map((row) => {
    const mapPrice = getMedicinePrice(row.medicineName, pricingMap);
    const currentUnit = Number(row.perUnitPrice) || 0;
    const unitPrice = mapPrice > 0 ? mapPrice : currentUnit;
    const qty = Number(row.receivedQty || row.prescribedQty || 0);
    return createMedicineRow({
      ...row,
      perUnitPrice: unitPrice > 0 ? formatMoney(unitPrice) : row.perUnitPrice,
      medicineAmount: qty > 0 && unitPrice > 0 ? formatMoney(qty * unitPrice) : row.medicineAmount,
    });
  });
  setSelectedConsultationId(record.id);
  setTokenNumber(record.token_number ?? "");
  setPatientName(record.patient_details ?? "");
  setPaymentStatus(paymentStatusOptions[0]);
  setIsPharmacyOnly(false);
  setPharmacyPatientPhone("");
  setPharmacyPatientDob("");
  setMedicineRows(hydratedRows.length > 0 ? hydratedRows : [createMedicineRow()]);
  setSubmitMessage(null);
  setSubmitError(null);
  setActiveView("form");
};

// ─── Open pharmacy-only dispensing form (from Add Dispense flow) ──────────

const openPharmacyOnlyForm = (
  name: string,
  phone: string,
  dob: string,
  prefillMedicines?: Omit<MedicineRow, "id">[]
) => {
  nextRowId.current = 1;
  const rows = prefillMedicines && prefillMedicines.length > 0
    ? prefillMedicines.map((r) => createMedicineRow(r))
    : [createMedicineRow()];
  setIsPharmacyOnly(true);
  setPatientName(name);
  setPharmacyPatientPhone(phone);
  setPharmacyPatientDob(dob);
  setTokenNumber(""); // will be auto-generated on POST
  setPaymentStatus(paymentStatusOptions[0]);
  setMedicineRows(rows);
  setSelectedConsultationId(null);
  setSubmitMessage(null);
  setSubmitError(null);
  resetAddDispense();
  setActiveView("form");
};

// ─── Add Dispense: phone lookup ───────────────────────────────────────────

const handleAddDispensePhoneSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  setAddDispenseError("");
  const phone = addDispensePhone;
  if (!isValidPhoneNumber(phone)) {
    setAddDispenseError("Please enter a valid mobile number with country code.");
    return;
  }
  setAddDispenseLoading(true);
  try {
    const data = await lookupDispensePatient<PatientRow, DispensingBillRecord>(
      hname,
      phone,
    );
    if (data.exists && data.patient) {
      setFoundPatient(data.patient);
      setDispenseHistory(data.dispensingHistory ?? []);
      setAddDispenseName(normalizeText(data.patient.patient_name));
      setAddDispenseDob(data.patient.dob ? String(data.patient.dob).slice(0, 10) : "");
      setAddDispenseStep("found");
    } else {
      setAddDispenseName("");
      setAddDispenseDob("");
      setAddDispenseStep("new-patient");
    }
  } catch (err: unknown) {
    setAddDispenseError(err instanceof Error ? err.message : "Failed to look up patient.");
  } finally {
    setAddDispenseLoading(false);
  }
};

// ─── Add Dispense: click a history record to pre-fill the form ────────────

const openHistoryRecord = (bill: DispensingBillRecord) => {
  const prefill = parsePrescriptionLines(bill.medicine_lines);
  openPharmacyOnlyForm(
    normalizeText(bill.patient_name ?? foundPatient?.patient_name),
    addDispensePhone,
    addDispenseDob,
    prefill
  );
};

// ─── Submit handlers ──────────────────────────────────────────────────────

const refreshBills = async () => {
  const billsRows = await fetchFormRows<DispensingBillRecord>(hname, "pharmacy_dispensing");
  setDispensingBills(billsRows);
};

/** Standard consultation-based submit */
const handleConsultationSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  if (isSubmitting) return;
  setIsSubmitting(true);
  setSubmitMessage(null);
  setSubmitError(null);
  try {
    await createFormRow(hname, "pharmacy_dispensing", {
      cardTitle: "Pharmacy Dispensing",
      fields: DISPENSING_FIELDS,
      values: {
        tokenNumber,
        patientName,
        paymentStatus,
        billingAmount,
        medicineLines: JSON.stringify(medicineRows),
      },
    });
    await refreshBills();
    resetForm();
    setSubmitMessage("Dispensing record saved successfully.");
    setActiveView("bills");
  } catch (error) {
    setSubmitError(error instanceof Error ? error.message : "Failed to save dispensing record.");
    setIsSubmitting(false);
  }
};

/** Pharmacy-only submit */
const handlePharmacyOnlySubmit = async (event: React.FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  if (isSubmitting) return;
  setIsSubmitting(true);
  setSubmitMessage(null);
  setSubmitError(null);
  try {
    const data = await createDispenseRecord<DispensingBillRecord>(hname, {
      patientName,
      patientPhone: pharmacyPatientPhone,
      patientDob: pharmacyPatientDob,
      paymentStatus,
      billingAmount,
      medicineLines: JSON.stringify(medicineRows),
    });
    // Update the token number display from server response
    if (data.row?.token_number) setTokenNumber(data.row.token_number);
    await refreshBills();
    resetForm();
    setSubmitMessage(`Pharmacy-only record saved. Token: ${data.row?.token_number ?? ""}`);
    setActiveView("bills");
  } catch (error) {
    setSubmitError(error instanceof Error ? error.message : "Failed to save dispense record.");
    setIsSubmitting(false);
  }
};

// The form submit routes to the appropriate handler
const handleSubmit = isPharmacyOnly ? handlePharmacyOnlySubmit : handleConsultationSubmit;

// ─── Render ────────────────────────────────────────────────────────────────

return (
  <PageLayout title="Pharmacy - Pharmacy Dispensing">
    <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">

        {/* ── Header toolbar ─────────────────────────────────────────────── */}
        <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 dark:border-gray-800 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (activeView !== "records") {
                  setActiveView("records");
                } else {
                  router.back();
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-hidden focus:ring-3 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 focus:ring-slate-500/25"
              title="Back"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
              </svg>
              Back
            </button>
            <div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white/90">
                Pharmacy Dispensing
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-gray-400">
                Pick a consultation record, then enter received quantity and medicine amount.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Walk-in (formerly Add Dispense) */}
            <button
              type="button"
              id="btn-add-dispense"
              onClick={() => {
                resetAddDispense();
                setActiveView("add-dispense");
              }}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-hidden focus:ring-3 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 border-slate-300 focus:ring-slate-500/25"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              Walk-in
            </button>

            {/* View Records / Dispense Toggle Button */}
            <button
              type="button"
              onClick={() => {
                if (activeView === "records") {
                  setActiveView("bills");
                } else {
                  setActiveView("records");
                }
              }}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-hidden focus:ring-3 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 border-slate-300 focus:ring-slate-500/25"
            >
              {activeView === "records" ? "Records" : "Dispense"}
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {/* ── Global messages ──────────────────────────────────────────── */}
          {submitMessage ? (
            <div className="mb-4 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-700 dark:border-brand-900/40 dark:bg-brand-950/40 dark:text-brand-200">
              {submitMessage}
            </div>
          ) : null}
          {submitError ? (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200">
              {submitError}
            </div>
          ) : null}

          {/* ════════════════════════════════════════════════════════════════
                VIEW: Add Dispense — Step panel
            ════════════════════════════════════════════════════════════════ */}
          {activeView === "add-dispense" ? (
            <div className="mx-auto max-w-lg">
              {/* Step indicator */}
              <div className="mb-6">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-white">1</span>
                  <span className="text-sm font-semibold text-slate-700 dark:text-white/90">Customer Lookup</span>
                  {addDispenseStep !== "phone" && (
                    <>
                      <div className="h-px flex-1 bg-brand-400" />
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-white">2</span>
                      <span className="text-sm font-semibold text-slate-700 dark:text-white/90">
                        {addDispenseStep === "found" ? "Patient Found" : "New Customer"}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6 dark:border-gray-700 dark:bg-gray-800/40">
                {/* Error banner */}
                {addDispenseError ? (
                  <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200">
                    {addDispenseError}
                  </div>
                ) : null}

                {/* ── Step: phone lookup ───────────────────────────────── */}
                {addDispenseStep === "phone" && (
                  <form onSubmit={handleAddDispensePhoneSubmit} className="space-y-5">
                    <div>
                      <label className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-gray-200">
                        Customer Mobile Number <span className="text-red-500">*</span>
                      </label>
                      <p className="mb-3 text-xs text-slate-400 dark:text-gray-500">
                        Enter the customer&apos;s 10-digit mobile number to check if they are an existing patient.
                      </p>
                      <PhoneInputField
                        id="add-dispense-phone"
                        value={addDispensePhone}
                        onChange={setAddDispensePhone}
                        required
                        placeholder="e.g. +1 234 567 8900"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4 dark:border-gray-700">
                      <button
                        type="button"
                        onClick={() => setActiveView("records")}
                        className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={addDispenseLoading || !isValidPhoneNumber(addDispensePhone)}
                        className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {addDispenseLoading ? "Searching…" : "Search Customer"}
                      </button>
                    </div>
                  </form>
                )}

                {/* ── Step: new patient form ───────────────────────────── */}
                {addDispenseStep === "new-patient" && (
                  <div className="space-y-5">
                    <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-300">
                      <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126z" />
                      </svg>
                      <span>No patient found for <strong>{addDispensePhone}</strong>. Please enter their details below.</span>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                          Patient Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          id="new-patient-name"
                          type="text"
                          required
                          value={addDispenseName}
                          onChange={(e) => setAddDispenseName(e.target.value)}
                          placeholder="Full name"
                          className="h-11 w-full rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-700 focus:border-brand-400 focus:outline-hidden focus:ring-3 focus:ring-brand-400/20 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                          Date of Birth
                        </label>
                        <input
                          id="new-patient-dob"
                          type="date"
                          value={addDispenseDob}
                          onChange={(e) => setAddDispenseDob(e.target.value)}
                          className="h-11 w-full rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-700 focus:border-brand-400 focus:outline-hidden focus:ring-3 focus:ring-brand-400/20 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                          Mobile Number
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={addDispensePhone}
                          className="h-11 w-full rounded-lg border border-slate-200 bg-slate-100 px-4 text-sm text-slate-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-gray-700">
                      <button
                        type="button"
                        onClick={() => setAddDispenseStep("phone")}
                        className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                      >
                        ← Back
                      </button>
                      <button
                        type="button"
                        disabled={!addDispenseName.trim()}
                        onClick={() => {
                          if (!addDispenseName.trim()) {
                            setAddDispenseError("Patient name is required.");
                            return;
                          }
                          openPharmacyOnlyForm(
                            addDispenseName.trim(),
                            addDispensePhone,
                            addDispenseDob
                          );
                        }}
                        className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Proceed to Dispensing →
                      </button>
                    </div>
                  </div>
                )}

                {/* ── Step: patient found ──────────────────────────────── */}
                {addDispenseStep === "found" && foundPatient && (
                  <div className="space-y-5">
                    {/* Patient card */}
                    <div className="flex items-start gap-4 rounded-xl border border-brand-200 bg-brand-50 p-4 dark:border-brand-800/40 dark:bg-brand-950/30">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">
                        {(foundPatient.patient_name ?? "P").charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-brand-800 dark:text-brand-200">
                          {foundPatient.patient_name ?? "—"}
                        </p>
                        <p className="text-sm text-brand-600 dark:text-brand-400">
                          📱 {addDispensePhone}
                          {foundPatient.dob ? ` · DOB: ${formatDate(String(foundPatient.dob))}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold text-slate-700 dark:text-white/90">
                        Past Pharmacy Records
                      </h4>
                      <button
                        type="button"
                        onClick={() => openPharmacyOnlyForm(
                          normalizeText(foundPatient.patient_name),
                          addDispensePhone,
                          addDispenseDob
                        )}
                        className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-medium text-white transition hover:bg-brand-600"
                      >
                        + New Dispense
                      </button>
                    </div>

                    {dispenseHistory.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500 dark:border-gray-700 dark:bg-gray-950/40 dark:text-gray-400">
                        No past pharmacy records found. Click &quot;New Dispense&quot; to create the first one.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                        <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-gray-800">
                          <thead className="bg-slate-50 dark:bg-gray-800/60 font-semibold uppercase tracking-wider text-slate-600 dark:text-gray-300">
                            <tr>
                              <th className="px-2.5 py-2">Token</th>
                              <th className="px-2.5 py-2">Date</th>
                              <th className="px-2.5 py-2">Status</th>
                              <th className="px-2.5 py-2">Amount</th>
                              <th className="px-2.5 py-2">Type</th>
                              <th className="px-2.5 py-2 text-right" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-gray-800">
                            {dispenseHistory.map((bill) => (
                              <tr
                                key={bill.id}
                                className="cursor-pointer transition hover:bg-brand-50/60 dark:hover:bg-brand-900/10"
                                onClick={() => openHistoryRecord(bill)}
                              >
                                <td className="px-2.5 py-2 font-mono text-slate-600 dark:text-gray-300">
                                  {bill.token_number || "—"}
                                </td>
                                <td className="px-2.5 py-2 text-slate-600 dark:text-gray-300">
                                  <FormattedDateTime value={bill.created_at} mode="datetime" multiline />
                                </td>
                                <td className="px-2.5 py-2 text-slate-600 dark:text-gray-300">
                                  {bill.payment_status || "—"}
                                </td>
                                <td className="px-2.5 py-2 font-medium text-slate-700 dark:text-gray-300">
                                  {bill.billing_amount != null ? `Rs. ${bill.billing_amount}` : "—"}
                                </td>
                                <td className="px-2.5 py-2 text-slate-600 dark:text-gray-300">
                                  {bill.pharmacy_only === "Yes" ? "Pharmacy Only" : "Consultation"}
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  <span className="font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400">
                                    Use →
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="border-t border-slate-200 pt-4 dark:border-gray-700">
                      <button
                        type="button"
                        onClick={() => setAddDispenseStep("phone")}
                        className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                      >
                        ← Search Again
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* ════════════════════════════════════════════════════════════════
                 VIEW: Dispensing Form (shared for consultation & pharmacy-only)
             ════════════════════════════════════════════════════════════════ */}
          {activeView === "form" ? (
            <form onSubmit={handleSubmit} className="space-y-8">
              {/* Pharmacy-Only badge */}
              {isPharmacyOnly && (
                <div className="flex items-center gap-2.5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 dark:border-brand-800/40 dark:bg-brand-950/30">
                  <svg className="h-4 w-4 text-brand-600 dark:text-brand-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="text-sm font-medium text-brand-700 dark:text-brand-300">
                    Pharmacy Only — This record will be tagged as Pharmacy Only in the patient&apos;s history.
                  </span>
                </div>
              )}

              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                    Token Number
                  </label>
                  <input
                    type="text"
                    value={isPharmacyOnly ? (tokenNumber || "Auto-generated") : tokenNumber}
                    readOnly
                    className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-700 shadow-theme-xs dark:border-gray-700 dark:bg-gray-800/60 dark:text-white/90"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                    Patient Name
                  </label>
                  {isPharmacyOnly ? (
                    <input
                      type="text"
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      placeholder="Patient name"
                      className="h-11 w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-700 shadow-theme-xs focus:border-brand-400 focus:outline-hidden focus:ring-3 focus:ring-brand-400/20 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
                    />
                  ) : (
                    <input
                      type="text"
                      value={patientName}
                      readOnly
                      placeholder="Select a patient from records"
                      className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-700 shadow-theme-xs dark:border-gray-700 dark:bg-gray-800/60 dark:text-white/90"
                    />
                  )}
                </div>

                {isPharmacyOnly ? (
                  <>
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                        Mobile
                      </label>
                      <input
                        type="text"
                        value={pharmacyPatientPhone}
                        readOnly
                        className="h-11 w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-sm text-slate-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                        DOB
                      </label>
                      <input
                        type="text"
                        value={pharmacyPatientDob ? formatDate(pharmacyPatientDob) : "—"}
                        readOnly
                        className="h-11 w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-sm text-slate-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                        Billing Amount
                      </label>
                      <div className="flex items-center rounded-lg border border-slate-300 bg-transparent shadow-theme-xs focus-within:border-brand-300 focus-within:ring-3 focus-within:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900">
                        <span className="px-4 text-sm text-slate-500 dark:text-gray-400">Rs.</span>
                        <input
                          type="number"
                          value={billingAmount}
                          readOnly
                          className="h-11 w-full rounded-r-lg border-0 bg-transparent px-0 py-2.5 text-sm text-slate-700 focus:outline-hidden dark:text-white/90"
                        />
                      </div>
                    </div>

                  </>
                )}
              </div>

              {/* Billing amount + payment status for pharmacy-only (second row) */}
              {isPharmacyOnly && (
                <div className="grid gap-5 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                      Billing Amount (auto-calculated)
                    </label>
                    <div className="flex items-center rounded-lg border border-slate-300 bg-transparent shadow-theme-xs dark:border-gray-700 dark:bg-gray-900">
                      <span className="px-4 text-sm text-slate-500 dark:text-gray-400">Rs.</span>
                      <input
                        type="number"
                        value={billingAmount}
                        readOnly
                        className="h-11 w-full rounded-r-lg border-0 bg-transparent px-0 py-2.5 text-sm text-slate-700 focus:outline-hidden dark:text-white/90"
                      />
                    </div>
                  </div>

                </div>
              )}

              {/* Medicine table */}
              <section className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-gray-800 dark:bg-gray-950/40">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white/90">
                      Medicine List
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-gray-400">
                      {isPharmacyOnly
                        ? "Enter medicines manually. Amounts are auto-calculated from pricing."
                        : "Medicine name and prescribed quantity come from Doctor Consultation."}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMedicineModalOpen(true);
                        void loadItemMasterMedicines();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                      </svg>
                      ADD Medicine
                    </button>
                    <button
                      type="button"
                      onClick={addMedicineRow}
                      className="rounded-lg px-4 py-2.5 text-sm font-medium text-white transition focus:outline-hidden focus:ring-3 bg-brand-500 hover:bg-brand-600 focus:ring-brand-500/25"
                    >
                      Add Row
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-gray-800">
                    <thead className="bg-slate-50 dark:bg-gray-800/60 font-semibold uppercase tracking-wider text-slate-600 dark:text-gray-300">
                      <tr>
                        <th className="px-2.5 py-2">Medicine Name</th>
                        <th className="px-2.5 py-2">Prescribed Qty</th>
                        <th className="px-2.5 py-2">Received Qty</th>
                        <th className="px-2.5 py-2">Per Unit Price</th>
                        <th className="px-2.5 py-2">Medicine Amount</th>
                        <th className="w-16 px-2.5 py-2 text-right" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-gray-800">
                      {medicineRows.map((row, index) => (
                        <tr key={row.id}>
                          <td className="px-2.5 py-1.5">
                            <input
                              type="text"
                              value={row.medicineName}
                              readOnly={!isPharmacyOnly && row.medicineName.trim().length > 0}
                              onChange={(e) => updateMedicineRow(row.id, "medicineName", e.target.value)}
                              placeholder={`Medicine ${index + 1}`}
                              className={`h-8 w-full rounded-lg border px-2.5 text-xs dark:border-gray-700 dark:text-white/90 ${!isPharmacyOnly && row.medicineName.trim().length > 0
                                ? "border-slate-300 bg-slate-50 text-slate-700 dark:bg-gray-800/60"
                                : "border-slate-300 bg-transparent text-slate-700 focus:border-brand-300 focus:outline-hidden"
                                }`}
                            />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <input
                              type="number"
                              min="0"
                              value={row.prescribedQty}
                              readOnly={!isPharmacyOnly && row.prescribedQty.trim().length > 0}
                              onChange={(e) => updateMedicineRow(row.id, "prescribedQty", e.target.value)}
                              className={`h-8 w-full rounded-lg border px-2.5 text-xs dark:border-gray-700 dark:text-white/90 ${!isPharmacyOnly && row.prescribedQty.trim().length > 0
                                ? "border-slate-300 bg-slate-50 text-slate-700 dark:bg-gray-800/60"
                                : "border-slate-300 bg-transparent text-slate-700 focus:border-brand-300 focus:outline-hidden"
                                }`}
                            />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <input
                              type="number"
                              min="0"
                              value={row.receivedQty}
                              onChange={(e) => updateMedicineRow(row.id, "receivedQty", e.target.value)}
                              className="h-8 w-full rounded-lg border border-slate-300 bg-transparent px-2.5 text-xs text-slate-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:text-white/90"
                            />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <input
                              type="text"
                              readOnly
                              value={row.perUnitPrice ? `Rs. ${row.perUnitPrice}` : ""}
                              placeholder="—"
                              className="h-8 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs text-slate-700 dark:border-gray-700 dark:bg-gray-800/60 dark:text-white/90"
                            />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.medicineAmount}
                              readOnly
                              className="h-8 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 dark:border-gray-700 dark:bg-gray-800/60 dark:text-white/90"
                            />
                          </td>

                          <td className="px-2.5 py-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => removeMedicineRow(row.id)}
                              className="h-8 shrink-0 rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                              disabled={medicineRows.length === 1}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 dark:border-gray-800">
                <p className="text-sm text-slate-500 dark:text-gray-400">
                  Prescribed Qty: {medicineQtyTotals.prescribed} | Received Qty: {medicineQtyTotals.received}
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                  >
                    Reset
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || (isPharmacyOnly ? !patientName.trim() : (!tokenNumber || !patientName))}
                    className="rounded-lg px-5 py-2.5 text-sm font-medium text-white transition focus:outline-hidden focus:ring-3 disabled:cursor-not-allowed disabled:opacity-60 bg-brand-500 hover:bg-brand-600 focus:ring-brand-500/25"
                  >
                    {isSubmitting ? "Saving..." : (isPharmacyOnly ? "Save & Tag Pharmacy Only" : "Save Dispensing")}
                  </button>
                </div>
              </div>
            </form>
          ) : null}

          {/* ════════════════════════════════════════════════════════════════
                VIEW: Bills / View Records
            ════════════════════════════════════════════════════════════════ */}
          {activeView === "bills" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white/90">
                  Dispensed Bills &amp; History
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {/* Date filter */}
                  <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 dark:border-gray-700 dark:bg-gray-900">
                    <svg className="h-3.5 w-3.5 text-slate-400 dark:text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    <input
                      type="date"
                      value={billsDateFilter}
                      onChange={(e) => setBillsDateFilter(e.target.value)}
                      className="text-xs text-slate-700 bg-transparent border-0 focus:outline-none dark:text-gray-300"
                    />
                    {billsDateFilter && (
                      <button
                        type="button"
                        onClick={() => setBillsDateFilter("")}
                        className="text-slate-400 hover:text-slate-600 dark:text-gray-500 dark:hover:text-gray-300"
                        title="Clear date filter"
                      >
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshBills()}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                  >
                    Refresh
                  </button>
                </div>
              </div>
              {isLoadingBills ? (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-gray-400">Loading bills...</p>
              ) : (() => {
                const filteredBills = billsDateFilter
                  ? dispensingBills.filter((bill) => {
                    if (!bill.created_at) return false;
                    return new Date(bill.created_at).toISOString().slice(0, 10) === billsDateFilter;
                  })
                  : dispensingBills;
                return filteredBills.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500 dark:text-gray-400">
                    {billsDateFilter ? `No records found for ${formatDate(billsDateFilter + "T00:00:00")}.` : "No dispensing records found."}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-gray-800">
                      <thead className="bg-slate-50 dark:bg-gray-800/60 font-semibold uppercase tracking-wider text-slate-600 dark:text-gray-300">
                        <tr>
                          <th className="px-2.5 py-2">Token</th>
                          <th className="px-2.5 py-2">Patient Name</th>
                          <th className="px-2.5 py-2">Mobile</th>
                          <th className="px-2.5 py-2">Type</th>
                          <th className="px-2.5 py-2">Billing Amount</th>

                          <th className="px-2.5 py-2">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-gray-800">
                        {filteredBills.map((bill) => (
                          <tr
                            key={bill.id}
                            onClick={() => setSelectedBill(bill)}
                            className="cursor-pointer transition hover:bg-brand-50/60 dark:hover:bg-brand-900/10"
                          >
                            <td className="px-2.5 py-2 font-medium text-slate-900 dark:text-white/90">{bill.token_number || "—"}</td>
                            <td className="px-2.5 py-2 text-slate-700 dark:text-gray-300">{bill.patient_name || "—"}</td>
                            <td className="px-2.5 py-2 text-slate-700 dark:text-gray-300">{bill.patient_phone || "—"}</td>
                            <td className="px-2.5 py-2 text-slate-700 dark:text-gray-300">
                              {bill.pharmacy_only === "1" || bill.pharmacy_only === "true" ? "Pharmacy Only" : "Consultation"}
                            </td>
                            <td className="px-2.5 py-2 font-medium text-slate-700 dark:text-gray-300">
                              Rs. {bill.billing_amount ? Number(bill.billing_amount).toFixed(2) : "0.00"}
                            </td>

                            <td className="px-2.5 py-2 text-slate-500 dark:text-gray-400">{formatDate(bill.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>
          ) : null}

          {/* ════════════════════════════════════════════════════════════════
                VIEW: Consultation Records list
            ════════════════════════════════════════════════════════════════ */}
          {activeView === "records" ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white/90">
                  Consultation Records Pending Dispensing
                </h3>
              </div>
              {isLoadingRecords ? (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-gray-400">Loading consultation records...</p>
              ) : consultationRecords.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500 dark:border-gray-700 dark:bg-gray-950/40 dark:text-gray-400">
                  No doctor consultation records saved yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-gray-800">
                    <thead className="bg-slate-50 dark:bg-gray-800/60 font-semibold uppercase tracking-wider text-slate-600 dark:text-gray-300">
                      <tr>
                        <th className="px-2.5 py-2">Token Number</th>
                        <th className="px-2.5 py-2">Patient Details</th>
                        <th className="px-2.5 py-2">Type</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-gray-800">
                      {consultationRecords
                        .filter((record) => !dispensingBills.some((b) => b.token_number === record.token_number))
                        .map((record) => (
                          <tr
                            key={record.id}
                            onClick={() => openDispensingForm(record)}
                            className={`cursor-pointer transition hover:bg-brand-50/60 dark:hover:bg-brand-500/10 ${selectedConsultationId === record.id ? "bg-brand-50 dark:bg-brand-500/10" : ""
                              }`}
                          >
                            <td className="px-2.5 py-2 text-slate-700 dark:text-gray-300">
                              {record.token_number || "—"}
                            </td>
                            <td className="px-2.5 py-2 text-slate-700 dark:text-gray-300">
                              {record.patient_details || "—"}
                            </td>
                            <td className="px-2.5 py-2 text-slate-700 dark:text-gray-300">
                              {record.patient_type === "walk-in" ? "OP" : (record.patient_type || "OP").toUpperCase()}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}

        </div>
      </div>
    </div>

    {/* ── Patient Detail Modal ──────────────────────────────────────────────── */}
    {selectedBill && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
        onClick={() => setSelectedBill(null)}
      >
        <div
          className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-gray-900"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between border-b border-gray-200 px-6 py-5 dark:border-gray-800">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-100 dark:bg-brand-900/40">
                <svg className="h-5 w-5 text-brand-600 dark:text-brand-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  {selectedBill.patient_name || "Patient Details"}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">Token: {selectedBill.token_number || "—"}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedBill(null)}
              className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-300 transition"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Modal Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Info grid */}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {[
                { label: "Patient ID", value: selectedBill.patient_id || "—" },
                { label: "Patient Name", value: selectedBill.patient_name || "—" },
                { label: "Mobile", value: selectedBill.patient_phone || "—" },
                { label: "Token Number", value: selectedBill.token_number || "—" },
                { label: "Billing Amount", value: selectedBill.billing_amount != null ? `Rs. ${Number(selectedBill.billing_amount).toFixed(2)}` : "Rs. 0.00" },
                { label: "Payment Status", value: selectedBill.payment_status || "Pending" },
                { label: "Date", value: formatDate(selectedBill.created_at) },
                { label: "Type", value: (selectedBill.pharmacy_only === "1" || selectedBill.pharmacy_only === "true") ? "Pharmacy Only" : "Consultation" },
              ].map(({ label, value }) => (
                <div key={label} className="rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                  <p className="mb-1 text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">{value}</p>
                </div>
              ))}
            </div>

            {/* Medicine list */}
            {(() => {
              let lines: MedicineRow[] = [];
              try {
                const parsed = selectedBill.medicine_lines ? JSON.parse(selectedBill.medicine_lines) : [];
                if (Array.isArray(parsed)) lines = parsed;
              } catch { lines = []; }
              return lines.length > 0 ? (
                <div>
                  <h4 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">Medicines Dispensed</h4>
                  <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                    <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                      <thead className="bg-gray-50 dark:bg-gray-800/60 font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                        <tr>
                          <th className="px-2.5 py-2 text-left">#</th>
                          <th className="px-2.5 py-2 text-left">Medicine Name</th>
                          <th className="px-2.5 py-2 text-left">Prescribed</th>
                          <th className="px-2.5 py-2 text-left">Received</th>
                          <th className="px-2.5 py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                        {lines.map((line, idx) => (
                          <tr key={idx} className="hover:bg-gray-50/50 dark:hover:bg-gray-800/30">
                            <td className="px-2.5 py-1.5 text-gray-500 dark:text-gray-400">{idx + 1}</td>
                            <td className="px-2.5 py-1.5 font-medium text-gray-900 dark:text-white">{line.medicineName || "—"}</td>
                            <td className="px-2.5 py-1.5 text-gray-600 dark:text-gray-300">{line.prescribedQty || "—"}</td>
                            <td className="px-2.5 py-1.5 text-gray-600 dark:text-gray-300">{line.receivedQty || "—"}</td>
                            <td className="px-2.5 py-1.5 text-right font-medium text-gray-900 dark:text-white">
                              {line.medicineAmount ? `Rs. ${line.medicineAmount}` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null;
            })()}
          </div>

          {/* Modal Footer */}
          <div className="flex justify-end border-t border-gray-200 px-6 py-4 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setSelectedBill(null)}
              className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Select Medicines Modal Overlay */}
    <MedicinePickerModal
      isOpen={isMedicineModalOpen}
      onClose={() => setIsMedicineModalOpen(false)}
      medicineSearchQuery={medicineSearchQuery}
      onSearchChange={(val) => {
        setMedicineSearchQuery(val);
        setModalCurrentPage(1);
      }}
      itemMasterError={itemMasterError}
      isLoadingItemMaster={isLoadingItemMaster}
      currentModalMedicines={currentModalMedicines}
      filteredCount={filteredItemMasterMedicines.length}
      modalCurrentPage={modalCurrentPage}
      modalItemsPerPage={modalItemsPerPage}
      modalTotalPages={modalTotalPages}
      onPageChange={setModalCurrentPage}
      selectedMedicineIds={selectedMedicineIds}
      onToggleMedicineSelection={toggleMedicineSelection}
      onToggleAllSelections={toggleAllMedicineSelections}
      onAddSelected={handleAddSelectedMedicines}
    />
  </PageLayout>
);
}

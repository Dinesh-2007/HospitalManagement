"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { PageLayout } from "../../../components/page-layout";
import { FormattedDateTime } from "../../../components/ui/formatted-date-time";
import { PhoneInputField } from "../../../components/ui/phone-input";
import { useHospitalCurrency } from "../../../components/context/HospitalCurrencyContext";
import { useHospitalTimezone } from "../../../components/context/HospitalTimezoneContext";
import { isValidPhoneNumber } from "libphonenumber-js";
import {
  createDispenseRecord,
  createPharmacyReturnApi,
  fetchActivePricing,
  fetchFormRows,
  fetchInventoryFefo,
  lookupDispensePatient,
  type ActivePricingResponse,
  type FefoSnapshotResponse,
} from "@/lib/api";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { MedicinePickerModal } from "./_components/medicine-picker-modal";
import {
  computeMedicineLineFinancials,
  type ConsultationRecord,
  type DispensingBillRecord,
  formatDate,
  formatMoney,
  type ItemMasterMedicine,
  type ItemMasterRow,
  type MedicineRow,
  normalizeText,
  parsePrescriptionLines,
  type PatientRow,
  paymentStatusOptions,
  resolveActivePriceEntry,
} from "./utils";

const PHARMACY_TOPICS = ["consultations", "pharmacy", "billing"] as const;

export default function PharmacyDispensingPage() {
  const router = useRouter();
  const params = useParams();
  const hname = params?.Hname as string;

  const { formatCurrency, currencySymbol } = useHospitalCurrency();
  const { todayDate } = useHospitalTimezone();

  const [activeView, setActiveView] = useState<
    "records" | "form" | "bills" | "add-dispense" | "dispense-history"
  >("records");

  // Data
  const [consultationRecords, setConsultationRecords] = useState<ConsultationRecord[]>([]);
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);
  const [dispensingBills, setDispensingBills] = useState<DispensingBillRecord[]>([]);
  const [isLoadingBills, setIsLoadingBills] = useState(true);

  const [activePricing, setActivePricing] = useState<ActivePricingResponse | null>(null);
  const [fefoSnap, setFefoSnap] = useState<FefoSnapshotResponse | null>(null);
  const [itemMasterMedicines, setItemMasterMedicines] = useState<ItemMasterMedicine[]>([]);
  const [isLoadingItemMaster, setIsLoadingItemMaster] = useState(false);
  const [itemMasterError, setItemMasterError] = useState<string | null>(null);

  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form fields
  const [selectedConsultationId, setSelectedConsultationId] = useState<number | null>(null);
  const [tokenNumber, setTokenNumber] = useState("");
  const [patientName, setPatientName] = useState("");
  const [paymentStatus, setPaymentStatus] = useState(paymentStatusOptions[0]);
  const [isPharmacyOnly, setIsPharmacyOnly] = useState(false);
  const [pharmacyPatientPhone, setPharmacyPatientPhone] = useState("");
  const [pharmacyPatientDob, setPharmacyPatientDob] = useState("");

  const nextRowId = useRef(2);
  const createMedicineRow = useCallback(
    (overrides?: Partial<Omit<MedicineRow, "id">>): MedicineRow => ({
      id: nextRowId.current++,
      itemCode: "",
      medicineName: "",
      genericName: "",
      manufacturer: "",
      strength: "",
      saleUom: "",
      batchId: null,
      batchNo: "",
      expiryDate: "",
      prescribedQty: "",
      receivedQty: "",
      perUnitPrice: "",
      taxPercent: 0,
      taxAmount: 0,
      taxInclusive: true,
      lineSubtotal: 0,
      medicineAmount: "",
      substitutedFrom: "",
      isFromPrescription: false,
      ...overrides,
    }),
    [],
  );

  const [medicineRows, setMedicineRows] = useState<MedicineRow[]>(() => [
    {
      id: 1,
      itemCode: "",
      medicineName: "",
      genericName: "",
      manufacturer: "",
      strength: "",
      saleUom: "",
      batchId: null,
      batchNo: "",
      expiryDate: "",
      prescribedQty: "",
      receivedQty: "",
      perUnitPrice: "",
      taxPercent: 0,
      taxAmount: 0,
      taxInclusive: true,
      lineSubtotal: 0,
      medicineAmount: "",
      substitutedFrom: "",
      isFromPrescription: false,
    },
  ]);

  // Add Dispense state
  const [addDispensePhone, setAddDispensePhone] = useState("");
  const [addDispenseName, setAddDispenseName] = useState("");
  const [addDispenseDob, setAddDispenseDob] = useState("");
  const [addDispenseStep, setAddDispenseStep] = useState<"phone" | "new-patient" | "found">("phone");
  const [addDispenseLoading, setAddDispenseLoading] = useState(false);
  const [addDispenseError, setAddDispenseError] = useState("");
  const [foundPatient, setFoundPatient] = useState<PatientRow | null>(null);
  const [dispenseHistory, setDispenseHistory] = useState<DispensingBillRecord[]>([]);
  const [selectedBill, setSelectedBill] = useState<DispensingBillRecord | null>(null);

  // Return modal state inside selectedBill
  const [isReturnMode, setIsReturnMode] = useState(false);
  const [returnQuantities, setReturnQuantities] = useState<Record<number, string>>({});
  const [returnReason, setReturnReason] = useState("");
  const [isProcessingReturn, setIsProcessingReturn] = useState(false);

  // Bills date filter
  const [billsDateFilter, setBillsDateFilter] = useState<string>(() => todayDate);

  // Medicine picker modal
  const [isMedicineModalOpen, setIsMedicineModalOpen] = useState(false);
  const [medicineSearchQuery, setMedicineSearchQuery] = useState("");
  const [selectedMedicineIds, setSelectedMedicineIds] = useState<Set<string>>(new Set());
  const [modalCurrentPage, setModalCurrentPage] = useState(1);
  const modalItemsPerPage = 10;

  const hydrateCatalogFromRows = useCallback(
    (
      rows: ItemMasterRow[],
      snap: FefoSnapshotResponse | null,
      pricing: ActivePricingResponse | null,
    ): ItemMasterMedicine[] => {
      const codesWithBatches = new Set(
        (snap?.codesWithBatches ?? []).map((c) => c.toLowerCase()),
      );

      return rows
        .filter((row) => String(row.status ?? "Active").trim().toLowerCase() !== "inactive")
        .map((row, index): ItemMasterMedicine | null => {
          const code = String(row.item_code ?? row.itemCode ?? "").trim();
          const name = String(row.item_name ?? row.itemName ?? "").trim();
          if (!name) return null;
          const codeKey = code.toLowerCase();
          const priceEntry = pricing
            ? resolveActivePriceEntry(code, name, pricing.byCode, pricing.byName)
            : null;
          const legacyPrice = Number(row.sales_price ?? row.salesPrice ?? 0);
          const resolvedPrice =
            priceEntry?.sellingPrice ??
            (Number.isFinite(legacyPrice) && legacyPrice > 0 ? legacyPrice : 0);

          const stock =
            codeKey && codesWithBatches.has(codeKey)
              ? (snap?.stockByCode?.[codeKey] ?? 0)
              : Number(row.current_stock ?? row.currentStock ?? 0) || 0;

          return {
            id: String((row.id ?? code) || `medicine-${index}`),
            code,
            name,
            genericName: String(
              row.generic_name ??
                row.genericName ??
                row.medicine_combination ??
                row.medicineCombination ??
                "",
            ).trim(),
            manufacturer: String(row.manufacturer ?? "").trim(),
            type: String(
              row.dosage_form ??
                row.dosageForm ??
                row.item_category ??
                row.itemCategory ??
                "",
            ).trim(),
            strength: String(row.strength ?? row.item_strength ?? "").trim(),
            uom: String(
              row.sale_uom ?? row.saleUom ?? row.purchase_uom ?? row.purchaseUom ?? "",
            ).trim(),
            stock,
            taxPercent:
              priceEntry?.taxPercent ??
              (Number(row.tax_percent ?? row.taxPercent ?? 0) || 0),
            price: resolvedPrice,
          };
        })
        .filter((m): m is ItemMasterMedicine => m !== null);
    },
    [],
  );

  const loadAllSupportingData = useCallback(async () => {
    if (!hname) return;
    setIsLoadingItemMaster(true);
    setItemMasterError(null);
    try {
      const [pricingData, fefoData, itemRows] = await Promise.all([
        fetchActivePricing(hname).catch(() => null),
        fetchInventoryFefo(hname).catch(() => null),
        fetchFormRows<ItemMasterRow>(hname, "item_master_medicine", { limit: 500 }).catch(
          () => [],
        ),
      ]);
      setActivePricing(pricingData);
      setFefoSnap(fefoData);
      setItemMasterMedicines(hydrateCatalogFromRows(itemRows, fefoData, pricingData));
    } catch (err) {
      setItemMasterError(
        err instanceof Error ? err.message : "Failed to load catalog data.",
      );
    } finally {
      setIsLoadingItemMaster(false);
    }
  }, [hname, hydrateCatalogFromRows]);

  useEffect(() => {
    if (!hname) return;
    const t = window.setTimeout(() => {
      void loadAllSupportingData();
    }, 0);
    return () => window.clearTimeout(t);
  }, [hname, loadAllSupportingData]);

  useEffect(() => {
    if (!hname) return;
    let isMounted = true;
    const t = window.setTimeout(async () => {
      setIsLoadingRecords(true);
      setIsLoadingBills(true);
      setSubmitError(null);
      try {
        const [recRows, billRows] = await Promise.all([
          fetchFormRows<ConsultationRecord>(hname, "doctor_consultation_entry"),
          fetchFormRows<DispensingBillRecord>(hname, "pharmacy_dispensing"),
        ]);
        if (!isMounted) return;
        setConsultationRecords(
          recRows.filter(
            (r) => (r as ConsultationRecord & { sended?: string }).sended === "Yes",
          ),
        );
        setDispensingBills(billRows);
      } catch (error) {
        if (isMounted) {
          setSubmitError(
            error instanceof Error
              ? error.message
              : "Failed to load pharmacy records.",
          );
        }
      } finally {
        if (isMounted) {
          setIsLoadingRecords(false);
          setIsLoadingBills(false);
        }
      }
    }, 0);

    return () => {
      isMounted = false;
      window.clearTimeout(t);
    };
  }, [hname]);

  const refreshPharmacyLive = useCallback(async () => {
    if (!hname) return;
    try {
      const [recRows, billRows, pricingData, fefoData] = await Promise.all([
        fetchFormRows<ConsultationRecord>(hname, "doctor_consultation_entry"),
        fetchFormRows<DispensingBillRecord>(hname, "pharmacy_dispensing"),
        fetchActivePricing(hname).catch(() => null),
        fetchInventoryFefo(hname).catch(() => null),
      ]);
      setConsultationRecords(
        recRows.filter(
          (r) => (r as ConsultationRecord & { sended?: string }).sended === "Yes",
        ),
      );
      setDispensingBills(billRows);
      if (pricingData) setActivePricing(pricingData);
      if (fefoData) setFefoSnap(fefoData);
    } catch {
      // Keep current table state if silent background refresh fails
    }
  }, [hname]);

  useLiveRefresh(hname, PHARMACY_TOPICS, refreshPharmacyLive, {
    paused: activeView === "form" || Boolean(selectedBill),
  });

  // Enriches a row with matching Item Master metadata, active price, and FEFO batch
  const enrichMedicineRow = useCallback(
    (
      base: Omit<MedicineRow, "id">,
      options?: { preserveBatch?: boolean },
    ): Omit<MedicineRow, "id"> => {
      const codeQuery = base.itemCode.trim().toLowerCase();
      const nameQuery = base.medicineName.trim().toLowerCase();
      const genericQuery = base.genericName.trim().toLowerCase();

      let matchedItem: ItemMasterMedicine | null = null;
      if (codeQuery) {
        matchedItem =
          itemMasterMedicines.find((m) => m.code.toLowerCase() === codeQuery) ??
          null;
      }
      if (!matchedItem && nameQuery) {
        matchedItem =
          itemMasterMedicines.find((m) => m.name.toLowerCase() === nameQuery) ??
          null;
      }
      if (!matchedItem && (genericQuery || nameQuery)) {
        const lookupGeneric = genericQuery || nameQuery;
        const genericCandidates = itemMasterMedicines
          .filter((m) => m.genericName.trim().toLowerCase() === lookupGeneric)
          .sort((a, b) => b.stock - a.stock || a.name.localeCompare(b.name));
        matchedItem = genericCandidates[0] ?? null;
      }

      const itemCode = base.itemCode || matchedItem?.code || "";
      const codeKey = itemCode.toLowerCase();
      const medicineName = base.medicineName || matchedItem?.name || "";
      const genericName = base.genericName || matchedItem?.genericName || "";
      const manufacturer = base.manufacturer || matchedItem?.manufacturer || "";
      const strength = base.strength || matchedItem?.strength || "";
      const saleUom = base.saleUom || matchedItem?.uom || "";

      const batches = codeKey ? (fefoSnap?.batchesByCode?.[codeKey] ?? []) : [];
      let batchId = base.batchId;
      let batchNo = base.batchNo;
      let expiryDate = base.expiryDate;

      if (!options?.preserveBatch && batches.length > 0) {
        const stillValid = batches.find((b) => b.id === batchId);
        const chosen = stillValid ?? batches[0];
        batchId = chosen.id;
        batchNo = chosen.batch_no;
        expiryDate = chosen.expiry_date ?? "";
      }

      const priceEntry = activePricing
        ? resolveActivePriceEntry(
            itemCode,
            medicineName,
            activePricing.byCode,
            activePricing.byName,
          )
        : null;

      const unitPrice =
        priceEntry?.sellingPrice ??
        (matchedItem?.price && matchedItem.price > 0
          ? matchedItem.price
          : Number(base.perUnitPrice || 0) || 0);
      const taxPercent = priceEntry?.taxPercent ?? matchedItem?.taxPercent ?? base.taxPercent ?? 0;
      const taxInclusive = priceEntry ? true : base.taxInclusive;

      const receivedQty = Number(base.receivedQty || 0);
      const calc = computeMedicineLineFinancials(
        receivedQty,
        unitPrice,
        taxPercent,
        taxInclusive,
      );

      return {
        ...base,
        itemCode,
        medicineName,
        genericName,
        manufacturer,
        strength,
        saleUom,
        batchId,
        batchNo,
        expiryDate,
        perUnitPrice: unitPrice > 0 ? formatMoney(unitPrice) : "",
        taxPercent,
        taxInclusive,
        lineSubtotal: calc.lineSubtotal,
        taxAmount: calc.taxAmount,
        medicineAmount: calc.total > 0 ? formatMoney(calc.total) : "",
      };
    },
    [itemMasterMedicines, fefoSnap, activePricing],
  );

  // Medicine Picker Modal helpers
  const filteredItemMasterMedicines = useMemo(() => {
    const q = medicineSearchQuery.trim().toLowerCase();
    if (!q) return itemMasterMedicines;
    return itemMasterMedicines.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        m.genericName.toLowerCase().includes(q) ||
        m.manufacturer.toLowerCase().includes(q) ||
        m.type.toLowerCase().includes(q),
    );
  }, [itemMasterMedicines, medicineSearchQuery]);

  const modalTotalPages = Math.ceil(
    filteredItemMasterMedicines.length / modalItemsPerPage,
  );
  const currentModalMedicines = filteredItemMasterMedicines.slice(
    (modalCurrentPage - 1) * modalItemsPerPage,
    modalCurrentPage * modalItemsPerPage,
  );

  const toggleMedicineSelection = (id: string) => {
    setSelectedMedicineIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllMedicineSelections = () => {
    if (
      selectedMedicineIds.size === currentModalMedicines.length &&
      currentModalMedicines.length > 0
    ) {
      setSelectedMedicineIds(new Set());
    } else {
      setSelectedMedicineIds(new Set(currentModalMedicines.map((m) => m.id)));
    }
  };

  const handleAddSelectedMedicines = () => {
    const chosen = itemMasterMedicines.filter((m) =>
      selectedMedicineIds.has(m.id),
    );
    if (chosen.length === 0) return;

    setMedicineRows((currentRows) => {
      const isFirstRowEmpty =
        currentRows.length === 1 &&
        !currentRows[0].medicineName.trim() &&
        !currentRows[0].prescribedQty.trim() &&
        !currentRows[0].receivedQty.trim();

      const newRows = chosen.map((m) =>
        createMedicineRow(
          enrichMedicineRow({
            itemCode: m.code,
            medicineName: m.name,
            genericName: m.genericName,
            manufacturer: m.manufacturer,
            strength: m.strength,
            saleUom: m.uom,
            batchId: null,
            batchNo: "",
            expiryDate: "",
            prescribedQty: "",
            receivedQty: "",
            perUnitPrice: m.price > 0 ? formatMoney(m.price) : "",
            taxPercent: m.taxPercent,
            taxAmount: 0,
            taxInclusive: true,
            lineSubtotal: 0,
            medicineAmount: "",
            substitutedFrom: "",
            isFromPrescription: false,
          }),
        ),
      );

      return isFirstRowEmpty ? newRows : [...currentRows, ...newRows];
    });

    setIsMedicineModalOpen(false);
    setSelectedMedicineIds(new Set());
    setMedicineSearchQuery("");
    setModalCurrentPage(1);
  };

  const billingTotals = useMemo(() => {
    return medicineRows.reduce(
      (acc, row) => {
        const amt = Number(row.medicineAmount || 0);
        return {
          subtotal: acc.subtotal + (Number.isFinite(row.lineSubtotal) ? row.lineSubtotal : 0),
          tax: acc.tax + (Number.isFinite(row.taxAmount) ? row.taxAmount : 0),
          total: acc.total + (Number.isFinite(amt) ? amt : 0),
        };
      },
      { subtotal: 0, tax: 0, total: 0 },
    );
  }, [medicineRows]);

  const billingAmount = billingTotals.total.toFixed(2);

  const medicineQtyTotals = useMemo(() => {
    return medicineRows.reduce(
      (totals, row) => {
        const prescribed = Number(row.prescribedQty);
        const received = Number(row.receivedQty);
        return {
          prescribed:
            totals.prescribed + (Number.isFinite(prescribed) ? prescribed : 0),
          received: totals.received + (Number.isFinite(received) ? received : 0),
        };
      },
      { prescribed: 0, received: 0 },
    );
  }, [medicineRows]);

  useEffect(() => {
    const amount = Number(billingAmount);
    const t = window.setTimeout(() => {
      setPaymentStatus(Number.isFinite(amount) && amount > 0 ? "Paid" : "Not Paid");
    }, 0);
    return () => window.clearTimeout(t);
  }, [billingAmount]);

  const updateMedicineRowField = (
    rowId: number,
    patch: Partial<Omit<MedicineRow, "id">>,
    preserveBatch = false,
  ) => {
    setMedicineRows((currentRows) =>
      currentRows.map((row) => {
        if (row.id !== rowId) return row;
        const merged: Omit<MedicineRow, "id"> = { ...row, ...patch };
        const enriched = enrichMedicineRow(merged, { preserveBatch });
        return { id: row.id, ...enriched };
      }),
    );
  };

  const handleBatchChange = (rowId: number, selectedBatchIdStr: string) => {
    const batchIdNum = Number(selectedBatchIdStr);
    setMedicineRows((currentRows) =>
      currentRows.map((row) => {
        if (row.id !== rowId) return row;
        const batches = row.itemCode
          ? (fefoSnap?.batchesByCode?.[row.itemCode.toLowerCase()] ?? [])
          : [];
        const batch = batches.find((b) => b.id === batchIdNum);
        if (!batch) {
          return { ...row, batchId: null, batchNo: "", expiryDate: "" };
        }
        return {
          ...row,
          batchId: batch.id,
          batchNo: batch.batch_no,
          expiryDate: batch.expiry_date ?? "",
        };
      }),
    );
  };

  const uniqueGenericNames = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of itemMasterMedicines) {
      const clean = m.genericName.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [itemMasterMedicines]);

  const getMatchingSkusForGeneric = useCallback(
    (genericName: string): ItemMasterMedicine[] => {
      const generic = genericName.trim().toLowerCase();
      if (!generic) return [];
      return itemMasterMedicines
        .filter((m) => m.genericName.trim().toLowerCase() === generic)
        .sort((a, b) => b.stock - a.stock || a.name.localeCompare(b.name));
    },
    [itemMasterMedicines],
  );

  const handleSelectSkuForRow = (rowId: number, selectedCode: string) => {
    const replacement = itemMasterMedicines.find(
      (m) => m.code.toLowerCase() === selectedCode.trim().toLowerCase(),
    );
    if (!replacement) return;

    setMedicineRows((currentRows) =>
      currentRows.map((row) => {
        if (row.id !== rowId) return row;
        const origLabel = row.substitutedFrom || row.medicineName;
        const isChanged =
          Boolean(row.isFromPrescription) &&
          Boolean(origLabel) &&
          origLabel.toLowerCase() !== replacement.name.toLowerCase();
        const enriched = enrichMedicineRow({
          ...row,
          itemCode: replacement.code,
          medicineName: replacement.name,
          genericName: row.genericName || replacement.genericName,
          manufacturer: replacement.manufacturer,
          strength: replacement.strength || row.strength,
          saleUom: replacement.uom || row.saleUom,
          batchId: null,
          batchNo: "",
          expiryDate: "",
          substitutedFrom: isChanged ? origLabel : "",
        });
        return { id: row.id, ...enriched };
      }),
    );
  };

  const addMedicineRow = () =>
    setMedicineRows((rows) => [...rows, createMedicineRow({ isFromPrescription: false })]);
  const removeMedicineRow = (rowId: number) =>
    setMedicineRows((rows) => rows.filter((r) => r.id !== rowId));

  const resetForm = () => {
    nextRowId.current = 2;
    setSelectedConsultationId(null);
    setTokenNumber("");
    setPatientName("");
    setPaymentStatus(paymentStatusOptions[0]);
    setIsPharmacyOnly(false);
    setPharmacyPatientPhone("");
    setPharmacyPatientDob("");
    setMedicineRows([createMedicineRow()]);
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

  const openDispensingForm = (record: ConsultationRecord) => {
    const parsedRows = parsePrescriptionLines(
      record.prescription_data ?? record.prescription_lines,
    );
    nextRowId.current = 1;
    const hydratedRows = parsedRows.map((r) =>
      createMedicineRow(
        enrichMedicineRow({
          ...r,
          isFromPrescription: true,
        }),
      ),
    );
    setSelectedConsultationId(record.id);
    setTokenNumber(record.token_number ?? "");
    setPatientName(record.patient_details ?? "");
    setPaymentStatus(paymentStatusOptions[0]);
    setIsPharmacyOnly(false);
    setPharmacyPatientPhone("");
    setPharmacyPatientDob("");
    setMedicineRows(
      hydratedRows.length > 0 ? hydratedRows : [createMedicineRow()],
    );
    setSubmitMessage(null);
    setSubmitError(null);
    setActiveView("form");
  };

  const openPharmacyOnlyForm = (
    name: string,
    phone: string,
    dob: string,
    prefillMedicines?: Omit<MedicineRow, "id">[],
  ) => {
    nextRowId.current = 1;
    const rows =
      prefillMedicines && prefillMedicines.length > 0
        ? prefillMedicines.map((r) => createMedicineRow(enrichMedicineRow(r)))
        : [createMedicineRow()];
    setIsPharmacyOnly(true);
    setPatientName(name);
    setPharmacyPatientPhone(phone);
    setPharmacyPatientDob(dob);
    setTokenNumber("");
    setPaymentStatus(paymentStatusOptions[0]);
    setMedicineRows(rows);
    setSelectedConsultationId(null);
    setSubmitMessage(null);
    setSubmitError(null);
    resetAddDispense();
    setActiveView("form");
  };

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
        setAddDispenseDob(
          data.patient.dob ? String(data.patient.dob).slice(0, 10) : "",
        );
        setAddDispenseStep("found");
      } else {
        setAddDispenseName("");
        setAddDispenseDob("");
        setAddDispenseStep("new-patient");
      }
    } catch (err) {
      setAddDispenseError(
        err instanceof Error ? err.message : "Failed to look up patient.",
      );
    } finally {
      setAddDispenseLoading(false);
    }
  };

  const openHistoryRecord = (bill: DispensingBillRecord) => {
    const prefill = parsePrescriptionLines(bill.medicine_lines);
    openPharmacyOnlyForm(
      normalizeText(bill.patient_name ?? foundPatient?.patient_name),
      addDispensePhone,
      addDispenseDob,
      prefill,
    );
  };

  const refreshBillsAndStock = async () => {
    const [billsRows, fefoData] = await Promise.all([
      fetchFormRows<DispensingBillRecord>(hname, "pharmacy_dispensing"),
      fetchInventoryFefo(hname).catch(() => null),
    ]);
    setDispensingBills(billsRows);
    if (fefoData) {
      setFefoSnap(fefoData);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setSubmitMessage(null);
    setSubmitError(null);

    const activeLines = medicineRows.filter(
      (r) => r.medicineName.trim() || r.genericName.trim(),
    );
    if (activeLines.length === 0) {
      setSubmitError("Add at least one medicine before saving.");
      return;
    }

    const totalReceived = activeLines.reduce(
      (sum, r) => sum + (Number(r.receivedQty) || 0),
      0,
    );
    if (totalReceived <= 0) {
      setSubmitError("Enter Received Qty (> 0) for at least one medicine.");
      return;
    }

    setIsSubmitting(true);
    try {
      const payloadItems = activeLines.map((r) => ({
        itemCode: r.itemCode || undefined,
        medicineName: r.medicineName.trim() || r.genericName.trim(),
        genericName: r.genericName || undefined,
        manufacturer: r.manufacturer || undefined,
        strength: r.strength || undefined,
        saleUom: r.saleUom || undefined,
        batchId: r.batchId,
        batchNo: r.batchNo || undefined,
        expiryDate: r.expiryDate || undefined,
        prescribedQty: Number(r.prescribedQty || 0),
        receivedQty: Number(r.receivedQty || 0),
        perUnitPrice: Number(r.perUnitPrice || 0),
        taxPercent: r.taxPercent,
        taxAmount: r.taxAmount,
        taxInclusive: r.taxInclusive,
        lineSubtotal: r.lineSubtotal,
        medicineAmount: Number(r.medicineAmount || 0),
        substitutedFrom: r.substitutedFrom || undefined,
      }));

      const data = await createDispenseRecord<DispensingBillRecord>(hname, {
        mode: isPharmacyOnly ? "pharmacy_only" : "consultation",
        tokenNumber: isPharmacyOnly ? undefined : tokenNumber,
        patientName: patientName.trim(),
        patientPhone: isPharmacyOnly ? pharmacyPatientPhone : undefined,
        patientDob: isPharmacyOnly ? pharmacyPatientDob : undefined,
        paymentStatus,
        billingAmount,
        items: payloadItems,
        medicineLines: JSON.stringify(payloadItems),
      });

      await refreshBillsAndStock();
      resetForm();
      setSubmitMessage(
        isPharmacyOnly
          ? `Walk-in dispensing saved (Token: ${data.row?.token_number ?? ""}) and batch stock deducted.`
          : `Dispensing record saved for token ${data.row?.token_number ?? tokenNumber} and batch stock deducted.`,
      );
      setActiveView("bills");
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Failed to save dispensing record.",
      );
      setIsSubmitting(false);
    }
  };

  const handleOpenBillReturn = (bill: DispensingBillRecord) => {
    setIsReturnMode(true);
    setReturnQuantities({});
    setReturnReason("");
    setSelectedBill(bill);
  };

  const handleSubmitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBill || isProcessingReturn) return;

    let lines: MedicineRow[] = [];
    try {
      const parsed = selectedBill.medicine_lines
        ? JSON.parse(selectedBill.medicine_lines)
        : [];
      if (Array.isArray(parsed)) lines = parsed;
    } catch {
      lines = [];
    }

    const itemsToReturn = lines
      .map((line, idx) => {
        const qty = Number(returnQuantities[idx] || 0);
        if (!Number.isFinite(qty) || qty <= 0) return null;
        return {
          itemCode: line.itemCode || undefined,
          medicineName: line.medicineName || "Medicine",
          batchId: line.batchId ?? null,
          batchNo: line.batchNo || undefined,
          returnQty: qty,
          perUnitPrice: Number(line.perUnitPrice || 0),
          taxPercent: Number(line.taxPercent || 0),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (itemsToReturn.length === 0) {
      setSubmitError("Enter return quantity (> 0) for at least one item.");
      return;
    }

    setIsProcessingReturn(true);
    setSubmitError(null);
    try {
      const res = await createPharmacyReturnApi<{ return_number?: string; refund_amount?: number }>(
        hname,
        {
          dispensingId: selectedBill.id,
          reason: returnReason.trim() || "Patient return",
          items: itemsToReturn,
        },
      );
      await refreshBillsAndStock();
      setIsReturnMode(false);
      setSelectedBill(null);
      setSubmitMessage(
        `Processed Return ${res.row?.return_number ?? ""} (Refund: ${formatCurrency(Number(res.row?.refund_amount ?? 0))}) and restored batch stock.`,
      );
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to process return.",
      );
    } finally {
      setIsProcessingReturn(false);
    }
  };

  return (
    <PageLayout title="Pharmacy - Pharmacy Dispensing">
      <div className="w-full min-w-0 pb-4">
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
          {/* Header */}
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
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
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
                  FEFO batch selection, generic brand substitution, active pricing &amp; automatic stock deduction.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                id="btn-add-dispense"
                onClick={() => {
                  resetAddDispense();
                  setActiveView("add-dispense");
                }}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                Walk-in
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveView(activeView === "records" ? "bills" : "records")
                }
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                {activeView === "records" ? "Dispensed History" : "Pending Queue"}
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            {submitMessage && (
              <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/40 dark:text-emerald-200">
                {submitMessage}
              </div>
            )}
            {submitError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200">
                {submitError}
              </div>
            )}

            {/* VIEW: Walk-in Customer Lookup */}
            {activeView === "add-dispense" && (
              <div className="mx-auto max-w-lg">
                <div className="mb-6 flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-white">
                    1
                  </span>
                  <span className="text-sm font-semibold text-slate-700 dark:text-white/90">
                    Customer Lookup
                  </span>
                  {addDispenseStep !== "phone" && (
                    <>
                      <div className="h-px flex-1 bg-brand-400" />
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-xs font-bold text-white">
                        2
                      </span>
                      <span className="text-sm font-semibold text-slate-700 dark:text-white/90">
                        {addDispenseStep === "found" ? "Patient Found" : "New Customer"}
                      </span>
                    </>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6 dark:border-gray-700 dark:bg-gray-800/40">
                  {addDispenseError && (
                    <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200">
                      {addDispenseError}
                    </div>
                  )}

                  {addDispenseStep === "phone" && (
                    <form onSubmit={handleAddDispensePhoneSubmit} className="space-y-5">
                      <div>
                        <label className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-gray-200">
                          Customer Mobile Number <span className="text-red-500">*</span>
                        </label>
                        <PhoneInputField
                          id="add-dispense-phone"
                          value={addDispensePhone}
                          onChange={setAddDispensePhone}
                          required
                          placeholder="e.g. +91 9876543210"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4 dark:border-gray-700">
                        <button
                          type="button"
                          onClick={() => setActiveView("records")}
                          className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 dark:border-gray-700 dark:text-gray-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={addDispenseLoading || !isValidPhoneNumber(addDispensePhone)}
                          className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-60"
                        >
                          {addDispenseLoading ? "Searching…" : "Search Customer"}
                        </button>
                      </div>
                    </form>
                  )}

                  {addDispenseStep === "new-patient" && (
                    <div className="space-y-5">
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-300">
                        No patient found for <strong>{addDispensePhone}</strong>. Enter customer details below.
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                            Patient Name <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={addDispenseName}
                            onChange={(e) => setAddDispenseName(e.target.value)}
                            placeholder="Full name"
                            className="h-11 w-full rounded-lg border border-slate-300 bg-white px-4 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
                          />
                        </div>
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-gray-300">
                            Date of Birth
                          </label>
                          <input
                            type="date"
                            value={addDispenseDob}
                            onChange={(e) => setAddDispenseDob(e.target.value)}
                            className="h-11 w-full rounded-lg border border-slate-300 bg-white px-4 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-gray-700">
                        <button
                          type="button"
                          onClick={() => setAddDispenseStep("phone")}
                          className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 dark:border-gray-700 dark:text-gray-300"
                        >
                          ← Back
                        </button>
                        <button
                          type="button"
                          disabled={!addDispenseName.trim()}
                          onClick={() =>
                            openPharmacyOnlyForm(
                              addDispenseName.trim(),
                              addDispensePhone,
                              addDispenseDob,
                            )
                          }
                          className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-60"
                        >
                          Proceed to Dispensing →
                        </button>
                      </div>
                    </div>
                  )}

                  {addDispenseStep === "found" && foundPatient && (
                    <div className="space-y-5">
                      <div className="flex items-start gap-4 rounded-xl border border-brand-200 bg-brand-50 p-4 dark:border-brand-800/40 dark:bg-brand-950/30">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">
                          {(foundPatient.patient_name ?? "P").charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-semibold text-brand-800 dark:text-brand-200">
                            {foundPatient.patient_name ?? "—"}
                          </p>
                          <p className="text-sm text-brand-600 dark:text-brand-400">
                            {addDispensePhone}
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
                          onClick={() =>
                            openPharmacyOnlyForm(
                              normalizeText(foundPatient.patient_name),
                              addDispensePhone,
                              addDispenseDob,
                            )
                          }
                          className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-medium text-white hover:bg-brand-600"
                        >
                          + New Dispense
                        </button>
                      </div>

                      {dispenseHistory.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-gray-700">
                          No past pharmacy records found.
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                          <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-gray-800">
                            <thead className="bg-slate-50 font-semibold uppercase text-slate-600 dark:bg-gray-800/60 dark:text-gray-300">
                              <tr>
                                <th className="px-2.5 py-2">Token</th>
                                <th className="px-2.5 py-2">Date</th>
                                <th className="px-2.5 py-2">Amount</th>
                                <th className="px-2.5 py-2 text-right" />
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-gray-800">
                              {dispenseHistory.map((bill) => (
                                <tr
                                  key={bill.id}
                                  onClick={() => openHistoryRecord(bill)}
                                  className="cursor-pointer hover:bg-brand-50/60 dark:hover:bg-brand-900/10"
                                >
                                  <td className="px-2.5 py-2 font-mono">{bill.token_number || "—"}</td>
                                  <td className="px-2.5 py-2">
                                    <FormattedDateTime value={bill.created_at} mode="datetime" multiline />
                                  </td>
                                  <td className="px-2.5 py-2 font-medium">
                                    {bill.billing_amount != null
                                      ? formatCurrency(Number(bill.billing_amount))
                                      : "—"}
                                  </td>
                                  <td className="px-2.5 py-2 text-right font-medium text-brand-600">
                                    Reuse →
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
                          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-gray-700 dark:text-gray-300"
                        >
                          ← Search Again
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* VIEW: Dispensing Form */}
            {activeView === "form" && (
              <form onSubmit={handleSubmit} className="space-y-6">
                {isPharmacyOnly && (
                  <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm font-medium text-brand-700 dark:border-brand-800/40 dark:bg-brand-950/30 dark:text-brand-300">
                    Walk-In / Pharmacy-Only Sale — token auto-generates on save.
                  </div>
                )}

                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                      Token Number
                    </label>
                    <input
                      type="text"
                      value={isPharmacyOnly ? (tokenNumber || "Auto-generated") : tokenNumber}
                      readOnly
                      className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm dark:border-gray-700 dark:bg-gray-800/60 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                      Patient Name
                    </label>
                    <input
                      type="text"
                      value={patientName}
                      readOnly={!isPharmacyOnly}
                      onChange={(e) => setPatientName(e.target.value)}
                      className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                    />
                  </div>
                  {isPharmacyOnly && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                        Mobile
                      </label>
                      <input
                        type="text"
                        value={pharmacyPatientPhone}
                        readOnly
                        className="h-11 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 text-sm text-slate-500 dark:border-gray-700 dark:bg-gray-800/60"
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                      Total Dispense Amount
                    </label>
                    <div className="flex h-11 items-center rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm font-bold dark:border-gray-700 dark:bg-gray-800/60 dark:text-white">
                      <span className="mr-1.5 text-slate-500">{currencySymbol}</span>
                      <span>{billingAmount}</span>
                    </div>
                  </div>
                </div>

                {/* Medicine Table */}
                <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-gray-800 dark:bg-gray-950/40">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white/90">
                        Medicines &amp; Batch Allocation (FEFO)
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-gray-400">
                        Select batches or substitute generic brands when out of stock. Prices pull from Pricing.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setIsMedicineModalOpen(true);
                          void loadAllSupportingData();
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                      >
                        + Pick Medicine
                      </button>
                      <button
                        type="button"
                        onClick={addMedicineRow}
                        className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600"
                      >
                        + Empty Row
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                    <datalist id="pharmacy-generic-options">
                      {uniqueGenericNames.map((gName) => (
                        <option key={gName} value={gName} />
                      ))}
                    </datalist>
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-gray-800">
                      <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-600 dark:bg-gray-800/60 dark:text-gray-300">
                        <tr>
                          <th className="px-2.5 py-2 min-w-[180px]">Generic Name</th>
                          <th className="px-2.5 py-2 min-w-[230px]">Manufacturer / Brand</th>
                          <th className="px-2.5 py-2 min-w-[190px]">Batch (FEFO)</th>
                          <th className="px-2.5 py-2">Prescribed</th>
                          <th className="px-2.5 py-2">Dispense Qty</th>
                          <th className="px-2.5 py-2 text-right">Unit Price</th>
                          <th className="px-2.5 py-2 text-right">GST %</th>
                          <th className="px-2.5 py-2 text-right">Line Total</th>
                          <th className="px-2.5 py-2 text-right" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-gray-800">
                        {medicineRows.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-4 py-8 text-center text-xs text-slate-500">
                              No medicine rows added. Click <strong>+ Pick Medicine</strong> or <strong>+ Empty Row</strong> to add one.
                            </td>
                          </tr>
                        ) : (
                        medicineRows.map((row, index) => {
                          const codeKey = row.itemCode.toLowerCase();
                          const hasBatchTracking = Boolean(
                            codeKey &&
                              fefoSnap?.codesWithBatches?.some(
                                (c) => c.toLowerCase() === codeKey,
                              ),
                          );
                          const batches = codeKey
                            ? (fefoSnap?.batchesByCode?.[codeKey] ?? [])
                            : [];
                          const selectedBatch = batches.find(
                            (b) => b.id === row.batchId,
                          );
                          const availInBatch = selectedBatch?.qty_available ?? 0;
                          const qtyRequested = Number(row.receivedQty || 0);
                          const stockInsufficient =
                            hasBatchTracking &&
                            qtyRequested > 0 &&
                            (batches.length === 0 || qtyRequested > availInBatch);
                          const matchingSkus = getMatchingSkusForGeneric(row.genericName);

                          return (
                            <tr key={row.id} className="align-top">
                              {/* Column 1: Generic Name (locked for prescription rows, editable for custom rows) */}
                              <td className="px-2.5 py-2 space-y-1">
                                {row.isFromPrescription ? (
                                  <div className="flex min-h-8 items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:border-gray-700 dark:bg-gray-800/70 dark:text-white">
                                    {row.genericName || row.medicineName || "—"}
                                  </div>
                                ) : (
                                  <input
                                    type="text"
                                    list="pharmacy-generic-options"
                                    value={row.genericName}
                                    onChange={(e) => {
                                      const nextGeneric = e.target.value;
                                      const currentMatchesGeneric =
                                        row.itemCode &&
                                        itemMasterMedicines.some(
                                          (m) =>
                                            m.code.toLowerCase() === row.itemCode.toLowerCase() &&
                                            m.genericName.trim().toLowerCase() ===
                                              nextGeneric.trim().toLowerCase(),
                                        );
                                      updateMedicineRowField(row.id, {
                                        genericName: nextGeneric,
                                        ...(currentMatchesGeneric
                                          ? {}
                                          : {
                                              itemCode: "",
                                              medicineName: "",
                                              manufacturer: "",
                                              batchId: null,
                                              batchNo: "",
                                              expiryDate: "",
                                            }),
                                      });
                                    }}
                                    placeholder={`Generic ${index + 1}`}
                                    className="h-8 w-full rounded-lg border border-slate-300 bg-transparent px-2.5 text-xs dark:border-gray-700 dark:text-white"
                                  />
                                )}
                                {(row.strength || row.saleUom) && (
                                  <div className="text-[11px] text-slate-500">
                                    {[row.strength, row.saleUom].filter(Boolean).join(" · ")}
                                  </div>
                                )}
                              </td>

                              {/* Column 2: Manufacturer / Brand (changeable across manufacturers for the same generic) */}
                              <td className="px-2.5 py-2 space-y-1">
                                {matchingSkus.length > 0 ? (
                                  <select
                                    value={row.itemCode}
                                    onChange={(e) =>
                                      handleSelectSkuForRow(row.id, e.target.value)
                                    }
                                    className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                                  >
                                    {!matchingSkus.some(
                                      (s) =>
                                        s.code.toLowerCase() === row.itemCode.toLowerCase(),
                                    ) && (
                                      <option value="">Select Manufacturer / Brand...</option>
                                    )}
                                    {matchingSkus.map((sku) => (
                                      <option key={sku.code} value={sku.code}>
                                        {sku.manufacturer || "Brand"} — {sku.name}
                                        {sku.strength ? ` (${sku.strength})` : ""} · Stock:{" "}
                                        {sku.stock}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    type="text"
                                    value={row.medicineName}
                                    onChange={(e) =>
                                      updateMedicineRowField(row.id, {
                                        medicineName: e.target.value,
                                        itemCode: "",
                                        batchId: null,
                                      })
                                    }
                                    placeholder="Brand / Medicine Name"
                                    className="h-8 w-full rounded-lg border border-slate-300 bg-transparent px-2.5 text-xs dark:border-gray-700 dark:text-white"
                                  />
                                )}
                                {row.substitutedFrom && (
                                  <p className="text-[10px] font-medium text-brand-600 dark:text-brand-400">
                                    Substituted from {row.substitutedFrom}
                                  </p>
                                )}
                              </td>

                              <td className="px-2.5 py-2 space-y-1">
                                {batches.length > 0 ? (
                                  <select
                                    value={row.batchId ?? ""}
                                    onChange={(e) =>
                                      handleBatchChange(row.id, e.target.value)
                                    }
                                    className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                                  >
                                    {batches.map((b) => (
                                      <option key={b.id} value={b.id}>
                                        {b.batch_no} · Exp{" "}
                                        {b.expiry_date ? b.expiry_date : "N/A"} · Avail{" "}
                                        {b.qty_available}
                                      </option>
                                    ))}
                                  </select>
                                ) : hasBatchTracking ? (
                                  <div className="rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-600 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
                                    Out of non-expired stock
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400">
                                    No GRN batches yet
                                  </span>
                                )}
                                {stockInsufficient && batches.length > 0 && (
                                  <p className="text-[10px] font-semibold text-red-600">
                                    Exceeds batch qty ({availInBatch})
                                  </p>
                                )}
                              </td>

                              <td className="px-2.5 py-2">
                                <input
                                  type="number"
                                  min="0"
                                  value={row.prescribedQty}
                                  readOnly={Boolean(row.isFromPrescription)}
                                  onChange={(e) =>
                                    updateMedicineRowField(
                                      row.id,
                                      { prescribedQty: e.target.value },
                                      true,
                                    )
                                  }
                                  className={`h-8 w-20 rounded-lg border px-2 text-xs dark:border-gray-700 dark:text-white ${
                                    row.isFromPrescription
                                      ? "border-slate-200 bg-slate-50 dark:bg-gray-800/70"
                                      : "border-slate-300 bg-transparent"
                                  }`}
                                />
                              </td>

                              <td className="px-2.5 py-2">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.receivedQty}
                                  onChange={(e) =>
                                    updateMedicineRowField(
                                      row.id,
                                      { receivedQty: e.target.value },
                                      true,
                                    )
                                  }
                                  className={`h-8 w-20 rounded-lg border bg-transparent px-2 text-xs dark:text-white ${
                                    stockInsufficient
                                      ? "border-red-500"
                                      : "border-slate-300 dark:border-gray-700"
                                  }`}
                                />
                              </td>

                              <td className="px-2.5 py-2 text-right font-medium">
                                <div className="pt-1.5">
                                  {row.perUnitPrice
                                    ? formatCurrency(Number(row.perUnitPrice))
                                    : "—"}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right text-slate-500">
                                <div className="pt-1.5">{row.taxPercent}%</div>
                              </td>

                              <td className="px-2.5 py-2 text-right font-semibold text-slate-900 dark:text-white">
                                <div className="pt-1.5">
                                  {row.medicineAmount
                                    ? formatCurrency(Number(row.medicineAmount))
                                    : "—"}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => removeMedicineRow(row.id)}
                                  className="h-8 rounded-lg border border-red-200 px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/40 dark:text-red-400 dark:hover:bg-red-950/30"
                                >
                                  Remove
                                </button>
                              </td>
                            </tr>
                          );
                        }))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 dark:border-gray-800">
                  <div className="text-xs text-slate-500 dark:text-gray-400 space-x-3">
                    <span>Prescribed: <strong>{medicineQtyTotals.prescribed}</strong></span>
                    <span>Dispensed: <strong>{medicineQtyTotals.received}</strong></span>
                    <span>Taxable: <strong>{formatCurrency(billingTotals.subtotal)}</strong></span>
                    <span>GST Included: <strong>{formatCurrency(billingTotals.tax)}</strong></span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={resetForm}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-gray-700 dark:text-gray-300"
                    >
                      Reset
                    </button>
                    <button
                      type="submit"
                      disabled={
                        isSubmitting ||
                        (isPharmacyOnly ? !patientName.trim() : !tokenNumber || !patientName)
                      }
                      className="rounded-lg bg-brand-500 px-5 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-60"
                    >
                      {isSubmitting
                        ? "Saving & Deducting Stock..."
                        : isPharmacyOnly
                          ? "Save Walk-In & Deduct Stock"
                          : "Save Dispensing & Deduct Stock"}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* VIEW: Dispensed History + Returns */}
            {activeView === "bills" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white/90">
                    Dispensed Bills &amp; Returns
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 dark:border-gray-700 dark:bg-gray-900">
                      <input
                        type="date"
                        value={billsDateFilter}
                        onChange={(e) => setBillsDateFilter(e.target.value)}
                        className="border-0 bg-transparent text-xs text-slate-700 focus:outline-none dark:text-gray-300"
                      />
                      {billsDateFilter && (
                        <button
                          type="button"
                          onClick={() => setBillsDateFilter("")}
                          className="text-slate-400 hover:text-slate-600"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshBillsAndStock()}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-gray-700 dark:text-gray-300"
                    >
                      Refresh
                    </button>
                  </div>
                </div>

                {isLoadingBills ? (
                  <p className="py-8 text-center text-sm text-slate-500">Loading bills...</p>
                ) : (() => {
                  const filteredBills = billsDateFilter
                    ? dispensingBills.filter(
                        (bill) =>
                          bill.created_at &&
                          new Date(bill.created_at).toISOString().slice(0, 10) ===
                            billsDateFilter,
                      )
                    : dispensingBills;
                  return filteredBills.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-500">
                      No dispensing records found.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                      <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-gray-800">
                        <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-600 dark:bg-gray-800/60 dark:text-gray-300">
                          <tr>
                            <th className="px-3 py-2.5">Token</th>
                            <th className="px-3 py-2.5">Patient</th>
                            <th className="px-3 py-2.5">Mobile</th>
                            <th className="px-3 py-2.5">Type</th>
                            <th className="px-3 py-2.5 text-right">Amount</th>
                            <th className="px-3 py-2.5">Status</th>
                            <th className="px-3 py-2.5">Date</th>
                            <th className="px-3 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-gray-800">
                          {filteredBills.map((bill) => {
                            const status = bill.dispense_status || "Dispensed";
                            return (
                              <tr
                                key={bill.id}
                                onClick={() => {
                                  setIsReturnMode(false);
                                  setSelectedBill(bill);
                                }}
                                className="cursor-pointer transition hover:bg-brand-50/60 dark:hover:bg-brand-900/10"
                              >
                                <td className="px-3 py-2 font-mono font-medium text-slate-900 dark:text-white">
                                  {bill.token_number || "—"}
                                </td>
                                <td className="px-3 py-2">{bill.patient_name || "—"}</td>
                                <td className="px-3 py-2">{bill.patient_phone || "—"}</td>
                                <td className="px-3 py-2">
                                  {bill.pharmacy_only === "Yes" || bill.pharmacy_only === "1"
                                    ? "Walk-In"
                                    : "Consultation"}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold">
                                  {formatCurrency(Number(bill.billing_amount ?? 0))}
                                  {Number(bill.returned_amount ?? 0) > 0 && (
                                    <div className="text-[10px] text-red-500">
                                      Ret: -{formatCurrency(Number(bill.returned_amount))}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2">
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      status === "Returned"
                                        ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
                                        : status === "Partially Returned"
                                          ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                                          : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                                    }`}
                                  >
                                    {status}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-slate-500">
                                  {formatDate(bill.created_at)}
                                </td>
                                <td
                                  className="px-3 py-2 text-right"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {status !== "Returned" && (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenBillReturn(bill)}
                                      className="rounded-lg border border-amber-300 px-2.5 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-300"
                                    >
                                      Return
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* VIEW: Consultation Pending Records */}
            {activeView === "records" && (
              <div className="space-y-4">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white/90">
                  Consultation Records Pending Dispensing
                </h3>
                {isLoadingRecords ? (
                  <p className="py-8 text-center text-sm text-slate-500">
                    Loading consultation records...
                  </p>
                ) : consultationRecords.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500 dark:border-gray-700">
                    No doctor consultation records pending dispensing.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-gray-800">
                      <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-600 dark:bg-gray-800/60 dark:text-gray-300">
                        <tr>
                          <th className="px-3 py-2">Token Number</th>
                          <th className="px-3 py-2">Patient Details</th>
                          <th className="px-3 py-2">Type</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-gray-800">
                        {consultationRecords
                          .filter(
                            (record) =>
                              !dispensingBills.some(
                                (b) => b.token_number === record.token_number,
                              ),
                          )
                          .map((record) => (
                            <tr
                              key={record.id}
                              onClick={() => openDispensingForm(record)}
                              className={`cursor-pointer transition hover:bg-brand-50/60 dark:hover:bg-brand-500/10 ${
                                selectedConsultationId === record.id
                                  ? "bg-brand-50 dark:bg-brand-500/10"
                                  : ""
                              }`}
                            >
                              <td className="px-3 py-2.5 font-mono">
                                {record.token_number || "—"}
                              </td>
                              <td className="px-3 py-2.5 font-medium">
                                {record.patient_details || "—"}
                              </td>
                              <td className="px-3 py-2.5">
                                {record.patient_type === "walk-in"
                                  ? "OP"
                                  : (record.patient_type || "OP").toUpperCase()}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bill Detail + Process Return Modal */}
      {selectedBill && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={() => setSelectedBill(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-gray-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4 dark:border-gray-800">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  {selectedBill.patient_name || "Patient"} — {selectedBill.token_number}
                </h3>
                <p className="text-xs text-gray-500">
                  Status: {selectedBill.dispense_status || "Dispensed"} · Total:{" "}
                  {formatCurrency(Number(selectedBill.billing_amount ?? 0))}
                  {Number(selectedBill.returned_amount ?? 0) > 0
                    ? ` · Returned: ${formatCurrency(Number(selectedBill.returned_amount))}`
                    : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(selectedBill.dispense_status || "Dispensed") !== "Returned" && (
                  <button
                    type="button"
                    onClick={() => setIsReturnMode((v) => !v)}
                    className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-300"
                  >
                    {isReturnMode ? "View Mode" : "Process Return"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedBill(null)}
                  className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
                >
                  ✕
                </button>
              </div>
            </div>

            <form
              onSubmit={handleSubmitReturn}
              className="flex-1 overflow-y-auto p-6 space-y-4"
            >
              {(() => {
                let lines: MedicineRow[] = [];
                try {
                  const parsed = selectedBill.medicine_lines
                    ? JSON.parse(selectedBill.medicine_lines)
                    : [];
                  if (Array.isArray(parsed)) lines = parsed;
                } catch {
                  lines = [];
                }
                return (
                  <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                    <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                      <thead className="bg-gray-50 font-semibold uppercase text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
                        <tr>
                          <th className="px-3 py-2 text-left">Medicine</th>
                          <th className="px-3 py-2 text-left">Batch #</th>
                          <th className="px-3 py-2 text-right">Dispensed</th>
                          <th className="px-3 py-2 text-right">Amount</th>
                          {isReturnMode && (
                            <th className="px-3 py-2 text-right">Return Qty</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                        {lines.map((line, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-medium">
                              <div>{line.medicineName || "—"}</div>
                              {line.substitutedFrom && (
                                <div className="text-[10px] text-brand-600">
                                  Substituted from {line.substitutedFrom}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono">
                              {line.batchNo || "—"}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {line.receivedQty || "—"}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">
                              {line.medicineAmount
                                ? formatCurrency(Number(line.medicineAmount))
                                : "—"}
                            </td>
                            {isReturnMode && (
                              <td className="px-3 py-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  max={Number(line.receivedQty || 0)}
                                  step="any"
                                  value={returnQuantities[idx] ?? ""}
                                  onChange={(e) =>
                                    setReturnQuantities((prev) => ({
                                      ...prev,
                                      [idx]: e.target.value,
                                    }))
                                  }
                                  placeholder="0"
                                  className="h-8 w-20 rounded-lg border border-gray-300 bg-white px-2 text-right text-xs dark:border-gray-700 dark:bg-gray-950"
                                />
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}

              {isReturnMode && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 dark:border-amber-800/40 dark:bg-amber-950/20">
                  <label className="block space-y-1 text-xs font-semibold text-gray-700 dark:text-gray-300">
                    <span>Return Reason</span>
                    <input
                      type="text"
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      placeholder="e.g. Unopened strips returned by patient"
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsReturnMode(false)}
                      className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isProcessingReturn}
                      className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                    >
                      {isProcessingReturn
                        ? "Processing..."
                        : "Confirm Return & Restore Stock"}
                    </button>
                  </div>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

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

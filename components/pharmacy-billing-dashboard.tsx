"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { useHospitalCurrency } from "./context/HospitalCurrencyContext";
import { formatDateOnly } from "@/lib/date-format";
import {
  checkVisitDiscount,
  createInvoice,
  fetchFormRows,
  fetchInvoices,
  fetchPendingBillings,
  updateInvoicePayment,
} from "@/lib/api";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import {
  BillingDateFilter,
  BillingFeedbackBanner,
  BillingKpiStrip,
  BillingStatusBadge,
  PAYMENT_METHODS,
  PayDraftModal,
  billingCardClass,
  billingDangerGhostBtnClass,
  billingInputClass,
  billingPrimaryBtnClass,
  billingSecondaryBtnClass,
  billingSelectClass,
  billingSubCardClass,
  billingSuccessBtnClass,
  formatBillingDate,
  getDateKeyInTimezone,
  isDiscountSchemaActive,
  printBillingInvoice,
  round2,
  type DiscountSchemaRow,
  type PaymentMethod,
  type SharedInvoiceRecord,
} from "./billing/billing-shared";

const PHARMACY_BILLING_TOPICS = ["pharmacy", "billing"] as const;

type MedicineLine = {
  itemCode?: string;
  medicineName?: string;
  genericName?: string;
  manufacturer?: string;
  strength?: string;
  batchNo?: string;
  expiryDate?: string;
  receivedQty?: string | number;
  prescribedQty?: string | number;
  perUnitPrice?: string | number;
  taxPercent?: number;
  taxAmount?: number;
  taxInclusive?: boolean;
  lineSubtotal?: number;
  medicineAmount?: string | number;
  substitutedFrom?: string;
};

type PendingDispensing = {
  id: number;
  patient_name: string;
  patient_phone?: string;
  patient_id?: string;
  token_number: string;
  dispense_status?: string;
  billing_amount?: string | number;
  subtotal_amount?: string | number;
  tax_amount?: string | number;
  returned_amount?: string | number;
  medicine_lines?: string;
  created_at: string;
};

function resolveLineNumbers(line: MedicineLine) {
  const qty = Number(line.receivedQty ?? line.prescribedQty ?? 0) || 0;
  const storedPerUnit = Number(line.perUnitPrice ?? 0) || 0;
  const storedTotal = Number(line.medicineAmount ?? 0) || 0;
  const perUnit =
    storedPerUnit > 0 ? storedPerUnit : qty > 0 ? storedTotal / qty : storedTotal;
  const lineTotal =
    storedTotal > 0 ? storedTotal : round2(perUnit * qty);
  const taxPct = Number(line.taxPercent ?? 0) || 0;
  const lineTax =
    Number(line.taxAmount ?? 0) ||
    (taxPct > 0 ? round2(lineTotal - lineTotal / (1 + taxPct / 100)) : 0);
  const lineTaxable =
    Number(line.lineSubtotal ?? 0) || round2(lineTotal - lineTax);

  return { qty, perUnit, lineTotal, taxPct, lineTax, lineTaxable };
}

export function PharmacyBillingDashboard() {
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) || "HSMS");

  const { todayDate, timezone } = useHospitalTimezone();
  const { formatCurrency, currencySymbol } = useHospitalCurrency();

  const [pendingDispensings, setPendingDispensings] = useState<
    PendingDispensing[]
  >([]);
  const [invoices, setInvoices] = useState<SharedInvoiceRecord[]>([]);
  const [discounts, setDiscounts] = useState<DiscountSchemaRow[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Views & filters
  const [activeTab, setActiveTab] = useState<"unbilled" | "invoices">("unbilled");
  const [selectedDate, setSelectedDate] = useState<string>(() => todayDate);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [unbilledSearch, setUnbilledSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  // Checkout & modals
  const [activeCheckout, setActiveCheckout] =
    useState<PendingDispensing | null>(null);
  const [payingDraft, setPayingDraft] = useState<SharedInvoiceRecord | null>(
    null,
  );
  const [viewInvoiceModal, setViewInvoiceModal] =
    useState<SharedInvoiceRecord | null>(null);

  const [phMedicineLines, setPhMedicineLines] = useState<MedicineLine[]>([]);
  const [phExtraTaxPercent, setPhExtraTaxPercent] = useState(0);
  const [phSelectedDiscountId, setPhSelectedDiscountId] = useState<string>("None");
  const [phDiscountWarning, setPhDiscountWarning] = useState("");
  const [phDiscountType, setPhDiscountType] = useState<"Amount" | "Percent">(
    "Amount",
  );
  const [phDiscountInput, setPhDiscountInput] = useState(0);
  const [phAdditionalFee, setPhAdditionalFee] = useState(0);
  const [phBillingRemarks, setPhBillingRemarks] = useState("");

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Cash");
  const [transactionId, setTransactionId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeDiscounts = useMemo(
    () => discounts.filter((d) => isDiscountSchemaActive(d, todayDate)),
    [discounts, todayDate],
  );

  const loadData = useCallback(
    async (silent = false, overrideSearch?: string) => {
      if (!silent) {
        setIsLoading(true);
        setErrorMsg("");
      }
      const queryToUse =
        overrideSearch !== undefined ? overrideSearch : searchQuery;
      try {
        const [pendingData, invData, discRows] = await Promise.all([
          fetchPendingBillings<Record<string, unknown>, PendingDispensing>(hname),
          fetchInvoices<SharedInvoiceRecord>(hname, {
            billingType: "Pharmacy",
            search: queryToUse.trim() || undefined,
            limit: 250,
          }),
          fetchFormRows<DiscountSchemaRow>(hname, "discount_schema").catch(
            () => [],
          ),
        ]);
        setPendingDispensings(pendingData.pendingDispensings || []);
        setInvoices(invData.invoices || []);
        setDiscounts(discRows);
      } catch (err) {
        console.error(err);
        if (!silent) {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to load pharmacy billing.",
          );
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [hname, searchQuery],
  );

  useEffect(() => {
    if (!hname) return;
    const timeoutId = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [hname, loadData]);

  useLiveRefresh(hname, PHARMACY_BILLING_TOPICS, () => loadData(true), {
    paused: Boolean(activeCheckout || payingDraft),
  });

  const filteredPending = useMemo(() => {
    const q = unbilledSearch.trim().toLowerCase();
    if (!q) return pendingDispensings;
    return pendingDispensings.filter((d) =>
      [d.patient_name, d.patient_phone, d.patient_id, d.token_number, d.dispense_status]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [pendingDispensings, unbilledSearch]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== "ALL" && inv.payment_status !== statusFilter) {
        return false;
      }
      if (q) {
        const matches = [
          inv.invoice_number,
          inv.patient_name,
          inv.patient_phone,
          inv.patient_id,
          inv.token_number,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
        if (!matches) return false;
      } else if (selectedDate) {
        const invDate = getDateKeyInTimezone(inv.created_at, timezone);
        if (invDate !== selectedDate) return false;
      }
      return true;
    });
  }, [invoices, selectedDate, statusFilter, searchQuery, timezone]);

  const kpiCards = useMemo(() => {
    const pendingSum = round2(
      pendingDispensings.reduce(
        (acc, d) =>
          acc +
          Math.max(
            0,
            (Number(d.billing_amount ?? 0) || 0) -
              (Number(d.returned_amount ?? 0) || 0),
          ),
        0,
      ),
    );
    const todayPaid = invoices.filter(
      (i) =>
        i.payment_status === "Paid" &&
        getDateKeyInTimezone(i.created_at, timezone) === todayDate,
    );
    const todayPaidSum = round2(
      todayPaid.reduce((acc, i) => acc + (Number(i.payable_amount ?? 0) || 0), 0),
    );
    const drafts = invoices.filter((i) => i.payment_status === "Pending");
    const draftSum = round2(
      drafts.reduce((acc, i) => acc + (Number(i.payable_amount ?? 0) || 0), 0),
    );
    const allPaid = invoices.filter((i) => i.payment_status === "Paid");
    const allPaidSum = round2(
      allPaid.reduce((acc, i) => acc + (Number(i.payable_amount ?? 0) || 0), 0),
    );

    return [
      {
        label: "Unbilled Dispensings",
        value: String(pendingDispensings.length),
        subtext: `Est. ${formatCurrency(pendingSum)} ready to bill`,
        tone: "brand" as const,
        active: activeTab === "unbilled" && !activeCheckout,
        onClick: () => {
          setActiveCheckout(null);
          setActiveTab("unbilled");
        },
      },
      {
        label: "Collected Today",
        value: formatCurrency(todayPaidSum),
        subtext: `${todayPaid.length} paid pharmacy invoice${todayPaid.length === 1 ? "" : "s"}`,
        tone: "success" as const,
        active:
          activeTab === "invoices" &&
          selectedDate === todayDate &&
          statusFilter === "Paid",
        onClick: () => {
          setActiveCheckout(null);
          setActiveTab("invoices");
          setSelectedDate(todayDate);
          setStatusFilter("Paid");
        },
      },
      {
        label: "Pending Drafts",
        value: String(drafts.length),
        subtext: `${formatCurrency(draftSum)} awaiting payment`,
        tone: "warning" as const,
        active: activeTab === "invoices" && statusFilter === "Pending",
        onClick: () => {
          setActiveCheckout(null);
          setActiveTab("invoices");
          setSelectedDate("");
          setStatusFilter("Pending");
        },
      },
      {
        label: "Total Collected (Recent)",
        value: formatCurrency(allPaidSum),
        subtext: `${allPaid.length} settled invoice${allPaid.length === 1 ? "" : "s"}`,
        tone: "neutral" as const,
        active:
          activeTab === "invoices" && selectedDate === "" && statusFilter === "ALL",
        onClick: () => {
          setActiveCheckout(null);
          setActiveTab("invoices");
          setSelectedDate("");
          setStatusFilter("ALL");
        },
      },
    ];
  }, [
    pendingDispensings,
    invoices,
    timezone,
    todayDate,
    formatCurrency,
    activeTab,
    activeCheckout,
    selectedDate,
    statusFilter,
  ]);

  const handleOpenBilling = async (d: PendingDispensing) => {
    setActiveCheckout(d);
    setPhSelectedDiscountId("None");
    setPhDiscountWarning("");
    setPhDiscountType("Amount");
    setPhDiscountInput(0);
    setPhAdditionalFee(0);
    setPhExtraTaxPercent(0);
    setPhBillingRemarks("");
    setPaymentMethod("Cash");
    setTransactionId("");
    setErrorMsg("");

    let lines: MedicineLine[] = [];
    try {
      lines = JSON.parse(d.medicine_lines || "[]") as MedicineLine[];
      if (!Array.isArray(lines)) lines = [];
    } catch {
      lines = [];
    }
    setPhMedicineLines(lines);

    try {
      const discountCheck = await checkVisitDiscount(hname, d.token_number);
      if (discountCheck.hasDiscount) {
        setPhDiscountWarning(
          `A visit-level discount (${formatCurrency(discountCheck.discountAmount)}) was already applied on ${discountCheck.billingType} invoice ${discountCheck.invoiceNumber}. Additional discounts cannot be applied for this visit.`,
        );
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSelectDiscountPreset = (value: string) => {
    setPhSelectedDiscountId(value);
    if (value === "None") {
      setPhDiscountType("Amount");
      setPhDiscountInput(0);
      return;
    }
    if (value === "Custom") return;
    const found = activeDiscounts.find((d) => String(d.id) === value);
    if (found) {
      const dType = (found.discountType ?? found.discount_type ?? "").toLowerCase();
      setPhDiscountType(dType.includes("percent") ? "Percent" : "Amount");
      setPhDiscountInput(Number(found.value ?? 0) || 0);
    }
  };

  const billingCalculations = useMemo(() => {
    if (!activeCheckout) {
      return {
        taxableSubtotal: 0,
        includedTax: 0,
        grossMedicinesTotal: 0,
        returnedOffset: 0,
        discountAmount: 0,
        additionalTax: 0,
        totalTax: 0,
        additionalFee: 0,
        payable: 0,
      };
    }

    let taxableSubtotal = 0;
    let includedTax = 0;
    let grossMedicinesTotal = 0;

    for (const line of phMedicineLines) {
      const calc = resolveLineNumbers(line);
      taxableSubtotal += calc.lineTaxable;
      includedTax += calc.lineTax;
      grossMedicinesTotal += calc.lineTotal;
    }

    taxableSubtotal = round2(taxableSubtotal);
    includedTax = round2(includedTax);
    grossMedicinesTotal = round2(grossMedicinesTotal);

    const returnedOffset = round2(Number(activeCheckout.returned_amount ?? 0) || 0);
    const netBaseTotal = Math.max(0, round2(grossMedicinesTotal - returnedOffset));

    let discountAmount = 0;
    if (!phDiscountWarning && phDiscountInput > 0) {
      discountAmount =
        phDiscountType === "Percent"
          ? round2((netBaseTotal * phDiscountInput) / 100)
          : round2(phDiscountInput);
      discountAmount = Math.min(Math.max(0, discountAmount), netBaseTotal);
    }

    const afterDiscount = Math.max(0, round2(netBaseTotal - discountAmount));
    const cleanExtraTaxPct = Math.min(
      100,
      Math.max(0, Number(phExtraTaxPercent) || 0),
    );
    const additionalTax =
      cleanExtraTaxPct > 0
        ? round2((afterDiscount * cleanExtraTaxPct) / 100)
        : 0;
    const additionalFee = Math.max(0, round2(Number(phAdditionalFee) || 0));
    const totalTax = round2(includedTax + additionalTax);
    const payable = round2(afterDiscount + additionalTax + additionalFee);

    return {
      taxableSubtotal,
      includedTax,
      grossMedicinesTotal,
      returnedOffset,
      discountAmount,
      additionalTax,
      totalTax,
      additionalFee,
      payable,
    };
  }, [
    activeCheckout,
    phMedicineLines,
    phDiscountWarning,
    phDiscountInput,
    phDiscountType,
    phExtraTaxPercent,
    phAdditionalFee,
  ]);

  const handleFinalizeInvoice = async (status: "Paid" | "Pending") => {
    if (!activeCheckout) return;
    setIsSubmitting(true);
    setErrorMsg("");
    setSuccessMsg("");

    const c = billingCalculations;

    try {
      const data = await createInvoice<SharedInvoiceRecord>(hname, {
        patientName: activeCheckout.patient_name,
        patientPhone: activeCheckout.patient_phone || null,
        patientId: activeCheckout.patient_id || null,
        tokenNumber: activeCheckout.token_number,
        billingType: "Pharmacy",
        subtotal: c.taxableSubtotal,
        taxAmount: c.totalTax,
        discountAmount: c.discountAmount,
        registrationFee: c.additionalFee,
        payableAmount: c.payable,
        paymentStatus: status,
        paymentMethod: status === "Paid" ? paymentMethod : null,
        transactionId:
          status === "Paid"
            ? transactionId.trim() || `TXN-${Date.now().toString().slice(-6)}`
            : null,
        remarks: phBillingRemarks.trim() || null,
        details: {
          medicines: phMedicineLines,
          includedTax: c.includedTax,
          additionalTax: c.additionalTax,
          returnedOffset: c.returnedOffset,
        },
      });

      setSuccessMsg(
        status === "Paid"
          ? `Pharmacy invoice ${data.invoice.invoice_number} paid successfully.`
          : `Pharmacy invoice ${data.invoice.invoice_number} saved as Draft.`,
      );
      setActiveCheckout(null);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create pharmacy invoice.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePayDraft = async () => {
    if (!payingDraft) return;
    setIsSubmitting(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const data = await updateInvoicePayment<SharedInvoiceRecord>(hname, {
        id: payingDraft.id,
        paymentStatus: "Paid",
        paymentMethod,
        transactionId:
          paymentMethod === "Cash"
            ? null
            : transactionId.trim() || `TXN-${Date.now().toString().slice(-6)}`,
      });

      setSuccessMsg(
        `Draft pharmacy invoice ${data.invoice.invoice_number} settled successfully.`,
      );
      setPayingDraft(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelDraft = async (inv: SharedInvoiceRecord) => {
    if (
      !window.confirm(
        `Cancel draft invoice ${inv.invoice_number}? The pharmacy dispensing will return to the Unbilled Queue.`,
      )
    ) {
      return;
    }
    setErrorMsg("");
    setSuccessMsg("");
    try {
      await updateInvoicePayment<SharedInvoiceRecord>(hname, {
        id: inv.id,
        paymentStatus: "Cancelled",
      });
      setSuccessMsg(
        `Draft invoice ${inv.invoice_number} cancelled. Dispensing returned to Unbilled Queue.`,
      );
      if (viewInvoiceModal?.id === inv.id) setViewInvoiceModal(null);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to cancel draft invoice.",
      );
    }
  };

  const handlePrint = (invoice: SharedInvoiceRecord, downloadAsPdf = false) => {
    let items: MedicineLine[] = [];
    try {
      const parsed = JSON.parse(invoice.details || "{}") as {
        medicines?: MedicineLine[];
      };
      items = Array.isArray(parsed.medicines) ? parsed.medicines : [];
    } catch {
      items = [];
    }

    const lines = items.map((line) => {
      const calc = resolveLineNumbers(line);
      return {
        description: line.medicineName || "Medicine",
        subtext: [line.genericName, line.manufacturer, line.strength]
          .filter(Boolean)
          .join(" · "),
        col2: line.batchNo || "—",
        col3: line.expiryDate ? formatDateOnly(line.expiryDate) : "—",
        qtyOrDays: String(calc.qty),
        rate: `${currencySymbol}${calc.perUnit.toFixed(2)}`,
        tax: `${calc.taxPct}%`,
        amount: `${currencySymbol}${calc.lineTotal.toFixed(2)}`,
      };
    });

    const summaryRows: Array<{
      label: string;
      value: string;
      tone?: "discount" | "normal";
    }> = [
      {
        label: "Taxable Value (Excl. GST)",
        value: `${currencySymbol}${Number(invoice.subtotal ?? 0).toFixed(2)}`,
      },
    ];
    if (Number(invoice.tax_amount) > 0) {
      summaryRows.push({
        label: "GST / Tax",
        value: `${currencySymbol}${Number(invoice.tax_amount).toFixed(2)}`,
      });
    }
    if (Number(invoice.registration_fee) > 0) {
      summaryRows.push({
        label: "Packaging / Handling Fee",
        value: `${currencySymbol}${Number(invoice.registration_fee).toFixed(2)}`,
      });
    }
    if (Number(invoice.discount_amount) > 0) {
      summaryRows.push({
        label: "Discount",
        value: `-${currencySymbol}${Number(invoice.discount_amount).toFixed(2)}`,
        tone: "discount",
      });
    }

    printBillingInvoice({
      hospitalName: hname,
      invoiceTitle: "Pharmacy Tax Invoice",
      invoice,
      currencySymbol,
      timezone,
      downloadAsPdf,
      columns: {
        desc: "Medicine",
        col2: "Batch",
        col3: "Expiry",
        qtyOrDays: "Qty",
        rate: "Rate",
        tax: "GST",
        amount: "Amount",
      },
      lines,
      summaryRows,
    });
  };

  return (
    <div className="space-y-6">
      <BillingFeedbackBanner
        successMsg={successMsg}
        errorMsg={errorMsg}
        onClearSuccess={() => setSuccessMsg("")}
        onClearError={() => setErrorMsg("")}
      />

      {/* KPI Summary Strip */}
      <BillingKpiStrip cards={kpiCards} />

      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-gray-200 dark:border-gray-800">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => {
              setActiveCheckout(null);
              setActiveTab("unbilled");
            }}
            className={`px-4 py-3 text-sm font-semibold border-b-2 transition ${
              activeTab === "unbilled" && !activeCheckout
                ? "border-brand-500 text-brand-600 dark:text-brand-400"
                : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
          >
            Unbilled Queue ({pendingDispensings.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveCheckout(null);
              setActiveTab("invoices");
            }}
            className={`px-4 py-3 text-sm font-semibold border-b-2 transition ${
              activeTab === "invoices" && !activeCheckout
                ? "border-brand-500 text-brand-600 dark:text-brand-400"
                : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
          >
            Invoices &amp; History ({invoices.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadData(false)}
          className="mb-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          Refresh
        </button>
      </div>

      {activeCheckout ? (
        <div className={billingCardClass}>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4 dark:border-gray-800">
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Checkout Pharmacy Bill
              </h2>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Review dispensed batches, GST breakdown, and apply permitted discounts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveCheckout(null)}
              className={billingSecondaryBtnClass}
            >
              Back to Queue
            </button>
          </div>

          <div className="mx-auto max-w-4xl space-y-5">
            {/* Patient Info & Medicine Lines */}
            <div className={`${billingSubCardClass} space-y-4`}>
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Patient</p>
                  <p className="mt-0.5 font-semibold text-gray-900 dark:text-white">
                    {activeCheckout.patient_name}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Phone</p>
                  <p className="mt-0.5 font-medium text-gray-800 dark:text-gray-200">
                    {activeCheckout.patient_phone || "—"}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Token</p>
                  <p className="mt-0.5 font-mono font-semibold text-gray-900 dark:text-white">
                    {activeCheckout.token_number}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Dispense Status</p>
                  <div className="mt-0.5">
                    <BillingStatusBadge
                      status={activeCheckout.dispense_status || "Dispensed"}
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                <table className="min-w-full text-xs text-gray-700 dark:text-gray-300">
                  <thead className="bg-gray-100/80 dark:bg-white/[0.03]">
                    <tr>
                      <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Medicine
                      </th>
                      <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Batch / Exp
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Qty
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Rate
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        GST %
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Line Total
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                    {phMedicineLines.map((line, idx) => {
                      const calc = resolveLineNumbers(line);
                      return (
                        <tr key={idx}>
                          <td className="px-3 py-2.5 font-medium text-gray-900 dark:text-white">
                            <div>{line.medicineName || "—"}</div>
                            {(line.genericName || line.manufacturer || line.strength) && (
                              <div className="text-[11px] font-normal text-gray-500 dark:text-gray-400">
                                {[line.genericName, line.manufacturer, line.strength]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-gray-700 dark:text-gray-300">
                            <div>{line.batchNo || "—"}</div>
                            {line.expiryDate && (
                              <div className="text-gray-500 dark:text-gray-400">
                                Exp: {formatDateOnly(line.expiryDate)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">{calc.qty}</td>
                          <td className="px-3 py-2.5 text-right">
                            {calc.perUnit > 0 ? formatCurrency(calc.perUnit) : "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right">{calc.taxPct}%</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-gray-900 dark:text-white">
                            {formatCurrency(calc.lineTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Discounts & Payment */}
            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-3.5 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/40">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Discounts &amp; Adjustments
                </h3>

                {phDiscountWarning && (
                  <div className="rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs text-warning-800 dark:border-warning-800/40 dark:bg-warning-950/30 dark:text-warning-300">
                    {phDiscountWarning}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                    Discount Schema
                  </label>
                  <select
                    disabled={Boolean(phDiscountWarning)}
                    value={phSelectedDiscountId}
                    onChange={(e) => handleSelectDiscountPreset(e.target.value)}
                    className={billingSelectClass}
                  >
                    <option value="None">No Discount</option>
                    {activeDiscounts.map((d) => (
                      <option key={d.id} value={String(d.id)}>
                        {d.name} ({d.value}
                        {(d.discountType ?? d.discount_type ?? "")
                          .toLowerCase()
                          .includes("percent")
                          ? "%"
                          : ` ${currencySymbol}`}
                        )
                      </option>
                    ))}
                    <option value="Custom">Custom Discount</option>
                  </select>
                </div>

                {phSelectedDiscountId !== "None" && !phDiscountWarning && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={phDiscountType}
                      onChange={(e) =>
                        setPhDiscountType(e.target.value as "Amount" | "Percent")
                      }
                      className={billingSelectClass}
                    >
                      <option value="Amount">Fixed ({currencySymbol})</option>
                      <option value="Percent">Percent (%)</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={phDiscountInput}
                      onChange={(e) =>
                        setPhDiscountInput(Math.max(0, Number(e.target.value) || 0))
                      }
                      className={billingInputClass}
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                      Extra Bill Tax (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={phExtraTaxPercent}
                      onChange={(e) =>
                        setPhExtraTaxPercent(
                          Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        )
                      }
                      className={billingInputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                      Handling Fee ({currencySymbol})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={phAdditionalFee}
                      onChange={(e) =>
                        setPhAdditionalFee(Math.max(0, Number(e.target.value) || 0))
                      }
                      className={billingInputClass}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3.5 rounded-xl border border-brand-100 bg-brand-25/60 p-4 dark:border-gray-800 dark:bg-gray-900/60">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Payment Details
                </h3>
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                    Payment Method
                  </span>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {PAYMENT_METHODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMethod(m)}
                        className={`rounded-xl border py-2 text-xs font-semibold transition ${
                          paymentMethod === m
                            ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-500/15 dark:text-brand-300"
                            : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {paymentMethod !== "Cash" && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                      Transaction / Reference ID
                    </label>
                    <input
                      type="text"
                      placeholder="Enter card / UPI / insurance ref ID"
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value)}
                      className={billingInputClass}
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                    Billing Remarks
                  </label>
                  <input
                    type="text"
                    placeholder="Optional billing remarks"
                    value={phBillingRemarks}
                    onChange={(e) => setPhBillingRemarks(e.target.value)}
                    className={billingInputClass}
                  />
                </div>
              </div>
            </div>

            {/* Totals & Buttons */}
            <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50/70 p-4 text-sm dark:border-gray-800 dark:bg-gray-900/50">
              <div className="flex justify-between text-gray-600 dark:text-gray-400">
                <span>Taxable Value (Excl. GST)</span>
                <span>{formatCurrency(billingCalculations.taxableSubtotal)}</span>
              </div>
              {billingCalculations.includedTax > 0 && (
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Included GST (from Pricing)</span>
                  <span>{formatCurrency(billingCalculations.includedTax)}</span>
                </div>
              )}
              {billingCalculations.returnedOffset > 0 && (
                <div className="flex justify-between text-warning-600 dark:text-warning-400">
                  <span>Less Returned Medicines</span>
                  <span>-{formatCurrency(billingCalculations.returnedOffset)}</span>
                </div>
              )}
              {billingCalculations.discountAmount > 0 && (
                <div className="flex justify-between text-error-600 dark:text-error-400">
                  <span>Discount</span>
                  <span>-{formatCurrency(billingCalculations.discountAmount)}</span>
                </div>
              )}
              {billingCalculations.additionalTax > 0 && (
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Additional Bill Tax ({phExtraTaxPercent}%)</span>
                  <span>{formatCurrency(billingCalculations.additionalTax)}</span>
                </div>
              )}
              {billingCalculations.additionalFee > 0 && (
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Packaging / Handling Fee</span>
                  <span>{formatCurrency(billingCalculations.additionalFee)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-gray-200 pt-2.5 text-lg font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                <span>Total Payable</span>
                <span className="text-brand-600 dark:text-brand-400">
                  {formatCurrency(billingCalculations.payable)}
                </span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void handleFinalizeInvoice("Paid")}
                disabled={isSubmitting}
                className={`${billingSuccessBtnClass} py-3 text-sm`}
              >
                {isSubmitting ? "Processing..." : "Approve & Pay (Finalize)"}
              </button>
              <button
                type="button"
                onClick={() => void handleFinalizeInvoice("Pending")}
                disabled={isSubmitting}
                className={`${billingSecondaryBtnClass} py-3 text-sm`}
              >
                {isSubmitting ? "Saving Draft..." : "Save as Draft (Pay Later)"}
              </button>
            </div>
          </div>
        </div>
      ) : activeTab === "unbilled" ? (
        <div className={billingCardClass}>
          <div className="mb-4 flex flex-col gap-3 border-b border-gray-100 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-gray-800">
            <div>
              <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                Unbilled Pharmacy Dispensings
              </h3>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Dispensed medicine orders awaiting billing. Click any row or Checkout to invoice.
              </p>
            </div>
            <input
              type="text"
              placeholder="Filter by patient, phone, token..."
              value={unbilledSearch}
              onChange={(e) => setUnbilledSearch(e.target.value)}
              className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-gray-900 placeholder:text-gray-400 outline-none focus:border-brand-500 sm:w-64 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
            />
          </div>

          {isLoading ? (
            <p className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
              Loading unbilled pharmacy dispensings...
            </p>
          ) : filteredPending.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
              {unbilledSearch
                ? "No unbilled dispensings match your filter."
                : "No completed pharmacy dispensing records waiting for billing."}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
              <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                <thead className="bg-gray-50 dark:bg-white/[0.02]">
                  <tr>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Patient
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Dispensing Token
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Status
                    </th>
                    <th className="px-3.5 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Net Amount
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Dispensed On
                    </th>
                    <th className="px-3.5 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                  {filteredPending.map((d) => {
                    const net = Math.max(
                      0,
                      round2(
                        (Number(d.billing_amount ?? 0) || 0) -
                          (Number(d.returned_amount ?? 0) || 0),
                      ),
                    );
                    return (
                      <tr
                        key={d.id}
                        onClick={() => void handleOpenBilling(d)}
                        className="cursor-pointer transition hover:bg-gray-50 dark:hover:bg-white/[0.03]"
                      >
                        <td className="px-3.5 py-3">
                          <div className="font-semibold text-gray-900 dark:text-white">
                            {d.patient_name}
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-gray-400">
                            {d.patient_phone || "—"}
                          </div>
                        </td>
                        <td className="px-3.5 py-3 font-mono text-gray-700 dark:text-gray-300">
                          {d.token_number}
                        </td>
                        <td className="px-3.5 py-3">
                          <BillingStatusBadge
                            status={d.dispense_status || "Dispensed"}
                          />
                        </td>
                        <td className="px-3.5 py-3 text-right font-bold text-gray-900 dark:text-white">
                          {formatCurrency(net)}
                        </td>
                        <td className="px-3.5 py-3 text-gray-500 dark:text-gray-400">
                          {formatBillingDate(d.created_at, true, timezone)}
                        </td>
                        <td className="px-3.5 py-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleOpenBilling(d);
                            }}
                            className="rounded-lg bg-brand-500 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-brand-600"
                          >
                            Checkout
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className={billingCardClass}>
          <div className="mb-5 flex flex-col gap-3 border-b border-gray-100 pb-4 lg:flex-row lg:items-center lg:justify-between dark:border-gray-800">
            <div className="flex flex-wrap items-center gap-2.5">
              <BillingDateFilter
                selectedDate={selectedDate}
                todayDate={todayDate}
                onChangeDate={setSelectedDate}
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  placeholder="Search invoice, patient, phone, token..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void loadData()}
                  className="h-10 w-56 rounded-xl border border-gray-300 bg-white px-3 text-xs text-gray-900 placeholder:text-gray-400 outline-none focus:border-brand-500 sm:w-64 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
                />
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className={billingPrimaryBtnClass}
                >
                  Search
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(["ALL", "Paid", "Pending", "Cancelled"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    statusFilter === st
                      ? "bg-brand-500 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                  }`}
                >
                  {st === "ALL" ? "All" : st === "Pending" ? "Drafts" : st}
                </button>
              ))}
            </div>
          </div>

          {isLoading ? (
            <p className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
              Loading pharmacy invoices...
            </p>
          ) : filteredInvoices.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
              {selectedDate && !searchQuery
                ? `No pharmacy invoices found for ${formatBillingDate(selectedDate)}. Try clicking "All Dates".`
                : "No pharmacy invoices match the current filters."}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
              <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                <thead className="bg-gray-50 dark:bg-white/[0.02]">
                  <tr>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Invoice No
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Patient
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Token
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Date &amp; Time
                    </th>
                    <th className="px-3.5 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Payable
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Status
                    </th>
                    <th className="px-3.5 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                  {filteredInvoices.map((inv) => (
                    <tr
                      key={inv.id}
                      onClick={() => setViewInvoiceModal(inv)}
                      className="cursor-pointer transition hover:bg-gray-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="px-3.5 py-3 font-mono font-semibold text-gray-900 dark:text-white">
                        {inv.invoice_number}
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="font-medium text-gray-900 dark:text-white">
                          {inv.patient_name}
                        </div>
                        <div className="text-[11px] text-gray-500 dark:text-gray-400">
                          {inv.patient_phone || "—"}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 font-mono text-gray-700 dark:text-gray-300">
                        {inv.token_number}
                      </td>
                      <td className="px-3.5 py-3 text-gray-500 dark:text-gray-400">
                        {formatBillingDate(inv.created_at, true, timezone)}
                      </td>
                      <td className="px-3.5 py-3 text-right font-bold text-gray-900 dark:text-white">
                        {formatCurrency(Number(inv.payable_amount ?? 0))}
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex flex-col items-start gap-0.5">
                          <BillingStatusBadge status={inv.payment_status} />
                          {inv.payment_method && (
                            <span className="text-[10px] text-gray-500 dark:text-gray-400">
                              via {inv.payment_method}
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="px-3.5 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewInvoiceModal(inv)}
                            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrint(inv, false)}
                            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
                          >
                            Print
                          </button>
                          {inv.payment_status === "Pending" && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentMethod("Cash");
                                  setTransactionId("");
                                  setPayingDraft(inv);
                                }}
                                className="rounded-lg bg-success-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-success-700"
                              >
                                Pay
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCancelDraft(inv)}
                                className={billingDangerGhostBtnClass}
                              >
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Pay Draft Modal */}
      {payingDraft && (
        <PayDraftModal
          invoice={payingDraft}
          paymentMethod={paymentMethod}
          transactionId={transactionId}
          isSubmitting={isSubmitting}
          formatCurrency={formatCurrency}
          onChangeMethod={setPaymentMethod}
          onChangeTransactionId={setTransactionId}
          onConfirm={() => void handlePayDraft()}
          onClose={() => setPayingDraft(null)}
        />
      )}

      {/* Invoice Detail Modal */}
      {viewInvoiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/60 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-theme-xl dark:border-gray-800 dark:bg-gray-900">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4 dark:border-gray-800">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white">
                  Pharmacy Tax Invoice
                </h3>
                <p className="font-mono text-xs text-gray-500 dark:text-gray-400">
                  {viewInvoiceModal.invoice_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewInvoiceModal(null)}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-white"
              >
                ×
              </button>
            </div>
            <div className="max-h-[80vh] space-y-4 overflow-y-auto p-5">
              <div className="flex flex-wrap justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
                <div className="space-y-0.5">
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {viewInvoiceModal.patient_name}
                  </p>
                  <p>Phone: {viewInvoiceModal.patient_phone || "—"}</p>
                  <p>Token: {viewInvoiceModal.token_number}</p>
                </div>
                <div className="space-y-1 text-right">
                  <p>
                    Issued: {formatBillingDate(viewInvoiceModal.created_at, true, timezone)}
                  </p>
                  <div>
                    <BillingStatusBadge status={viewInvoiceModal.payment_status} />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-gray-200 bg-gray-50/70 dark:border-gray-800 dark:bg-gray-950/40">
                <table className="min-w-full text-xs text-gray-700 dark:text-gray-300">
                  <thead className="bg-gray-100/80 dark:bg-white/[0.03]">
                    <tr>
                      <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Medicine
                      </th>
                      <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Batch
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Qty
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Rate
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        GST %
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                    {(() => {
                      let items: MedicineLine[] = [];
                      try {
                        const parsed = JSON.parse(viewInvoiceModal.details || "{}") as {
                          medicines?: MedicineLine[];
                        };
                        items = parsed.medicines || [];
                      } catch {
                        items = [];
                      }
                      if (items.length === 0) {
                        return (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-3 py-4 text-center text-gray-500 dark:text-gray-400"
                            >
                              No itemized medicine lines stored on this invoice.
                            </td>
                          </tr>
                        );
                      }
                      return items.map((line, idx) => {
                        const calc = resolveLineNumbers(line);
                        return (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-medium text-gray-900 dark:text-white">
                              {line.medicineName || "—"}
                            </td>
                            <td className="px-3 py-2 font-mono text-gray-600 dark:text-gray-400">
                              {line.batchNo || "—"}
                            </td>
                            <td className="px-3 py-2 text-right">{calc.qty}</td>
                            <td className="px-3 py-2 text-right">
                              {calc.perUnit > 0 ? formatCurrency(calc.perUnit) : "—"}
                            </td>
                            <td className="px-3 py-2 text-right">{calc.taxPct}%</td>
                            <td className="px-3 py-2 text-right font-semibold text-gray-900 dark:text-white">
                              {formatCurrency(calc.lineTotal)}
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1.5 border-t border-dashed border-gray-200 pt-3 text-xs dark:border-gray-800">
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Taxable Subtotal</span>
                  <span>{formatCurrency(Number(viewInvoiceModal.subtotal ?? 0))}</span>
                </div>
                {Number(viewInvoiceModal.tax_amount) > 0 && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>GST / Tax</span>
                    <span>{formatCurrency(Number(viewInvoiceModal.tax_amount))}</span>
                  </div>
                )}
                {Number(viewInvoiceModal.registration_fee) > 0 && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>Packaging / Handling Fee</span>
                    <span>
                      {formatCurrency(Number(viewInvoiceModal.registration_fee))}
                    </span>
                  </div>
                )}
                {Number(viewInvoiceModal.discount_amount) > 0 && (
                  <div className="flex justify-between text-error-600 dark:text-error-400">
                    <span>Discount</span>
                    <span>
                      -{formatCurrency(Number(viewInvoiceModal.discount_amount))}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-gray-200 pt-2 text-sm font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                  <span>Grand Total</span>
                  <span>
                    {formatCurrency(Number(viewInvoiceModal.payable_amount ?? 0))}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs dark:border-gray-800 dark:bg-gray-950/50">
                <div className="grid grid-cols-2 gap-1.5 text-gray-600 dark:text-gray-400">
                  <p>Method: {viewInvoiceModal.payment_method || "—"}</p>
                  <p className="truncate">
                    Txn ID: {viewInvoiceModal.transaction_id || "—"}
                  </p>
                  {viewInvoiceModal.remarks && (
                    <p className="col-span-2">Remarks: {viewInvoiceModal.remarks}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handlePrint(viewInvoiceModal, false)}
                    className={billingSecondaryBtnClass}
                  >
                    Print Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrint(viewInvoiceModal, true)}
                    className={billingSecondaryBtnClass}
                  >
                    Download PDF
                  </button>
                  {viewInvoiceModal.payment_status === "Pending" && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewInvoiceModal;
                        setViewInvoiceModal(null);
                        setPaymentMethod("Cash");
                        setTransactionId("");
                        setPayingDraft(target);
                      }}
                      className={billingSuccessBtnClass}
                    >
                      Pay Draft
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setViewInvoiceModal(null)}
                  className={billingPrimaryBtnClass}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

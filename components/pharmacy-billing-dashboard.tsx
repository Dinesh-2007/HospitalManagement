"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { useHospitalCurrency } from "./context/HospitalCurrencyContext";
import { formatDateOnly, formatDateTime } from "@/lib/date-format";
import {
  createInvoice,
  fetchFormRows,
  fetchInvoices,
  fetchPendingBillings,
  updateInvoicePayment,
} from "@/lib/api";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";

const PHARMACY_BILLING_TOPICS = ["pharmacy", "billing"] as const;

type MedicineLine = {
  itemCode?: string;
  medicineName?: string;
  genericName?: string;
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

type InvoiceRecord = {
  id: number;
  invoice_number: string;
  patient_name: string;
  patient_phone?: string;
  token_number: string;
  billing_type: string;
  subtotal: string | number;
  registration_fee?: string | number;
  tax_amount: string | number;
  discount_amount: string | number;
  payable_amount: string | number;
  payment_status: string;
  payment_method?: string;
  transaction_id?: string;
  doctor_name?: string;
  details?: string;
  remarks?: string;
  created_at: string;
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

type DiscountSchema = {
  id: number;
  name: string;
  discountType?: string;
  discount_type?: string;
  value: number | string;
  applyLevel?: string;
  apply_level?: string;
  couponCode?: string;
  coupon_code?: string;
};

function formatDisplayDate(
  dateValue: string | Date | undefined,
  includeTime = false,
  timezone?: string,
): string {
  return includeTime ? formatDateTime(dateValue, timezone) : formatDateOnly(dateValue);
}

function resolveLineNumbers(line: MedicineLine) {
  const qty = Number(line.receivedQty ?? line.prescribedQty ?? 0) || 0;
  const storedPerUnit = Number(line.perUnitPrice ?? 0) || 0;
  const storedTotal = Number(line.medicineAmount ?? 0) || 0;
  const perUnit =
    storedPerUnit > 0 ? storedPerUnit : qty > 0 ? storedTotal / qty : storedTotal;
  const lineTotal =
    storedTotal > 0 ? storedTotal : Math.round((perUnit * qty + Number.EPSILON) * 100) / 100;
  const taxPct = Number(line.taxPercent ?? 0) || 0;
  const lineTax =
    Number(line.taxAmount ?? 0) ||
    (taxPct > 0
      ? Math.round((lineTotal - lineTotal / (1 + taxPct / 100) + Number.EPSILON) * 100) / 100
      : 0);
  const lineTaxable =
    Number(line.lineSubtotal ?? 0) || Math.round((lineTotal - lineTax + Number.EPSILON) * 100) / 100;

  return { qty, perUnit, lineTotal, taxPct, lineTax, lineTaxable };
}

export function PharmacyBillingDashboard() {
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) || "HSMS");

  const { todayDate, timezone } = useHospitalTimezone();
  const { formatCurrency, currencySymbol } = useHospitalCurrency();

  const [pendingDispensings, setPendingDispensings] = useState<PendingDispensing[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [discounts, setDiscounts] = useState<DiscountSchema[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [activeTab, setActiveTab] = useState<"unbilled" | "invoices">("unbilled");
  const [selectedDate, setSelectedDate] = useState(() => todayDate);

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null);

  const [activeCheckout, setActiveCheckout] = useState<PendingDispensing | null>(null);
  const [payingDraft, setPayingDraft] = useState<InvoiceRecord | null>(null);
  const [viewInvoiceModal, setViewInvoiceModal] = useState<InvoiceRecord | null>(null);

  const [phMedicineLines, setPhMedicineLines] = useState<MedicineLine[]>([]);
  const [phExtraTaxPercent, setPhExtraTaxPercent] = useState(0);
  const [phSelectedDiscountId, setPhSelectedDiscountId] = useState<string>("None");
  const [phDiscountWarning, setPhDiscountWarning] = useState("");
  const [phDiscountType, setPhDiscountType] = useState<"Amount" | "Percent">("Amount");
  const [phDiscountInput, setPhDiscountInput] = useState(0);
  const [phAdditionalFee, setPhAdditionalFee] = useState(0);
  const [phBillingRemarks, setPhBillingRemarks] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [paymentMethod, setPaymentMethod] = useState<"Card" | "UPI" | "Cash" | "Insurance">("Cash");
  const [transactionId, setTransactionId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setIsLoading(true);
        setErrorMsg("");
      }
      try {
        const [pendingData, invData, discRows] = await Promise.all([
          fetchPendingBillings<Record<string, unknown>, PendingDispensing>(hname),
          fetchInvoices<InvoiceRecord>(hname),
          fetchFormRows<DiscountSchema>(hname, "discount_schema").catch(() => []),
        ]);
        setPendingDispensings(pendingData.pendingDispensings || []);
        const phInvoices = (invData.invoices || []).filter(
          (i) => i.billing_type === "Pharmacy",
        );
        setInvoices(phInvoices);
        setDiscounts(discRows);
      } catch (err) {
        console.error(err);
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : "Failed to load data.");
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [hname],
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

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (searchQuery.trim().length > 0) return true;
      const invDate = inv.created_at ? inv.created_at.slice(0, 10) : "";
      return invDate === selectedDate;
    });
  }, [invoices, selectedDate, searchQuery]);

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

    let lines: MedicineLine[] = [];
    try {
      lines = JSON.parse(d.medicine_lines || "[]") as MedicineLine[];
      if (!Array.isArray(lines)) lines = [];
    } catch {
      lines = [];
    }
    setPhMedicineLines(lines);

    try {
      const discountCheckData = await fetchInvoices<InvoiceRecord>(hname);
      const matchingInvoices = (discountCheckData.invoices || []).filter(
        (inv) =>
          inv.token_number === d.token_number && Number(inv.discount_amount) > 0,
      );
      if (matchingInvoices.length > 0) {
        setPhDiscountWarning(
          "A visit-level discount was already applied to another invoice for this visit. Additional discounts cannot be applied.",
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
    const found = discounts.find((d) => String(d.id) === value);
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

    const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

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
      discountAmount = Math.min(discountAmount, netBaseTotal);
    }

    const afterDiscount = Math.max(0, round2(netBaseTotal - discountAmount));
    const additionalTax =
      phExtraTaxPercent > 0
        ? round2((afterDiscount * phExtraTaxPercent) / 100)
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
      const data = await createInvoice<InvoiceRecord>(hname, {
        patientName: activeCheckout.patient_name,
        patientPhone: activeCheckout.patient_phone,
        patientId: activeCheckout.patient_id,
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
            ? transactionId || `TXN-${Date.now().toString().slice(-6)}`
            : null,
        remarks: phBillingRemarks,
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
      const data = await updateInvoicePayment<InvoiceRecord>(hname, {
        id: payingDraft.id,
        paymentStatus: "Paid",
        paymentMethod,
        transactionId:
          transactionId || `TXN-${Date.now().toString().slice(-6)}`,
      });

      setSuccessMsg(
        `Draft pharmacy invoice ${data.invoice.invoice_number} checked out successfully.`,
      );
      setPayingDraft(null);
      setSelectedInvoiceId(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedInvoiceItem = useMemo(
    () => invoices.find((i) => i.id === selectedInvoiceId) || null,
    [invoices, selectedInvoiceId],
  );

  const handlePrint = (invoice: InvoiceRecord, downloadAsPdf = false) => {
    const printWindow = window.open("", "", "width=820,height=680");
    if (!printWindow) return;

    let items: MedicineLine[] = [];
    try {
      const parsed = JSON.parse(invoice.details || "{}") as {
        medicines?: MedicineLine[];
      };
      items = Array.isArray(parsed.medicines) ? parsed.medicines : [];
    } catch {
      items = [];
    }

    const itemsRowsHtml = items
      .map((line) => {
        const calc = resolveLineNumbers(line);
        return `
          <tr>
            <td style="padding:6px 4px;border-bottom:1px solid #eee;">
              <strong>${line.medicineName || "Medicine"}</strong>
              ${line.genericName || line.strength ? `<div style="font-size:11px;color:#666;">${[line.genericName, line.strength].filter(Boolean).join(" · ")}</div>` : ""}
            </td>
            <td style="padding:6px 4px;border-bottom:1px solid #eee;">${line.batchNo || "—"}</td>
            <td style="padding:6px 4px;border-bottom:1px solid #eee;">${line.expiryDate ? formatDateOnly(line.expiryDate) : "—"}</td>
            <td style="padding:6px 4px;border-bottom:1px solid #eee;text-align:right;">${calc.qty}</td>
            <td style="padding:6px 4px;border-bottom:1px solid #eee;text-align:right;">${currencySymbol}${calc.perUnit.toFixed(2)}</td>
            <td style="padding:6px 4px;border-bottom:1px solid #eee;text-align:right;">${calc.taxPct}%</td>
            <td style="padding:6px 4px;border-bottom:1px solid #eee;text-align:right;font-weight:bold;">${currencySymbol}${calc.lineTotal.toFixed(2)}</td>
          </tr>`;
      })
      .join("");

    const html = `
      <html>
        <head>
          <title>${downloadAsPdf ? "Download PDF" : "Print Invoice"} - ${invoice.invoice_number}</title>
          <style>
            body { font-family: sans-serif; padding: 24px; color: #222; }
            .header { text-align: center; border-bottom: 2px solid #eee; padding-bottom: 10px; margin-bottom: 18px; }
            .row { display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px; }
            .bold { font-weight: bold; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; margin: 16px 0; }
            th { text-align: left; border-bottom: 2px solid #ddd; padding: 6px 4px; background: #f8f9fa; }
            .total { font-size: 17px; border-top: 2px solid #ddd; padding-top: 10px; margin-top: 12px; }
          </style>
        </head>
        <body>
          <div class="header">
            <h2>PHARMACY TAX INVOICE</h2>
            <p>${invoice.invoice_number}</p>
            <p>Date: ${formatDateTime(invoice.created_at, timezone)}</p>
          </div>
          <div class="row">
            <div>
              <p class="bold">Patient Information:</p>
              <p>Name: ${invoice.patient_name}</p>
              <p>Token: ${invoice.token_number}</p>
              ${invoice.patient_phone ? `<p>Phone: ${invoice.patient_phone}</p>` : ""}
            </div>
            <div>
              <p class="bold">Payment:</p>
              <p>Status: ${invoice.payment_status}</p>
              <p>Method: ${invoice.payment_method || "N/A"}</p>
            </div>
          </div>
          ${
            items.length > 0
              ? `<table>
                  <thead>
                    <tr>
                      <th>Medicine</th>
                      <th>Batch</th>
                      <th>Expiry</th>
                      <th style="text-align:right;">Qty</th>
                      <th style="text-align:right;">Rate</th>
                      <th style="text-align:right;">GST</th>
                      <th style="text-align:right;">Amount</th>
                    </tr>
                  </thead>
                  <tbody>${itemsRowsHtml}</tbody>
                </table>`
              : ""
          }
          <div style="margin-top:16px;">
            <div class="row"><span>Taxable Value</span><span>${currencySymbol}${Number(invoice.subtotal).toFixed(2)}</span></div>
            ${Number(invoice.tax_amount) > 0 ? `<div class="row"><span>GST / Tax</span><span>${currencySymbol}${Number(invoice.tax_amount).toFixed(2)}</span></div>` : ""}
            ${Number(invoice.registration_fee) > 0 ? `<div class="row"><span>Additional Fee</span><span>${currencySymbol}${Number(invoice.registration_fee).toFixed(2)}</span></div>` : ""}
            ${Number(invoice.discount_amount) > 0 ? `<div class="row" style="color:#c00;"><span>Discount</span><span>-${currencySymbol}${Number(invoice.discount_amount).toFixed(2)}</span></div>` : ""}
            <div class="row total bold"><span>Grand Total</span><span>${currencySymbol}${Number(invoice.payable_amount).toFixed(2)}</span></div>
          </div>
          ${invoice.remarks ? `<p style="margin-top:14px;font-size:12px;">Remarks: ${invoice.remarks}</p>` : ""}
          <div style="margin-top:32px;text-align:center;font-size:12px;color:#777;">
            <p>Thank you for visiting.</p>
            ${downloadAsPdf ? '<p style="margin-top:12px;font-weight:bold;color:#000;">Select "Save as PDF" in your print dialog.</p>' : ""}
          </div>
        </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 250);
  };

  return (
    <div className="space-y-6">
      {successMsg && (
        <div className="rounded-xl bg-green-50 p-4 text-sm font-semibold text-green-700 dark:bg-green-950/20 dark:text-green-400">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl bg-red-50 p-4 text-sm font-semibold text-red-700 dark:bg-red-950/20 dark:text-red-400">
          {errorMsg}
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-gray-200 dark:border-gray-800">
        <button
          onClick={() => setActiveTab("unbilled")}
          className={`px-5 py-3 text-sm font-semibold border-b-2 transition ${
            activeTab === "unbilled"
              ? "border-brand-500 text-brand-600 dark:text-brand-400"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          Unbilled Queue ({pendingDispensings.length})
        </button>
        <button
          onClick={() => setActiveTab("invoices")}
          className={`px-5 py-3 text-sm font-semibold border-b-2 transition ${
            activeTab === "invoices"
              ? "border-brand-500 text-brand-600 dark:text-brand-400"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          Invoices / History
        </button>
      </div>

      {activeCheckout ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-950">
          <div className="mb-6 flex items-center justify-between border-b border-slate-100 pb-4 dark:border-gray-800">
            <div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                Checkout Pharmacy Bill
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Review dispensed batches, GST breakdown, and apply permitted discounts.
              </p>
            </div>
            <button
              onClick={() => setActiveCheckout(null)}
              className="text-sm font-semibold text-gray-500 hover:text-gray-700 dark:hover:text-white"
            >
              Cancel Checkout
            </button>
          </div>

          <div className="mx-auto max-w-4xl space-y-6">
            {/* Patient Info & Line Table */}
            <div className="space-y-4 rounded-2xl border border-slate-100 bg-slate-50 p-4 dark:border-gray-800 dark:bg-gray-900/50">
              <div className="grid grid-cols-2 gap-2 text-xs text-gray-600 dark:text-gray-400 sm:grid-cols-4">
                <p>
                  Patient:{" "}
                  <strong className="text-gray-900 dark:text-white">
                    {activeCheckout.patient_name}
                  </strong>
                </p>
                <p>
                  Phone:{" "}
                  <strong className="text-gray-900 dark:text-white">
                    {activeCheckout.patient_phone || "—"}
                  </strong>
                </p>
                <p>
                  Token: <strong>{activeCheckout.token_number}</strong>
                </p>
                <p>
                  Status:{" "}
                  <strong>{activeCheckout.dispense_status || "Dispensed"}</strong>
                </p>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-gray-800">
                <table className="min-w-full text-xs text-slate-700 dark:text-slate-300">
                  <thead className="bg-slate-100 dark:bg-white/[0.03]">
                    <tr>
                      <th className="px-3 py-2 text-left">Medicine</th>
                      <th className="px-3 py-2 text-left">Batch / Exp</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Rate</th>
                      <th className="px-3 py-2 text-right">GST %</th>
                      <th className="px-3 py-2 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                    {phMedicineLines.map((line, idx) => {
                      const calc = resolveLineNumbers(line);
                      return (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-medium">
                            <div>{line.medicineName || "—"}</div>
                            {(line.genericName || line.strength) && (
                              <div className="text-[11px] text-slate-500">
                                {[line.genericName, line.strength]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px]">
                            <div>{line.batchNo || "—"}</div>
                            {line.expiryDate && (
                              <div className="text-slate-500">
                                Exp: {formatDateOnly(line.expiryDate)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">{calc.qty}</td>
                          <td className="px-3 py-2 text-right">
                            {calc.perUnit > 0 ? formatCurrency(calc.perUnit) : "—"}
                          </td>
                          <td className="px-3 py-2 text-right">{calc.taxPct}%</td>
                          <td className="px-3 py-2 text-right font-semibold">
                            {formatCurrency(calc.lineTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Discounts & Adjustments */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-gray-800">
                <h3 className="text-sm font-bold text-gray-800 dark:text-white">
                  Discounts &amp; Adjustments
                </h3>

                {phDiscountWarning && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-300">
                    {phDiscountWarning}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-500">
                    Discount Schema
                  </label>
                  <select
                    disabled={Boolean(phDiscountWarning)}
                    value={phSelectedDiscountId}
                    onChange={(e) => handleSelectDiscountPreset(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  >
                    <option value="None">No Discount</option>
                    {discounts.map((d) => (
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
                      className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                    >
                      <option value="Amount">Fixed ({currencySymbol})</option>
                      <option value="Percent">Percent (%)</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={phDiscountInput}
                      onChange={(e) => setPhDiscountInput(Number(e.target.value) || 0)}
                      className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-500">
                      Extra Bill Tax %
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={phExtraTaxPercent}
                      onChange={(e) =>
                        setPhExtraTaxPercent(Number(e.target.value) || 0)
                      }
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-500">
                      Packaging / Handling Fee
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={phAdditionalFee}
                      onChange={(e) =>
                        setPhAdditionalFee(Number(e.target.value) || 0)
                      }
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Payment Gateway */}
              <div className="space-y-3 rounded-2xl border border-brand-100 bg-brand-50/50 p-4 dark:border-gray-800 dark:bg-slate-900/60">
                <h3 className="text-sm font-bold text-gray-800 dark:text-white">
                  Payment Details
                </h3>
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-gray-500">
                    Payment Method
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {(["Cash", "Card", "UPI", "Insurance"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMethod(m)}
                        className={`rounded-lg border py-2 text-xs font-semibold transition ${
                          paymentMethod === m
                            ? "border-brand-500 bg-brand-50 text-brand-600 dark:bg-brand-950/20 dark:text-brand-400"
                            : "border-slate-200 text-gray-600 hover:bg-slate-50 dark:border-gray-800 dark:text-gray-400"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {paymentMethod !== "Cash" && (
                  <input
                    type="text"
                    placeholder="Transaction / Ref ID"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  />
                )}

                <input
                  type="text"
                  placeholder="Optional billing remarks"
                  value={phBillingRemarks}
                  onChange={(e) => setPhBillingRemarks(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                />
              </div>
            </div>

            {/* Totals & Buttons */}
            <div className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50/50 p-4 text-sm dark:border-gray-800 dark:bg-gray-900/30">
              <div className="flex justify-between text-gray-600 dark:text-gray-400">
                <span>Taxable Value (Excl. GST):</span>
                <span>{formatCurrency(billingCalculations.taxableSubtotal)}</span>
              </div>
              {billingCalculations.includedTax > 0 && (
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Included GST (from Pricing):</span>
                  <span>{formatCurrency(billingCalculations.includedTax)}</span>
                </div>
              )}
              {billingCalculations.returnedOffset > 0 && (
                <div className="flex justify-between text-amber-600">
                  <span>Less Returned Medicines:</span>
                  <span>-{formatCurrency(billingCalculations.returnedOffset)}</span>
                </div>
              )}
              {billingCalculations.discountAmount > 0 && (
                <div className="flex justify-between text-red-500">
                  <span>Discount:</span>
                  <span>-{formatCurrency(billingCalculations.discountAmount)}</span>
                </div>
              )}
              {billingCalculations.additionalTax > 0 && (
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Additional Bill Tax ({phExtraTaxPercent}%):</span>
                  <span>{formatCurrency(billingCalculations.additionalTax)}</span>
                </div>
              )}
              {billingCalculations.additionalFee > 0 && (
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Additional Fee:</span>
                  <span>{formatCurrency(billingCalculations.additionalFee)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-lg font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                <span>Total Payable:</span>
                <span>{formatCurrency(billingCalculations.payable)}</span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                onClick={() => handleFinalizeInvoice("Paid")}
                disabled={isSubmitting}
                className="w-full rounded-xl bg-green-600 py-3 text-sm font-bold text-white transition hover:bg-green-700"
              >
                {isSubmitting ? "Processing..." : "Approve & Pay (Finalize)"}
              </button>
              <button
                onClick={() => handleFinalizeInvoice("Pending")}
                disabled={isSubmitting}
                className="w-full rounded-xl bg-slate-500 py-3 text-sm font-bold text-white transition hover:bg-slate-600"
              >
                {isSubmitting ? "Drafting..." : "Save as Draft (Pay Later)"}
              </button>
            </div>
          </div>
        </div>
      ) : activeTab === "unbilled" ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-950">
          <div className="mb-4 border-b border-slate-100 pb-4 dark:border-gray-800">
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">
              Unbilled Pharmacy Dispensings
            </h3>
            <p className="mt-0.5 text-xs text-gray-500">
              Click any row to open invoice checkout.
            </p>
          </div>

          {isLoading ? (
            <p className="text-xs text-gray-500">Loading dispensings...</p>
          ) : pendingDispensings.length === 0 ? (
            <p className="py-4 text-xs text-gray-500">
              No completed pharmacy dispensing records waiting for billing.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-gray-800">
              <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                <thead className="bg-slate-50 dark:bg-white/[0.02]">
                  <tr>
                    <th className="px-3 py-2 text-left">Patient Name</th>
                    <th className="px-3 py-2 text-left">Patient Phone</th>
                    <th className="px-3 py-2 text-left">Dispensing Token</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-right">Net Dispensed Amount</th>
                    <th className="px-3 py-2 text-left">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                  {pendingDispensings.map((d) => {
                    const net = Math.max(
                      0,
                      (Number(d.billing_amount ?? 0) || 0) -
                        (Number(d.returned_amount ?? 0) || 0),
                    );
                    return (
                      <tr
                        key={d.id}
                        onClick={() => handleOpenBilling(d)}
                        className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-gray-800/50"
                      >
                        <td className="px-3 py-2.5 font-semibold text-gray-900 dark:text-white">
                          {d.patient_name}
                        </td>
                        <td className="px-3 py-2.5 text-gray-700 dark:text-gray-300">
                          {d.patient_phone || "—"}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-gray-700 dark:text-gray-300">
                          {d.token_number}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-gray-800 dark:text-gray-300">
                            {d.dispense_status || "Dispensed"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-gray-900 dark:text-white">
                          {formatCurrency(net)}
                        </td>
                        <td className="px-3 py-2.5 text-slate-500">
                          {formatDisplayDate(d.created_at)}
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
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-950">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-gray-800">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setSelectedInvoiceId(null);
                }}
                className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
              />
              <input
                type="text"
                placeholder="Search Invoice No, Name, Phone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadData()}
                className="h-10 w-64 rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white"
              />
              <button
                onClick={() => void loadData()}
                className="h-10 rounded-xl bg-brand-500 px-4 text-xs font-bold text-white hover:bg-brand-600"
              >
                Search
              </button>
            </div>

            <div className="flex gap-2">
              <button
                disabled={!selectedInvoiceId}
                onClick={() =>
                  selectedInvoiceItem && setViewInvoiceModal(selectedInvoiceItem)
                }
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
              >
                View Details
              </button>
              <button
                disabled={!selectedInvoiceId || selectedInvoiceItem?.payment_status !== "Pending"}
                onClick={() =>
                  selectedInvoiceItem && setPayingDraft(selectedInvoiceItem)
                }
                className="rounded-xl bg-green-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Pay Selected Draft
              </button>
            </div>
          </div>

          {isLoading ? (
            <p className="text-xs text-gray-500">Loading invoices...</p>
          ) : filteredInvoices.length === 0 ? (
            <p className="text-xs text-gray-500">
              No pharmacy invoices generated on {formatDisplayDate(selectedDate)}.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-gray-800">
              <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
                <thead className="bg-slate-50 dark:bg-white/[0.02]">
                  <tr>
                    <th className="w-12 px-3 py-2 text-left">Select</th>
                    <th className="px-3 py-2 text-left">Invoice No</th>
                    <th className="px-3 py-2 text-left">Patient Name</th>
                    <th className="px-3 py-2 text-left">Token</th>
                    <th className="px-3 py-2 text-right">Payable</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-left">Method</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                  {filteredInvoices.map((inv) => (
                    <tr
                      key={inv.id}
                      onClick={() =>
                        setSelectedInvoiceId(selectedInvoiceId === inv.id ? null : inv.id)
                      }
                      className={`cursor-pointer transition hover:bg-slate-50 dark:hover:bg-gray-800/50 ${
                        selectedInvoiceId === inv.id
                          ? "bg-brand-50/70 dark:bg-brand-950/20"
                          : ""
                      }`}
                    >
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selectedInvoiceId === inv.id}
                          onChange={() => {}}
                          className="rounded border-slate-300 text-brand-500"
                        />
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-gray-900 dark:text-white">
                        {inv.invoice_number}
                      </td>
                      <td className="px-3 py-2.5">{inv.patient_name}</td>
                      <td className="px-3 py-2.5 font-mono">{inv.token_number}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-gray-900 dark:text-white">
                        {formatCurrency(Number(inv.payable_amount))}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            inv.payment_status === "Paid"
                              ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300"
                              : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                          }`}
                        >
                          {inv.payment_status === "Pending"
                            ? "Draft (Pending)"
                            : inv.payment_status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">{inv.payment_method || "—"}</td>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-gray-950">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-gray-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Pay Draft: {payingDraft.invoice_number}
              </h3>
              <button
                onClick={() => setPayingDraft(null)}
                className="text-lg font-bold text-gray-500 hover:text-gray-700"
              >
                &times;
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div className="rounded-2xl bg-slate-50 p-4 text-center dark:bg-slate-900/60">
                <p className="text-xs text-gray-500">Patient: {payingDraft.patient_name}</p>
                <p className="mt-1 text-3xl font-extrabold text-brand-600 dark:text-brand-400">
                  {formatCurrency(Number(payingDraft.payable_amount))}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(["Cash", "Card", "UPI", "Insurance"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`rounded-xl border py-2.5 text-sm font-semibold transition ${
                      paymentMethod === m
                        ? "border-brand-500 bg-brand-50 text-brand-600 dark:bg-brand-950/20"
                        : "border-slate-200 text-gray-600 dark:border-gray-800 dark:text-gray-400"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {paymentMethod !== "Cash" && (
                <input
                  type="text"
                  placeholder="Enter ref transaction ID"
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-gray-700 dark:bg-gray-900"
                />
              )}
              <button
                onClick={handlePayDraft}
                disabled={isSubmitting}
                className="w-full rounded-xl bg-green-600 py-3 text-sm font-bold text-white hover:bg-green-700"
              >
                {isSubmitting ? "Processing..." : "Confirm Payment (Paid)"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Detail Modal */}
      {viewInvoiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-gray-950">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-gray-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Tax Invoice: {viewInvoiceModal.invoice_number}
              </h3>
              <button
                onClick={() => setViewInvoiceModal(null)}
                className="text-lg font-bold text-gray-500 hover:text-gray-700"
              >
                &times;
              </button>
            </div>
            <div className="max-h-[80vh] overflow-y-auto space-y-4 p-5">
              <div className="flex justify-between text-xs text-gray-500">
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    Patient: {viewInvoiceModal.patient_name}
                  </p>
                  <p>Phone: {viewInvoiceModal.patient_phone || "—"}</p>
                  <p>Token: {viewInvoiceModal.token_number}</p>
                </div>
                <div className="text-right">
                  <p>Date: {formatDisplayDate(viewInvoiceModal.created_at, true, timezone)}</p>
                  <p>
                    Status: <strong>{viewInvoiceModal.payment_status}</strong>
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-100 bg-slate-50 dark:border-gray-800 dark:bg-slate-900/40">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-100 dark:bg-white/[0.03]">
                    <tr>
                      <th className="px-3 py-2 text-left">Medicine</th>
                      <th className="px-3 py-2 text-left">Batch</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Rate</th>
                      <th className="px-3 py-2 text-right">GST %</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-gray-800">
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
                      return items.map((line, idx) => {
                        const calc = resolveLineNumbers(line);
                        return (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-medium">
                              {line.medicineName || "—"}
                            </td>
                            <td className="px-3 py-2 font-mono">
                              {line.batchNo || "—"}
                            </td>
                            <td className="px-3 py-2 text-right">{calc.qty}</td>
                            <td className="px-3 py-2 text-right">
                              {calc.perUnit > 0 ? formatCurrency(calc.perUnit) : "—"}
                            </td>
                            <td className="px-3 py-2 text-right">{calc.taxPct}%</td>
                            <td className="px-3 py-2 text-right font-semibold">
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
                <div className="flex justify-between text-gray-500">
                  <span>Taxable Subtotal:</span>
                  <span>{formatCurrency(Number(viewInvoiceModal.subtotal))}</span>
                </div>
                {Number(viewInvoiceModal.tax_amount) > 0 && (
                  <div className="flex justify-between text-gray-500">
                    <span>GST / Tax:</span>
                    <span>{formatCurrency(Number(viewInvoiceModal.tax_amount))}</span>
                  </div>
                )}
                {Number(viewInvoiceModal.registration_fee) > 0 && (
                  <div className="flex justify-between text-gray-500">
                    <span>Additional Fee:</span>
                    <span>{formatCurrency(Number(viewInvoiceModal.registration_fee))}</span>
                  </div>
                )}
                {Number(viewInvoiceModal.discount_amount) > 0 && (
                  <div className="flex justify-between text-red-500">
                    <span>Discount:</span>
                    <span>-{formatCurrency(Number(viewInvoiceModal.discount_amount))}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-100 pt-1.5 text-sm font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                  <span>Grand Total:</span>
                  <span>{formatCurrency(Number(viewInvoiceModal.payable_amount))}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="flex gap-2">
                  <button
                    onClick={() => handlePrint(viewInvoiceModal, false)}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  >
                    Print Invoice
                  </button>
                  <button
                    onClick={() => handlePrint(viewInvoiceModal, true)}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  >
                    Download PDF
                  </button>
                </div>
                <button
                  onClick={() => setViewInvoiceModal(null)}
                  className="rounded-xl bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600"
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

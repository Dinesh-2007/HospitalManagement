"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { useHospitalCurrency } from "./context/HospitalCurrencyContext";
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

const DISCHARGE_BILLING_TOPICS = ["infrastructure", "billing"] as const;

type BedStayLine = {
  id?: number;
  bedName?: string;
  roomName?: string;
  wardName?: string;
  ratePerDay?: number;
  startAt?: string;
  endAt?: string | null;
  daysCount?: number;
  totalAmount?: number;
  status?: string;
};

type PendingDischarge = {
  id: number;
  patient_name: string;
  patient_phone?: string;
  patient_id?: string;
  bed_name?: string;
  room_name?: string;
  ward_name?: string;
  floor_name?: string;
  building_name?: string;
  allocated_at?: string;
  discharged_at?: string;
  billing_amount?: string | number;
  billing_lines?: BedStayLine[];
  stay_status?: string;
  status?: string;
  created_at?: string;
};

export function DischargeBillingDashboard() {
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) || "HSMS");

  const { todayDate, timezone } = useHospitalTimezone();
  const { formatCurrency, currencySymbol } = useHospitalCurrency();

  const [pendingDischarges, setPendingDischarges] = useState<
    PendingDischarge[]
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
    useState<PendingDischarge | null>(null);
  const [payingDraft, setPayingDraft] = useState<SharedInvoiceRecord | null>(
    null,
  );
  const [viewInvoiceModal, setViewInvoiceModal] =
    useState<SharedInvoiceRecord | null>(null);

  // Checkout adjustment states
  const [selectedDiscountId, setSelectedDiscountId] = useState<string>("None");
  const [discountWarning, setDiscountWarning] = useState("");
  const [discountType, setDiscountType] = useState<"Amount" | "Percent">(
    "Amount",
  );
  const [discountInput, setDiscountInput] = useState<number>(0);
  const [additionalFee, setAdditionalFee] = useState<number>(0);
  const [taxPercent, setTaxPercent] = useState<number>(0);
  const [billingRemarks, setBillingRemarks] = useState("");

  // Payment input states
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
          fetchPendingBillings<
            Record<string, unknown>,
            Record<string, unknown>,
            PendingDischarge
          >(hname),
          fetchInvoices<SharedInvoiceRecord>(hname, {
            billingType: "Discharge",
            search: queryToUse.trim() || undefined,
            limit: 250,
          }),
          fetchFormRows<DiscountSchemaRow>(hname, "discount_schema").catch(
            () => [],
          ),
        ]);
        setPendingDischarges(pendingData.pendingDischarges || []);
        setInvoices(invData.invoices || []);
        setDiscounts(discRows);
      } catch (err) {
        console.error(err);
        if (!silent) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Failed to load discharge billing.",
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

  useLiveRefresh(hname, DISCHARGE_BILLING_TOPICS, () => loadData(true), {
    paused: Boolean(activeCheckout || payingDraft),
  });

  const filteredPending = useMemo(() => {
    const q = unbilledSearch.trim().toLowerCase();
    if (!q) return pendingDischarges;
    return pendingDischarges.filter((d) =>
      [
        d.patient_name,
        d.patient_phone,
        d.patient_id,
        d.bed_name,
        d.room_name,
        d.ward_name,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [pendingDischarges, unbilledSearch]);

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
      pendingDischarges.reduce(
        (acc, d) => acc + (Number(d.billing_amount ?? 0) || 0),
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
        label: "Unbilled IP Stays",
        value: String(pendingDischarges.length),
        subtext: `Est. ${formatCurrency(pendingSum)} accrued room charges`,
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
        subtext: `${todayPaid.length} paid discharge invoice${todayPaid.length === 1 ? "" : "s"}`,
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
        subtext: `${formatCurrency(draftSum)} awaiting settlement`,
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
    pendingDischarges,
    invoices,
    timezone,
    todayDate,
    formatCurrency,
    activeTab,
    activeCheckout,
    selectedDate,
    statusFilter,
  ]);

  const handleOpenBilling = async (d: PendingDischarge) => {
    setActiveCheckout(d);
    setSelectedDiscountId("None");
    setDiscountWarning("");
    setDiscountType("Amount");
    setDiscountInput(0);
    setAdditionalFee(0);
    setTaxPercent(0);
    setPaymentMethod("Cash");
    setTransactionId("");
    setBillingRemarks("");
    setErrorMsg("");

    const token = d.patient_id || `ALLOC-${d.id}`;
    try {
      const check = await checkVisitDiscount(hname, token);
      if (check.hasDiscount) {
        setDiscountWarning(
          `A visit-level discount (${formatCurrency(check.discountAmount)}) was already applied on ${check.billingType} invoice ${check.invoiceNumber}. Additional discounts cannot be applied.`,
        );
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSelectDiscountPreset = (value: string) => {
    setSelectedDiscountId(value);
    if (value === "None") {
      setDiscountType("Amount");
      setDiscountInput(0);
      return;
    }
    if (value === "Custom") return;
    const found = activeDiscounts.find((d) => String(d.id) === value);
    if (found) {
      const dType = (found.discountType ?? found.discount_type ?? "").toLowerCase();
      setDiscountType(dType.includes("percent") ? "Percent" : "Amount");
      setDiscountInput(Number(found.value ?? 0) || 0);
    }
  };

  const billingCalculations = useMemo(() => {
    if (!activeCheckout) {
      return {
        subtotal: 0,
        additionalFee: 0,
        discount: 0,
        tax: 0,
        payable: 0,
      };
    }

    const subtotal = round2(Number(activeCheckout.billing_amount || 0));
    const cleanAddFee = Math.max(0, round2(Number(additionalFee) || 0));
    const baseTotal = round2(subtotal + cleanAddFee);

    let discount = 0;
    if (!discountWarning && discountInput > 0) {
      discount =
        discountType === "Percent"
          ? round2((baseTotal * discountInput) / 100)
          : round2(discountInput);
      discount = Math.min(Math.max(0, discount), baseTotal);
    }

    const afterDiscount = Math.max(0, round2(baseTotal - discount));
    const cleanTaxPct = Math.min(100, Math.max(0, Number(taxPercent) || 0));
    const tax = round2((afterDiscount * cleanTaxPct) / 100);
    const payable = round2(afterDiscount + tax);

    return {
      subtotal,
      additionalFee: cleanAddFee,
      discount,
      tax,
      payable,
    };
  }, [
    activeCheckout,
    additionalFee,
    discountWarning,
    discountInput,
    discountType,
    taxPercent,
  ]);

  const handleFinalizeInvoice = async (status: "Paid" | "Pending") => {
    if (!activeCheckout) return;
    setIsSubmitting(true);
    setErrorMsg("");
    setSuccessMsg("");

    const c = billingCalculations;
    const token = activeCheckout.patient_id || `ALLOC-${activeCheckout.id}`;

    try {
      const data = await createInvoice<SharedInvoiceRecord>(hname, {
        patientName: activeCheckout.patient_name,
        patientPhone: activeCheckout.patient_phone || null,
        patientId: activeCheckout.patient_id || null,
        tokenNumber: token,
        billingType: "Discharge",
        subtotal: c.subtotal,
        registrationFee: c.additionalFee,
        taxAmount: c.tax,
        discountAmount: c.discount,
        payableAmount: c.payable,
        paymentStatus: status,
        paymentMethod: status === "Paid" ? paymentMethod : null,
        transactionId:
          status === "Paid"
            ? transactionId.trim() || `TXN-${Date.now().toString().slice(-6)}`
            : null,
        remarks: billingRemarks.trim() || null,
        details: {
          bedName: activeCheckout.bed_name,
          roomName: activeCheckout.room_name,
          wardName: activeCheckout.ward_name,
          allocatedAt: activeCheckout.allocated_at,
          dischargedAt: activeCheckout.discharged_at,
          billingLines: activeCheckout.billing_lines ?? [],
        },
      });

      setSuccessMsg(
        status === "Paid"
          ? `Discharge invoice ${data.invoice.invoice_number} paid successfully.`
          : `Discharge invoice ${data.invoice.invoice_number} saved as Draft.`,
      );
      setActiveCheckout(null);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to save discharge invoice.",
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
        `Draft discharge invoice ${data.invoice.invoice_number} settled successfully.`,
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
        `Cancel draft invoice ${inv.invoice_number}? Unbilled bed stay lines will be unlocked for re-billing.`,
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
        `Draft invoice ${inv.invoice_number} cancelled. Stay returned to Unbilled Queue.`,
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
    let parsed: {
      bedName?: string;
      roomName?: string;
      wardName?: string;
      ward?: string;
      allocatedAt?: string;
      dischargedAt?: string;
      billingLines?: BedStayLine[];
    } = {};
    try {
      parsed = JSON.parse(invoice.details || "{}") as typeof parsed;
    } catch {
      parsed = {};
    }

    const stayLines = Array.isArray(parsed.billingLines)
      ? parsed.billingLines
      : [];

    const lines =
      stayLines.length > 0
        ? stayLines.map((line) => ({
            description: line.bedName || "Inpatient Bed Stay",
            subtext: [line.roomName, line.wardName].filter(Boolean).join(" · "),
            col2: line.startAt
              ? formatBillingDate(line.startAt, false, timezone)
              : "—",
            col3: line.endAt
              ? formatBillingDate(line.endAt, false, timezone)
              : "Active",
            qtyOrDays: `${line.daysCount ?? 1}d`,
            rate: `${currencySymbol}${Number(line.ratePerDay ?? 0).toFixed(2)}`,
            amount: `${currencySymbol}${Number(line.totalAmount ?? 0).toFixed(2)}`,
          }))
        : [
            {
              description: "Inpatient Room & Bed Stay Charges",
              subtext: [parsed.bedName, parsed.roomName, parsed.wardName || parsed.ward]
                .filter(Boolean)
                .join(" · "),
              col2: parsed.allocatedAt
                ? formatBillingDate(parsed.allocatedAt)
                : "—",
              col3: parsed.dischargedAt
                ? formatBillingDate(parsed.dischargedAt)
                : "—",
              qtyOrDays: "—",
              rate: "—",
              amount: `${currencySymbol}${Number(invoice.subtotal ?? 0).toFixed(2)}`,
            },
          ];

    const summaryRows: Array<{
      label: string;
      value: string;
      tone?: "discount" | "normal";
    }> = [
      {
        label: "Room & Bed Stay Subtotal",
        value: `${currencySymbol}${Number(invoice.subtotal ?? 0).toFixed(2)}`,
      },
    ];
    if (Number(invoice.registration_fee) > 0) {
      summaryRows.push({
        label: "Additional / Misc Charges",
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
    if (Number(invoice.tax_amount) > 0) {
      summaryRows.push({
        label: "Tax",
        value: `${currencySymbol}${Number(invoice.tax_amount).toFixed(2)}`,
      });
    }

    printBillingInvoice({
      hospitalName: hname,
      invoiceTitle: "Discharge & Inpatient Room Invoice",
      invoice,
      currencySymbol,
      timezone,
      downloadAsPdf,
      metaRight: [
        ...(parsed.bedName ? [{ label: "Bed", value: parsed.bedName }] : []),
        ...(parsed.wardName || parsed.ward
          ? [{ label: "Ward", value: parsed.wardName || parsed.ward || "" }]
          : []),
      ],
      columns: {
        desc: "Bed / Room",
        col2: "From",
        col3: "To",
        qtyOrDays: "Days",
        rate: "Rate/Day",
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
            Unbilled Queue ({pendingDischarges.length})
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
                Checkout Discharge Room Charges
              </h2>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Review accrued bed stay ledger, apply adjustments or discounts, and settle payment.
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
            {/* Patient & Room Stay Details */}
            <div className={`${billingSubCardClass} space-y-4`}>
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Patient</p>
                  <p className="mt-0.5 font-semibold text-gray-900 dark:text-white">
                    {activeCheckout.patient_name}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Patient ID / Phone</p>
                  <p className="mt-0.5 font-medium text-gray-800 dark:text-gray-200">
                    {activeCheckout.patient_id || "—"}
                    {activeCheckout.patient_phone ? ` · ${activeCheckout.patient_phone}` : ""}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Latest Bed / Room</p>
                  <p className="mt-0.5 font-semibold text-brand-600 dark:text-brand-400">
                    {activeCheckout.bed_name || "—"}{" "}
                    {activeCheckout.room_name ? `(${activeCheckout.room_name})` : ""}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500 dark:text-gray-400">Stay Status</p>
                  <div className="mt-0.5">
                    <BillingStatusBadge
                      status={
                        activeCheckout.stay_status ||
                        activeCheckout.status ||
                        "Active"
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Itemized Bed Stay Ledger */}
              <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
                <table className="min-w-full text-xs text-gray-700 dark:text-gray-300">
                  <thead className="bg-gray-100/80 dark:bg-white/[0.03]">
                    <tr>
                      <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Bed &amp; Ward
                      </th>
                      <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Stay Period
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Days
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Rate / Day
                      </th>
                      <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                    {(activeCheckout.billing_lines ?? []).length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-4 text-center text-gray-500 dark:text-gray-400"
                        >
                          No unbilled bed charge lines found. You may enter additional charges below if needed.
                        </td>
                      </tr>
                    ) : (
                      (activeCheckout.billing_lines ?? []).map((line, idx) => (
                        <tr key={line.id ?? idx}>
                          <td className="px-3 py-2.5 font-medium text-gray-900 dark:text-white">
                            <div>{line.bedName || "Bed"}</div>
                            {(line.roomName || line.wardName) && (
                              <div className="text-[11px] font-normal text-gray-500 dark:text-gray-400">
                                {[line.roomName, line.wardName]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-gray-600 dark:text-gray-400">
                            {formatBillingDate(line.startAt, true, timezone)} →{" "}
                            {line.endAt
                              ? formatBillingDate(line.endAt, true, timezone)
                              : "Ongoing"}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {line.daysCount ?? 1}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {formatCurrency(Number(line.ratePerDay ?? 0))}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-gray-900 dark:text-white">
                            {formatCurrency(Number(line.totalAmount ?? 0))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Adjustments & Payment */}
            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-3.5 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900/40">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Discounts &amp; Adjustments
                </h3>

                {discountWarning && (
                  <div className="rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs text-warning-800 dark:border-warning-800/40 dark:bg-warning-950/30 dark:text-warning-300">
                    {discountWarning}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                    Discount Schema
                  </label>
                  <select
                    disabled={Boolean(discountWarning)}
                    value={selectedDiscountId}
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

                {selectedDiscountId !== "None" && !discountWarning && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={discountType}
                      onChange={(e) =>
                        setDiscountType(e.target.value as "Amount" | "Percent")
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
                      value={discountInput}
                      onChange={(e) =>
                        setDiscountInput(Math.max(0, Number(e.target.value) || 0))
                      }
                      className={billingInputClass}
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                      Misc / Nursing Fee ({currencySymbol})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={additionalFee}
                      onChange={(e) =>
                        setAdditionalFee(Math.max(0, Number(e.target.value) || 0))
                      }
                      className={billingInputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400">
                      Tax (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={taxPercent}
                      onChange={(e) =>
                        setTaxPercent(
                          Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        )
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
                    placeholder="Optional discharge billing notes"
                    value={billingRemarks}
                    onChange={(e) => setBillingRemarks(e.target.value)}
                    className={billingInputClass}
                  />
                </div>
              </div>
            </div>

            {/* Totals & Buttons */}
            <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50/70 p-4 text-sm dark:border-gray-800 dark:bg-gray-900/50">
              <div className="flex justify-between text-gray-600 dark:text-gray-400">
                <span>Room Stay Charges Subtotal</span>
                <span>{formatCurrency(billingCalculations.subtotal)}</span>
              </div>
              {billingCalculations.additionalFee > 0 && (
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Additional / Misc Charges</span>
                  <span>{formatCurrency(billingCalculations.additionalFee)}</span>
                </div>
              )}
              {billingCalculations.discount > 0 && (
                <div className="flex justify-between text-error-600 dark:text-error-400">
                  <span>Discount</span>
                  <span>-{formatCurrency(billingCalculations.discount)}</span>
                </div>
              )}
              {billingCalculations.tax > 0 && (
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Tax ({taxPercent}%)</span>
                  <span>{formatCurrency(billingCalculations.tax)}</span>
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
                Unbilled Discharge &amp; Inpatient Room Charges
              </h3>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Note: Clinical discharges auto-generate a Draft invoice under Invoices &amp; History. Remaining unbilled stays appear below.
              </p>
            </div>
            <input
              type="text"
              placeholder="Filter by patient, ID, bed, room..."
              value={unbilledSearch}
              onChange={(e) => setUnbilledSearch(e.target.value)}
              className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-gray-900 placeholder:text-gray-400 outline-none focus:border-brand-500 sm:w-64 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500"
            />
          </div>

          {isLoading ? (
            <p className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
              Loading discharge billing queue...
            </p>
          ) : filteredPending.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
              {unbilledSearch
                ? "No unbilled inpatient stays match your filter."
                : "No unbilled inpatient room stays waiting to be processed."}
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
                      Bed / Room
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Stay Status
                    </th>
                    <th className="px-3.5 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Accrued Charges
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Admitted On
                    </th>
                    <th className="px-3.5 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                  {filteredPending.map((d) => (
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
                          {d.patient_id || "—"}
                          {d.patient_phone ? ` · ${d.patient_phone}` : ""}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-gray-700 dark:text-gray-300">
                        <div className="font-medium">
                          {d.bed_name || "—"} {d.room_name ? `(${d.room_name})` : ""}
                        </div>
                        {d.ward_name && (
                          <div className="text-[11px] text-gray-500 dark:text-gray-400">
                            {d.ward_name}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3">
                        <BillingStatusBadge
                          status={d.stay_status || d.status || "Active"}
                        />
                      </td>
                      <td className="px-3.5 py-3 text-right font-bold text-gray-900 dark:text-white">
                        {formatCurrency(Number(d.billing_amount ?? 0))}
                      </td>
                      <td className="px-3.5 py-3 text-gray-500 dark:text-gray-400">
                        {formatBillingDate(d.allocated_at, true, timezone)}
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
                  ))}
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
                  placeholder="Search invoice, patient, ID, phone..."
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
              Loading discharge invoices...
            </p>
          ) : filteredInvoices.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
              {selectedDate && !searchQuery
                ? `No discharge invoices found for ${formatBillingDate(selectedDate)}. Try clicking "All Dates".`
                : "No discharge invoices match the current filters."}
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
                      Patient ID
                    </th>
                    <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Issued On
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
                        {inv.patient_id || inv.token_number || "—"}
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
                  Discharge Room Charges Invoice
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
                  <p>Patient ID: {viewInvoiceModal.patient_id || "—"}</p>
                  <p>Phone: {viewInvoiceModal.patient_phone || "—"}</p>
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

              {/* Itemized Bed Stay Table */}
              {(() => {
                let stayLines: BedStayLine[] = [];
                let bedSummary = "";
                try {
                  const parsed = JSON.parse(viewInvoiceModal.details || "{}") as {
                    bedName?: string;
                    roomName?: string;
                    wardName?: string;
                    ward?: string;
                    billingLines?: BedStayLine[];
                  };
                  stayLines = Array.isArray(parsed.billingLines)
                    ? parsed.billingLines
                    : [];
                  bedSummary = [
                    parsed.bedName,
                    parsed.roomName,
                    parsed.wardName || parsed.ward,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                } catch {
                  stayLines = [];
                }

                if (stayLines.length > 0) {
                  return (
                    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-gray-50/70 dark:border-gray-800 dark:bg-gray-950/40">
                      <table className="min-w-full text-xs text-gray-700 dark:text-gray-300">
                        <thead className="bg-gray-100/80 dark:bg-white/[0.03]">
                          <tr>
                            <th className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                              Bed / Ward
                            </th>
                            <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                              Days
                            </th>
                            <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                              Rate/Day
                            </th>
                            <th className="px-3 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                              Amount
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
                          {stayLines.map((line, idx) => (
                            <tr key={line.id ?? idx}>
                              <td className="px-3 py-2 font-medium text-gray-900 dark:text-white">
                                <div>{line.bedName || "Bed"}</div>
                                {(line.roomName || line.wardName) && (
                                  <div className="text-[11px] font-normal text-gray-500 dark:text-gray-400">
                                    {[line.roomName, line.wardName]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {line.daysCount ?? 1}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {formatCurrency(Number(line.ratePerDay ?? 0))}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-gray-900 dark:text-white">
                                {formatCurrency(Number(line.totalAmount ?? 0))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }

                return bedSummary ? (
                  <div className={billingSubCardClass}>
                    <p className="text-xs font-semibold text-gray-800 dark:text-white">
                      Room / Bed Location
                    </p>
                    <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                      {bedSummary}
                    </p>
                  </div>
                ) : null;
              })()}

              <div className="space-y-1.5 border-t border-dashed border-gray-200 pt-3 text-xs dark:border-gray-800">
                <div className="flex justify-between text-gray-600 dark:text-gray-400">
                  <span>Room Stay Charges Subtotal</span>
                  <span>{formatCurrency(Number(viewInvoiceModal.subtotal ?? 0))}</span>
                </div>
                {Number(viewInvoiceModal.registration_fee) > 0 && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>Additional / Misc Charges</span>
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
                {Number(viewInvoiceModal.tax_amount) > 0 && (
                  <div className="flex justify-between text-gray-600 dark:text-gray-400">
                    <span>Tax</span>
                    <span>{formatCurrency(Number(viewInvoiceModal.tax_amount))}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-gray-200 pt-2 text-sm font-bold text-gray-900 dark:border-gray-800 dark:text-white">
                  <span>
                    {viewInvoiceModal.payment_status === "Paid"
                      ? "Total Paid"
                      : "Total Payable"}
                  </span>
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

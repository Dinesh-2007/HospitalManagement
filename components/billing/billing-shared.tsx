"use client";

import { useRef } from "react";
import { formatDateOnly, formatDateTime } from "@/lib/date-format";

export type PaymentMethod = "Cash" | "Card" | "UPI" | "Insurance";

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "Cash",
  "Card",
  "UPI",
  "Insurance",
] as const;

export type DiscountSchemaRow = {
  id: number;
  name?: string;
  discountType?: string;
  discount_type?: string;
  value?: number | string;
  applyLevel?: string;
  apply_level?: string;
  couponCode?: string;
  coupon_code?: string;
  startDate?: string;
  start_date?: string;
  endDate?: string;
  end_date?: string;
};

export type SharedInvoiceRecord = {
  id: number;
  invoice_number: string;
  patient_name: string;
  patient_phone?: string | null;
  patient_id?: string | null;
  token_number: string;
  billing_type: string;
  subtotal: string | number;
  registration_fee?: string | number;
  tax_amount?: string | number;
  discount_amount?: string | number;
  payable_amount: string | number;
  payment_status: string;
  payment_method?: string | null;
  transaction_id?: string | null;
  doctor_name?: string | null;
  consultation_type?: string | null;
  consultation_fee?: string | number | null;
  fee_master_id?: number | null;
  consultation_date?: string | null;
  details?: string | null;
  remarks?: string | null;
  created_at: string;
};

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Converts a timestamp (ISO string or Date) into a YYYY-MM-DD key in the hospital's timezone.
 * Avoids the UTC `.slice(0, 10)` bug for hospitals in non-UTC timezones (e.g. Asia/Kolkata).
 */
export function getDateKeyInTimezone(
  value: string | Date | undefined | null,
  timezone: string,
): string {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Checks whether a discount schema is active on `todayDate` (YYYY-MM-DD).
 * Schemas without start/end dates are treated as always active.
 */
export function isDiscountSchemaActive(
  schema: DiscountSchemaRow,
  todayDate: string,
): boolean {
  const start = String(schema.start_date ?? schema.startDate ?? "")
    .trim()
    .slice(0, 10);
  const end = String(schema.end_date ?? schema.endDate ?? "")
    .trim()
    .slice(0, 10);
  if (start && /^\d{4}-\d{2}-\d{2}$/.test(start) && todayDate < start) {
    return false;
  }
  if (end && /^\d{4}-\d{2}-\d{2}$/.test(end) && todayDate > end) {
    return false;
  }
  return true;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ─── Shared Theme Classes ─────────────────────────────────────────────────────

export const billingCardClass =
  "rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 shadow-theme-xs dark:border-gray-800 dark:bg-white/[0.03]";

export const billingSubCardClass =
  "rounded-xl border border-gray-200 bg-gray-50/70 p-4 dark:border-gray-800 dark:bg-gray-900/50";

export const billingInputClass =
  "h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-gray-900 placeholder:text-gray-400 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:placeholder:text-gray-500";

export const billingSelectClass =
  "h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-gray-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white";

export const billingPrimaryBtnClass =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-brand-600 disabled:opacity-50";

export const billingSuccessBtnClass =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-success-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-success-700 disabled:opacity-50";

export const billingSecondaryBtnClass =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800";

export const billingDangerGhostBtnClass =
  "inline-flex items-center justify-center gap-1 rounded-lg border border-error-200 bg-error-50 px-2.5 py-1.5 text-[11px] font-semibold text-error-700 transition hover:bg-error-100 disabled:opacity-50 dark:border-error-800/40 dark:bg-error-950/30 dark:text-error-300 dark:hover:bg-error-950/50";

// ─── Shared Components ────────────────────────────────────────────────────────

export function BillingStatusBadge({ status }: { status: string }) {
  const normalized = (status || "").trim().toLowerCase();
  let cls = "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300";
  let label = status || "—";

  if (normalized === "paid" || normalized === "dispensed" || normalized === "discharged") {
    cls =
      "bg-success-50 text-success-700 ring-1 ring-inset ring-success-200 dark:bg-success-500/15 dark:text-success-300 dark:ring-success-500/20";
  } else if (normalized === "pending" || normalized === "partially returned") {
    cls =
      "bg-warning-50 text-warning-700 ring-1 ring-inset ring-warning-200 dark:bg-warning-500/15 dark:text-warning-300 dark:ring-warning-500/20";
    if (normalized === "pending") label = "Draft (Pending)";
  } else if (normalized === "cancelled" || normalized === "returned") {
    cls =
      "bg-error-50 text-error-700 ring-1 ring-inset ring-error-200 dark:bg-error-500/15 dark:text-error-300 dark:ring-error-500/20";
  } else if (normalized === "active") {
    cls =
      "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200 dark:bg-brand-500/15 dark:text-brand-300 dark:ring-brand-500/20";
    label = "Admitted (Active)";
  }

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  );
}

export function BillingFeedbackBanner({
  successMsg,
  errorMsg,
  onClearSuccess,
  onClearError,
}: {
  successMsg?: string;
  errorMsg?: string;
  onClearSuccess?: () => void;
  onClearError?: () => void;
}) {
  return (
    <>
      {successMsg ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-xs font-semibold text-success-800 dark:border-success-800/40 dark:bg-success-950/30 dark:text-success-300">
          <span>{successMsg}</span>
          {onClearSuccess && (
            <button
              type="button"
              onClick={onClearSuccess}
              aria-label="Dismiss success message"
              className="rounded-md px-1.5 py-0.5 text-success-600 hover:bg-success-100 dark:text-success-300 dark:hover:bg-success-900/40"
            >
              ×
            </button>
          )}
        </div>
      ) : null}
      {errorMsg ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-error-200 bg-error-50 px-4 py-3 text-xs font-semibold text-error-800 dark:border-error-800/40 dark:bg-error-950/30 dark:text-error-300">
          <span>{errorMsg}</span>
          {onClearError && (
            <button
              type="button"
              onClick={onClearError}
              aria-label="Dismiss error message"
              className="rounded-md px-1.5 py-0.5 text-error-600 hover:bg-error-100 dark:text-error-300 dark:hover:bg-error-900/40"
            >
              ×
            </button>
          )}
        </div>
      ) : null}
    </>
  );
}

export type BillingKpiCard = {
  label: string;
  value: string;
  subtext: string;
  tone?: "brand" | "success" | "warning" | "neutral";
  onClick?: () => void;
  active?: boolean;
};

export function BillingKpiStrip({ cards }: { cards: BillingKpiCard[] }) {
  const toneBorder = (tone?: BillingKpiCard["tone"], active?: boolean) => {
    if (active) {
      return "border-brand-500 ring-2 ring-brand-500/15 dark:border-brand-400";
    }
    switch (tone) {
      case "success":
        return "border-gray-200 hover:border-success-300 dark:border-gray-800 dark:hover:border-success-700/60";
      case "warning":
        return "border-gray-200 hover:border-warning-300 dark:border-gray-800 dark:hover:border-warning-700/60";
      case "brand":
        return "border-gray-200 hover:border-brand-300 dark:border-gray-800 dark:hover:border-brand-700/60";
      default:
        return "border-gray-200 hover:border-gray-300 dark:border-gray-800 dark:hover:border-gray-700";
    }
  };

  const toneValue = (tone?: BillingKpiCard["tone"]) => {
    switch (tone) {
      case "success":
        return "text-success-600 dark:text-success-400";
      case "warning":
        return "text-warning-600 dark:text-warning-400";
      case "brand":
        return "text-brand-600 dark:text-brand-400";
      default:
        return "text-gray-900 dark:text-white";
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => {
        const clickable = Boolean(card.onClick);
        const Tag = clickable ? "button" : "div";
        return (
          <Tag
            key={card.label}
            {...(clickable ? { type: "button" as const, onClick: card.onClick } : {})}
            className={`w-full rounded-2xl border bg-white p-4 text-left shadow-theme-xs transition dark:bg-white/[0.03] ${toneBorder(card.tone, card.active)} ${clickable ? "cursor-pointer" : ""}`}
          >
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
              {card.label}
            </p>
            <p className={`mt-1.5 text-2xl font-bold tracking-tight ${toneValue(card.tone)}`}>
              {card.value}
            </p>
            <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
              {card.subtext}
            </p>
          </Tag>
        );
      })}
    </div>
  );
}

export function BillingDateFilter({
  selectedDate,
  todayDate,
  onChangeDate,
}: {
  selectedDate: string;
  todayDate: string;
  onChangeDate: (nextDate: string) => void;
}) {
  const dateRef = useRef<HTMLInputElement | null>(null);

  const openPicker = () => {
    const input = dateRef.current as
      | (HTMLInputElement & { showPicker?: () => void })
      | null;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      input.showPicker();
    } else {
      input.focus();
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative">
        <input
          ref={dateRef}
          type="date"
          value={selectedDate}
          onChange={(e) => onChangeDate(e.target.value)}
          aria-label="Filter invoices by date"
          className="h-10 w-40 rounded-xl border border-gray-300 bg-white pl-3 pr-9 text-xs text-gray-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
        />
        <button
          type="button"
          onClick={openPicker}
          aria-label="Open calendar date picker"
          className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-200"
        >
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </button>
      </div>
      <button
        type="button"
        onClick={() => onChangeDate(todayDate)}
        className={`h-10 rounded-xl border px-3 text-xs font-semibold transition ${
          selectedDate === todayDate
            ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-500/15 dark:text-brand-300"
            : "border-gray-300 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
        }`}
      >
        Today
      </button>
      <button
        type="button"
        onClick={() => onChangeDate("")}
        className={`h-10 rounded-xl border px-3 text-xs font-semibold transition ${
          selectedDate === ""
            ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-500/15 dark:text-brand-300"
            : "border-gray-300 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
        }`}
      >
        All Dates
      </button>
    </div>
  );
}

export function PayDraftModal({
  invoice,
  paymentMethod,
  transactionId,
  isSubmitting,
  formatCurrency,
  onChangeMethod,
  onChangeTransactionId,
  onConfirm,
  onClose,
}: {
  invoice: SharedInvoiceRecord;
  paymentMethod: PaymentMethod;
  transactionId: string;
  isSubmitting: boolean;
  formatCurrency: (amount: number) => string;
  onChangeMethod: (method: PaymentMethod) => void;
  onChangeTransactionId: (val: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/60 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-theme-xl dark:border-gray-800 dark:bg-gray-900">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4 dark:border-gray-800">
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
              Settle Draft Invoice
            </h3>
            <p className="text-[11px] font-mono text-gray-500 dark:text-gray-400">
              {invoice.invoice_number}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-white"
          >
            ×
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-center dark:border-gray-800 dark:bg-gray-950/60">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Patient: <strong className="text-gray-900 dark:text-white">{invoice.patient_name}</strong>
            </p>
            <p className="mt-1 text-3xl font-bold tracking-tight text-brand-600 dark:text-brand-400">
              {formatCurrency(Number(invoice.payable_amount ?? 0))}
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400">
              Payment Method
            </label>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onChangeMethod(m)}
                  className={`rounded-xl border py-2.5 text-xs font-semibold transition ${
                    paymentMethod === m
                      ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-500/15 dark:text-brand-300"
                      : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod !== "Cash" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400">
                Transaction / Reference ID
              </label>
              <input
                type="text"
                placeholder="Enter card / UPI / insurance ref ID"
                value={transactionId}
                onChange={(e) => onChangeTransactionId(e.target.value)}
                className={billingInputClass}
              />
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className={`${billingSecondaryBtnClass} flex-1`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={isSubmitting}
              className={`${billingSuccessBtnClass} flex-1`}
            >
              {isSubmitting ? "Processing..." : "Confirm Payment"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Unified XSS-Safe Invoice Print / PDF Builder ─────────────────────────────

export type PrintableLineRow = {
  description: string;
  subtext?: string;
  col2?: string;
  col3?: string;
  qtyOrDays?: string;
  rate?: string;
  tax?: string;
  amount: string;
};

export function printBillingInvoice(params: {
  hospitalName: string;
  invoiceTitle: string;
  invoice: SharedInvoiceRecord;
  currencySymbol: string;
  timezone: string;
  downloadAsPdf?: boolean;
  metaRight?: Array<{ label: string; value: string }>;
  columns?: {
    desc: string;
    col2?: string;
    col3?: string;
    qtyOrDays?: string;
    rate?: string;
    tax?: string;
    amount: string;
  };
  lines?: PrintableLineRow[];
  summaryRows: Array<{ label: string; value: string; tone?: "discount" | "normal" }>;
}) {
  const {
    hospitalName,
    invoiceTitle,
    invoice,
    currencySymbol,
    timezone,
    downloadAsPdf = false,
    metaRight = [],
    columns,
    lines = [],
    summaryRows,
  } = params;

  const printWindow = window.open("", "", "width=840,height=700");
  if (!printWindow) return;

  const tableHtml =
    lines.length > 0 && columns
      ? `<table>
          <thead>
            <tr>
              <th>${escapeHtml(columns.desc)}</th>
              ${columns.col2 ? `<th>${escapeHtml(columns.col2)}</th>` : ""}
              ${columns.col3 ? `<th>${escapeHtml(columns.col3)}</th>` : ""}
              ${columns.qtyOrDays ? `<th class="num">${escapeHtml(columns.qtyOrDays)}</th>` : ""}
              ${columns.rate ? `<th class="num">${escapeHtml(columns.rate)}</th>` : ""}
              ${columns.tax ? `<th class="num">${escapeHtml(columns.tax)}</th>` : ""}
              <th class="num">${escapeHtml(columns.amount)}</th>
            </tr>
          </thead>
          <tbody>
            ${lines
              .map(
                (line) => `
              <tr>
                <td>
                  <div class="item-title">${escapeHtml(line.description)}</div>
                  ${line.subtext ? `<div class="item-sub">${escapeHtml(line.subtext)}</div>` : ""}
                </td>
                ${columns.col2 ? `<td>${escapeHtml(line.col2 ?? "—")}</td>` : ""}
                ${columns.col3 ? `<td>${escapeHtml(line.col3 ?? "—")}</td>` : ""}
                ${columns.qtyOrDays ? `<td class="num">${escapeHtml(line.qtyOrDays ?? "—")}</td>` : ""}
                ${columns.rate ? `<td class="num">${escapeHtml(line.rate ?? "—")}</td>` : ""}
                ${columns.tax ? `<td class="num">${escapeHtml(line.tax ?? "—")}</td>` : ""}
                <td class="num bold">${escapeHtml(line.amount)}</td>
              </tr>`,
              )
              .join("")}
          </tbody>
        </table>`
      : "";

  const summaryHtml = summaryRows
    .map(
      (r) =>
        `<div class="sum-row ${r.tone === "discount" ? "discount" : ""}"><span>${escapeHtml(r.label)}</span><span>${escapeHtml(r.value)}</span></div>`,
    )
    .join("");

  const metaRightHtml = metaRight
    .map(
      (m) => `<p><span class="muted">${escapeHtml(m.label)}:</span> ${escapeHtml(m.value)}</p>`,
    )
    .join("");

  const statusTone =
    invoice.payment_status === "Paid"
      ? "paid"
      : invoice.payment_status === "Cancelled"
        ? "cancelled"
        : "pending";

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(downloadAsPdf ? "PDF Invoice" : "Print Invoice")} - ${escapeHtml(invoice.invoice_number)}</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 28px; color: #101828; background: #fff; margin: 0; }
      .sheet { max-width: 760px; margin: 0 auto; }
      .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #465fff; padding-bottom: 16px; margin-bottom: 20px; }
      .hosp-name { font-size: 20px; font-weight: 800; color: #101828; margin: 0 0 4px; }
      .inv-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #465fff; margin: 0; }
      .inv-meta { text-align: right; font-size: 12px; color: #475467; }
      .inv-no { font-size: 15px; font-weight: 700; color: #101828; margin: 0 0 4px; font-family: ui-monospace, SFMono-Regular, monospace; }
      .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; margin-top: 6px; }
      .badge.paid { background: #ecfdf3; color: #027a48; border: 1px solid #a6f4c5; }
      .badge.pending { background: #fffaeb; color: #b54708; border: 1px solid #fedf89; }
      .badge.cancelled { background: #fef3f2; color: #b42318; border: 1px solid #fecdca; }
      .grid { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 20px; padding: 14px 16px; border: 1px solid #e4e7ec; border-radius: 10px; background: #f9fafb; font-size: 12px; }
      .grid h4 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #667085; }
      .grid p { margin: 3px 0; color: #101828; }
      .muted { color: #667085; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; margin: 16px 0; }
      th { text-align: left; border-bottom: 2px solid #e4e7ec; padding: 8px 6px; background: #f9fafb; color: #475467; font-weight: 700; font-size: 11px; text-transform: uppercase; }
      td { padding: 8px 6px; border-bottom: 1px solid #f2f4f7; vertical-align: top; }
      .num { text-align: right; white-space: nowrap; }
      .bold { font-weight: 700; }
      .item-title { font-weight: 600; color: #101828; }
      .item-sub { font-size: 11px; color: #667085; margin-top: 2px; }
      .summary { margin-left: auto; width: 320px; margin-top: 16px; border-top: 1px solid #e4e7ec; padding-top: 10px; font-size: 13px; }
      .sum-row { display: flex; justify-content: space-between; padding: 4px 0; color: #475467; }
      .sum-row.discount { color: #d92d20; }
      .grand { display: flex; justify-content: space-between; padding: 10px 0 4px; margin-top: 6px; border-top: 2px solid #101828; font-size: 16px; font-weight: 800; color: #101828; }
      .payment-box { margin-top: 22px; padding: 12px 14px; border: 1px solid #e4e7ec; border-radius: 10px; font-size: 12px; color: #475467; }
      .payment-box p { margin: 3px 0; }
      .footer { margin-top: 32px; text-align: center; font-size: 11px; color: #667085; border-top: 1px dashed #e4e7ec; padding-top: 14px; }
      @media print { body { padding: 0; } .sheet { max-width: 100%; } }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="header">
        <div>
          <h1 class="hosp-name">${escapeHtml(hospitalName)}</h1>
          <p class="inv-title">${escapeHtml(invoiceTitle)}</p>
        </div>
        <div class="inv-meta">
          <p class="inv-no">${escapeHtml(invoice.invoice_number)}</p>
          <p>Issued: ${escapeHtml(formatDateTime(invoice.created_at, timezone))}</p>
          <span class="badge ${statusTone}">${escapeHtml(invoice.payment_status)}</span>
        </div>
      </div>

      <div class="grid">
        <div>
          <h4>Patient Information</h4>
          <p><strong>${escapeHtml(invoice.patient_name)}</strong></p>
          ${invoice.patient_id ? `<p><span class="muted">Patient ID:</span> ${escapeHtml(invoice.patient_id)}</p>` : ""}
          ${invoice.patient_phone ? `<p><span class="muted">Phone:</span> ${escapeHtml(invoice.patient_phone)}</p>` : ""}
          <p><span class="muted">Visit / Ref Token:</span> ${escapeHtml(invoice.token_number)}</p>
        </div>
        <div style="text-align:right;">
          <h4>Invoice Details</h4>
          <p><span class="muted">Bill Type:</span> ${escapeHtml(invoice.billing_type)}</p>
          ${metaRightHtml}
        </div>
      </div>

      ${tableHtml}

      <div class="summary">
        ${summaryHtml}
        <div class="grand">
          <span>Grand Total</span>
          <span>${escapeHtml(currencySymbol)}${Number(invoice.payable_amount ?? 0).toFixed(2)}</span>
        </div>
      </div>

      <div class="payment-box">
        <p><strong>Payment Information</strong></p>
        <p><span class="muted">Status:</span> ${escapeHtml(invoice.payment_status)} &nbsp;·&nbsp; <span class="muted">Method:</span> ${escapeHtml(invoice.payment_method || "N/A")} &nbsp;·&nbsp; <span class="muted">Reference:</span> ${escapeHtml(invoice.transaction_id || "N/A")}</p>
        ${invoice.remarks ? `<p><span class="muted">Remarks:</span> ${escapeHtml(invoice.remarks)}</p>` : ""}
      </div>

      <div class="footer">
        <p>Thank you for choosing ${escapeHtml(hospitalName)}. Computer-generated invoice.</p>
        ${downloadAsPdf ? `<p style="font-weight:700;color:#101828;margin-top:6px;">Tip: Select "Save as PDF" as the destination in your print dialog.</p>` : ""}
      </div>
    </div>
  </body>
</html>`;

  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
  }, 250);
}

export function formatBillingDate(
  dateValue: string | Date | undefined | null,
  includeTime = false,
  timezone?: string,
): string {
  return includeTime
    ? formatDateTime(dateValue, timezone)
    : formatDateOnly(dateValue);
}

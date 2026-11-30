"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PageLayout } from "./page-layout";
import {
  createFormRow,
  deleteFormRow,
  fetchFormRows,
  updateFormRow,
  type FormFieldPayload,
} from "@/lib/api";
import { columnNameFromFieldId, tableNameFromCardTitle } from "../lib/master-form-table";
import { PatientProfileLayout } from "./patient-profile-layout";
import { PencilIcon, TrashBinIcon } from "./icons";
import { PhoneInputField } from "./ui/phone-input";
import { comparePhoneNumbers } from "../lib/phone";
import { validateDateOfBirth } from "../lib/date-validation";
import { DatePicker } from "./date-picker";
import { MultiSelect } from "./ui/multi-select";
import { FormattedDateTime } from "./ui/formatted-date-time";
import { useHospitalTimezone } from "./context/HospitalTimezoneContext";
import { isDateOnlyString, isTimestampString } from "../lib/date-format";

const HIDDEN_FIELD_NOTES = new Set([
  "character",
  "free text",
  "number",
  "date time",
  "date",
  "time",
  "lov",
  "yes / no",
  "from lov",
  "cash / cheque / rtgs / neft / online transfer",
  "10 digit only",
  "alphanumeric only",
  "positive numbers only",
]);

export type MastersFormField = {
  id: string;
  label: string;
  type:
  | "text"
  | "number"
  | "select"
  | "multiselect"
  | "checkbox"
  | "display"
  | "datetime-local"
  | "date"
  | "time"
  | "textarea"
  | "phone";
  placeholder?: string;
  hint?: string;
  maxLength?: number;
  min?: number | string;
  max?: number | string;
  step?: string;
  pattern?: string;
  inputMode?: "text" | "numeric" | "tel" | "email" | "url";
  options?: string[];
  suggestions?: string[];
  fullWidth?: boolean;
  size?: "small" | "medium" | "large" | "full";
  note?: string;
  colStart?: 1 | 2 | 3 | 4;
  onChange?: (value: string) => void;
  defaultValue?: string | string[];
};

export type MastersFormPageRenderProps = {
  formValues: Record<string, FormValue>;
  updateFieldValueById: (fieldId: string, value: FormValue) => void;
  formStateVersion: number;
};

type MastersFormPageProps = {
  title: string;
  cardTitle: string;
  description: string;
  fields: MastersFormField[];
  backButtonText?: string;
  backHref?: string;
  columns?: 1 | 2 | 3;
  profileLayoutTab?: "edit" | "history" | "family" | "appointments";
  children?: React.ReactNode | ((props: MastersFormPageRenderProps) => React.ReactNode);
  enableViewEditToggle?: boolean;
};

type SavedRecord = Record<string, unknown>;
type FormValue = string | string[];
type SaveMode = "save" | "saveNext";

const fieldSizeClasses: Record<NonNullable<MastersFormField["size"]>, string> = {
  small: "w-full",
  medium: "w-full",
  large: "w-full",
  full: "w-full",
};

const fieldColumnClasses: Record<NonNullable<MastersFormField["size"]>, string> = {
  small: "",
  medium: "",
  large: "lg:col-span-2",
  full: "col-span-full",
};

const colStartClasses: Record<number, string> = {
  1: "lg:col-start-1",
  2: "lg:col-start-2",
  3: "lg:col-start-3",
  4: "lg:col-start-4",
};

function getAddButtonLabel(cardTitle: string) {
  const normalizedTitle = cardTitle
    .replace(/\bentry\b/gi, "")
    .replace(/\bmaster\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  return `Add ${normalizedTitle || cardTitle}`;
}

function serializeFormValues(
  values: Record<string, FormValue>,
  fields: MastersFormField[],
): Record<string, string | string[]> {
  return fields.reduce<Record<string, string | string[]>>(
    (accumulator, field) => {
      if (field.type === "multiselect" || field.type === "checkbox") {
        accumulator[field.id] = Array.isArray(values[field.id]) ? values[field.id] : [];
        return accumulator;
      }

      accumulator[field.id] =
        typeof values[field.id] === "string" ? values[field.id] : "";
      return accumulator;
    },
    {},
  );
}

function buildInitialFormValues(fields: MastersFormField[]): Record<string, FormValue> {
  return fields.reduce<Record<string, FormValue>>((accumulator, field) => {
    if (field.type === "multiselect" || field.type === "checkbox") {
      accumulator[field.id] = Array.isArray(field.defaultValue) ? field.defaultValue : [];
      return accumulator;
    }

    accumulator[field.id] = typeof field.defaultValue === "string" ? field.defaultValue : "";
    return accumulator;
  }, {});
}

function normalizeRecordValue(value: unknown, field: MastersFormField): FormValue {
  if (field.type === "multiselect" || field.type === "checkbox") {
    if (Array.isArray(value)) {
      return value.map(String);
    }

    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return value ? [value] : [];
      }
    }

    return [];
  }

  if (value === null || value === undefined) {
    return "";
  }

  return String(value);
}

export function MastersFormPage({
  title,
  cardTitle,
  description,
  fields,
  backButtonText = "Back to Masters",
  backHref = "/masters",
  columns,
  profileLayoutTab,
  children,
  enableViewEditToggle,
}: MastersFormPageProps) {

  const [records, setRecords] = useState<SavedRecord[]>([]);
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isShowingForm, setIsShowingForm] = useState(profileLayoutTab === "edit");
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [editingRecordId, setEditingRecordId] = useState<number | null>(null);
  const [formStateVersion, setFormStateVersion] = useState(0);
  const [formValues, setFormValues] = useState<Record<string, FormValue>>(() =>
    buildInitialFormValues(fields),
  );
  const [isEditingMode, setIsEditingMode] = useState(() => {
    if (enableViewEditToggle) {
      return false;
    }
    return true;
  });
  const [sortColumn, setSortColumn] = useState<string>("id");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [filterColumn, setFilterColumn] = useState<string>("all");

  const tableName = tableNameFromCardTitle(cardTitle);
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");
  const { formatDateTime, formatDateOnly } = useHospitalTimezone();

  const loadRecords = useCallback(async (options?: { silent?: boolean }) => {
    if (!hname) return;
    if (!options?.silent) {
      setIsLoadingRecords(true);
    }

    try {
      const rows = await fetchFormRows<SavedRecord>(hname, tableName);
      setRecords(rows);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load saved records.";
      setSubmitError(message);
    } finally {
      if (!options?.silent) {
        setIsLoadingRecords(false);
      }
    }
  }, [tableName, hname]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadRecords();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [loadRecords]);

  // Auto-load matching patient record in edit mode
  useEffect(() => {
    if (profileLayoutTab !== "edit") return;

    const timeoutId = window.setTimeout(() => {
      if (records.length > 0 && !editingRecordId) {
        const phone = window.localStorage.getItem("patientPhone");
        const name = window.localStorage.getItem("patientName")?.trim()?.toLowerCase();

        const matching = records.find((r) => {
          const rMobile = String(r.mobile ?? "");
          const rName = String(r.patient_name ?? "").trim().toLowerCase();
          return (phone && comparePhoneNumbers(phone, rMobile)) || (name && rName === name);
        });

        if (matching) {
          const nextValues = buildInitialFormValues(fields);
          for (const field of fields) {
            const recordValue = matching[field.id] ?? matching[columnNameFromFieldId(field.id)];
            nextValues[field.id] = normalizeRecordValue(recordValue, field);
          }
          setFormValues(nextValues);
          setEditingRecordId(Number(matching.id));
          setFormStateVersion((current) => current + 1);
          setIsShowingForm(true);
          if (enableViewEditToggle) {
            setIsEditingMode(false);
          }
        } else if (enableViewEditToggle) {
          setIsEditingMode(true);
        }
      } else if (!isLoadingRecords && records.length === 0 && enableViewEditToggle) {
        setIsEditingMode(true);
      }
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [records, profileLayoutTab, fields, editingRecordId, isLoadingRecords, enableViewEditToggle]);

  // Avoid synchronously calling setState inside effects; form state is reset
  // via resetFormState or during editRecord.


  const resetFormState = useCallback(() => {
    setFormValues(buildInitialFormValues(fields));
    setEditingRecordId(null);
    setFormStateVersion((current) => current + 1);
    if (enableViewEditToggle) {
      setIsEditingMode(true);
    }
  }, [fields, enableViewEditToggle]);

  const updateFieldValue = useCallback(
    (field: MastersFormField, value: FormValue) => {
      setFormValues((current) => ({
        ...current,
        [field.id]: value,
      }));

      if (typeof value === "string") {
        field.onChange?.(value);
      }
    },
    [],
  );

  const updateFieldValueById = useCallback(
    (fieldId: string, value: FormValue) => {
      const field = fields.find((item) => item.id === fieldId);

      if (!field) {
        return;
      }

      updateFieldValue(field, value);
    },
    [fields, updateFieldValue],
  );

  const handleEditRecord = useCallback(
    (record: SavedRecord) => {
      const nextValues = buildInitialFormValues(fields);

      for (const field of fields) {
        const recordValue =
          record[field.id] ?? record[columnNameFromFieldId(field.id)];
        nextValues[field.id] = normalizeRecordValue(recordValue, field);
      }

      setFormValues(nextValues);
      setEditingRecordId(Number(record.id));
      setFormStateVersion((current) => current + 1);
      setSubmitError(null);
      setSubmitMessage(null);
      setIsShowingForm(true);
      if (enableViewEditToggle) {
        setIsEditingMode(true);
      }
    },
    [fields, enableViewEditToggle],
  );

  const handleDeleteRecord = useCallback(
    async (recordId: number) => {
      setSubmitError(null);
      setSubmitMessage(null);

      try {
        await deleteFormRow(hname, tableName, recordId);

        if (editingRecordId === recordId) {
          resetFormState();
        }

        setSubmitMessage("Record deleted successfully.");
        setRecords((prev) => prev.filter((r) => Number(r.id) !== recordId));
        await loadRecords({ silent: true });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to delete record.";
        setSubmitError(message);
      }
    },
    [editingRecordId, hname, loadRecords, resetFormState, tableName],
  );

  async function saveForm(mode: SaveMode) {
    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitMessage(null);

    // Validate all date fields
    for (const field of fields) {
      if (field.type === "date") {
        const raw = formValues[field.id];
        const value = typeof raw === "string" ? raw : undefined;
        const err = validateDateOfBirth(value);
        if (err) {
          setSubmitError(`Invalid ${field.label}: ${err}`);
          setIsSubmitting(false);
          return;
        }
      }
    }

    const values = serializeFormValues(formValues, fields);

    try {
      const apiFields: FormFieldPayload[] = fields.map((f) => ({
        id: f.id,
        type: f.type,
      }));
      const wasEditing = editingRecordId !== null;
      const saved = editingRecordId
        ? await updateFormRow<SavedRecord>(hname, tableName, {
          id: editingRecordId,
          cardTitle,
          fields: apiFields,
          values,
        })
        : await createFormRow<SavedRecord>(hname, tableName, {
          cardTitle,
          fields: apiFields,
          values,
        });

      if (saved?.row) {
        const savedRow = saved.row;
        setRecords((prev) => {
          if (wasEditing) {
            return prev.map((item) =>
              Number(item.id) === Number(savedRow.id) ? savedRow : item,
            );
          }
          const exists = prev.some((item) => Number(item.id) === Number(savedRow.id));
          return exists ? prev : [...prev, savedRow];
        });
      }

      if (profileLayoutTab !== "edit") {
        resetFormState();
        setIsShowingForm(mode === "saveNext");
      }
      if (enableViewEditToggle) {
        setIsEditingMode(false);
      }
      setSubmitMessage(
        wasEditing
          ? `Updated successfully in ${tableName}.`
          : `Saved successfully to ${tableName}.`,
      );
      await loadRecords({ silent: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save form values.";
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await saveForm("save");
  }

  const recordColumns = useMemo(() => {
    const availableRecordColumns = new Set(
      records.flatMap((record) => Object.keys(record)),
    );
    return [
      "id",
      ...fields.map((field) => columnNameFromFieldId(field.id)),
      "created_at",
      "updated_at",
    ].filter(
      (column, index, array) =>
        array.indexOf(column) === index && availableRecordColumns.has(column),
    );
  }, [records, fields]);

  const effectiveSortColumn = recordColumns.includes(sortColumn)
    ? sortColumn
    : recordColumns[0] ?? "id";

  const displayedRecords = useMemo(() => {
    const query = filterQuery.trim().toLowerCase();
    const filtered = query
      ? records.filter((record) => {
        const colsToCheck =
          filterColumn !== "all" && recordColumns.includes(filterColumn)
            ? [filterColumn]
            : recordColumns;
        return colsToCheck.some((col) => {
          const val = record[col];
          if (val === null || val === undefined) return false;
          const text = Array.isArray(val)
            ? val.join(", ")
            : typeof val === "object"
              ? JSON.stringify(val)
              : String(val);
          return text.toLowerCase().includes(query);
        });
      })
      : records;

    const dir = sortDirection === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const aVal = a[effectiveSortColumn];
      const bVal = b[effectiveSortColumn];
      const aEmpty = aVal === null || aVal === undefined || aVal === "";
      const bEmpty = bVal === null || bVal === undefined || bVal === "";
      if (aEmpty && bEmpty) return 0;
      if (aEmpty) return 1;
      if (bEmpty) return -1;

      const aNum = Number(aVal);
      const bNum = Number(bVal);
      if (
        !Number.isNaN(aNum) &&
        !Number.isNaN(bNum) &&
        typeof aVal !== "boolean" &&
        typeof bVal !== "boolean" &&
        String(aVal).trim() !== "" &&
        String(bVal).trim() !== ""
      ) {
        return (aNum - bNum) * dir;
      }

      const aStr = Array.isArray(aVal) ? aVal.join(", ") : String(aVal);
      const bStr = Array.isArray(bVal) ? bVal.join(", ") : String(bVal);
      return aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: "base" }) * dir;
    });
  }, [records, recordColumns, filterQuery, filterColumn, effectiveSortColumn, sortDirection]);

  const handleToggleColumnSort = (column: string) => {
    if (effectiveSortColumn === column) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  };

  const hasActiveFilter = filterQuery.trim().length > 0;
  const standardFieldCount = fields.filter((field) => !field.fullWidth).length;
  // Determine column count based on explicit prop or field count
  const shouldUseThreeColumns = columns === 3 || (columns === undefined && standardFieldCount >= 6);
  const gridColumnsClass = columns === 1
    ? "lg:grid-cols-1"
    : shouldUseThreeColumns
      ? "lg:grid-cols-3"
      : "lg:grid-cols-2";
  const addButtonLabel = getAddButtonLabel(cardTitle);

  const content = (
    <section className="w-full min-w-0 rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
      <div className="flex flex-col gap-4 border-b border-gray-100 px-6 py-5 dark:border-gray-800 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-medium text-gray-800 dark:text-white/90">
            {cardTitle}
          </h3>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {description}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {enableViewEditToggle && !isEditingMode && isShowingForm ? (
            <button
              type="button"
              onClick={() => setIsEditingMode(true)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-300 text-brand-600 transition hover:bg-brand-50 px-4 py-2.5 text-sm font-medium dark:border-brand-800 dark:text-brand-300 dark:hover:bg-brand-500/10 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25"
              title="Edit Details"
              aria-label="Edit Details"
            >
              <PencilIcon className="h-4 w-4" />
              Edit Details
            </button>
          ) : null}

          {!isShowingForm && profileLayoutTab !== "edit" ? (
            <button
              type="button"
              onClick={() => setIsShowingForm(true)}
              className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25"
            >
              {addButtonLabel}
            </button>
          ) : null}
        </div>
      </div>

      <div className="p-4 sm:p-6">
        {isShowingForm ? (
          <form className="space-y-8" onSubmit={handleSubmit}>
            <div
              className={`grid grid-flow-dense grid-cols-1 items-start gap-4 ${gridColumnsClass}`}
            >
              {fields.map((field) => {
                const helperText = field.note ?? field.hint;
                const shouldShowHelperText =
                  helperText &&
                  !HIDDEN_FIELD_NOTES.has(helperText.trim().toLowerCase());
                const fieldSize = field.size ?? (field.fullWidth ? "full" : "medium");
                const fieldSizeClass = fieldSizeClasses[fieldSize];
                const fieldColumnClass = field.fullWidth
                  ? fieldColumnClasses.full
                  : fieldColumnClasses[fieldSize];
                const colStartClass = field.colStart ? colStartClasses[field.colStart] : "";
                const fieldVal = formValues[field.id];
                const dobError =
                  field.type === "date" && typeof fieldVal === "string"
                    ? validateDateOfBirth(fieldVal)
                    : null;
                const hasError = !!dobError;

                return (
                  <div
                    key={field.id}
                    className={`${fieldColumnClass} ${fieldSizeClass} ${colStartClass}`}
                  >
                    <label
                      htmlFor={field.id}
                      className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400"
                    >
                      {field.label}
                    </label>

                    {!isEditingMode ? (
                      <div className="flex min-h-[2.75rem] w-full items-center rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm text-gray-800 shadow-xs dark:border-gray-700 dark:bg-gray-900/50 dark:text-gray-200">
                        {(() => {
                          const val = formValues[field.id];
                          if (Array.isArray(val)) {
                            return val.filter(Boolean).join(", ") || "—";
                          }
                          if (field.type === "datetime-local") {
                            return formatDateTime(val);
                          }
                          if (field.type === "date") {
                            return formatDateOnly(val);
                          }
                          return val || "—";
                        })()}
                      </div>
                    ) : field.type === "select" ? (
                      <select
                        id={field.id}
                        name={field.id}
                        value={typeof formValues[field.id] === "string" ? formValues[field.id] : ""}
                        onChange={(e) => updateFieldValue(field, e.target.value)}
                        className="h-11 w-full rounded-lg border border-gray-300 bg-transparent px-4 py-2.5 pr-10 text-sm text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:focus:border-brand-800"
                      >
                        <option value="" disabled>
                          Select {field.label}
                        </option>
                        {(field.options ?? []).map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    ) : field.type === "multiselect" ? (
                      <MultiSelect
                        id={field.id}
                        options={field.options ?? []}
                        value={Array.isArray(fieldVal) ? fieldVal : []}
                        onChange={(nextValues) => updateFieldValue(field, nextValues)}
                        placeholder={field.placeholder ?? `Select ${field.label}`}
                      />
                    ) : field.type === "checkbox" ? (
                      <div className="space-y-2">
                        {(field.options ?? []).map((option) => (
                          <label
                            key={option}
                            className="flex cursor-pointer items-center gap-2"
                          >
                            <input
                              type="checkbox"
                              name={field.id}
                              value={option}
                              checked={
                                Array.isArray(formValues[field.id]) &&
                                formValues[field.id].includes(option)
                              }
                              onChange={(e) => {
                                const rawValue = formValues[field.id];
                                const currentValues: string[] = Array.isArray(rawValue) ? rawValue : [];
                                const nextValues = e.target.checked
                                  ? [...currentValues, option]
                                  : currentValues.filter((current) => current !== option);
                                updateFieldValue(field, nextValues);
                              }}
                              className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                            />
                            <span className="text-sm text-gray-700 dark:text-gray-300">
                              {option}
                            </span>
                          </label>
                        ))}
                      </div>
                    ) : field.type === "textarea" ? (
                      <textarea
                        id={field.id}
                        name={field.id}
                        rows={4}
                        placeholder={field.placeholder}
                        maxLength={field.maxLength}
                        value={typeof formValues[field.id] === "string" ? formValues[field.id] : ""}
                        onChange={(e) => updateFieldValue(field, e.target.value)}
                        className="w-full rounded-lg border border-gray-300 bg-transparent px-4 py-3 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30 dark:focus:border-brand-800"
                      />
                    ) : field.type === "phone" ? (
                      <PhoneInputField
                        id={field.id}
                        name={field.id}
                        value={(typeof formValues[field.id] === "string" ? formValues[field.id] : "") as string}
                        onChange={(val) => updateFieldValue(field, val)}
                        placeholder={field.placeholder}
                        required={false}
                      />
                    ) : field.type === "date" ? (
                      <DatePicker
                        value={(typeof formValues[field.id] === "string" ? formValues[field.id] : "") as string}
                        onChange={(val) => updateFieldValue(field, val)}
                        className="w-full"
                      />
                    ) : (
                      <>
                        <input
                          id={field.id}
                          name={field.id}
                          type={field.type === "display" ? "text" : field.type}
                          list={
                            field.suggestions && field.suggestions.length > 0
                              ? `${field.id}-suggestions`
                              : undefined
                          }
                          placeholder={field.placeholder}
                          min={field.min}
                          max={field.max}
                          step={field.step}
                          maxLength={field.maxLength}
                          pattern={field.pattern}
                          inputMode={field.inputMode}
                          readOnly={field.type === "display"}
                          value={typeof formValues[field.id] === "string" ? formValues[field.id] : ""}
                          onChange={(e) => {
                            let val = e.target.value;
                            let changed = false;
                            if (field.pattern === "[a-zA-Z\\s]*") {
                              val = val.replace(/[^a-zA-Z\s]/g, "");
                              changed = true;
                            } else if (
                              field.pattern === "[0-9]*" ||
                              field.pattern === "[0-9]{10}" ||
                              field.pattern === "[0-9]{6}"
                            ) {
                              val = val.replace(/[^0-9]/g, "");
                              if (field.pattern === "[0-9]{10}" || field.inputMode === "tel") {
                                val = val.slice(0, 10);
                              }
                              changed = true;
                            } else if (field.pattern === "[a-zA-Z0-9]*") {
                              val = val.replace(/[^a-zA-Z0-9]/g, "");
                              changed = true;
                            }
                            if (changed) e.target.value = val;
                            updateFieldValue(field, val);
                          }}
                          className={`h-11 w-full rounded-lg border bg-transparent px-4 py-2.5 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:outline-hidden focus:ring-3 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30 ${hasError
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500/20 dark:border-red-500"
                            : "border-gray-300 focus:border-brand-300 focus:ring-brand-500/10 dark:border-gray-700 dark:focus:border-brand-800"
                            }`}
                        />
                        {field.suggestions && field.suggestions.length > 0 && (
                          <datalist id={`${field.id}-suggestions`}>
                            {field.suggestions.map((opt) => (
                              <option key={opt} value={opt} />
                            ))}
                          </datalist>
                        )}
                      </>
                    )}

                    {hasError ? (
                      <p className="mt-1.5 text-xs text-red-500">
                        {dobError}
                      </p>
                    ) : shouldShowHelperText ? (
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-gray-400">
                        {helperText}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {children && (
              <div className="mt-8">
                {typeof children === "function"
                  ? children({ formValues, updateFieldValueById, formStateVersion })
                  : children}
              </div>
            )}

            <div className="flex flex-col gap-3 border-t border-gray-100 pt-5 dark:border-gray-800 sm:flex-row sm:items-center sm:justify-between">
              {profileLayoutTab !== "edit" ? (
                <Link
                  href={backHref}
                  className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                >
                  {backButtonText}
                </Link>
              ) : <div />}

              {isEditingMode ? (
                <div className="flex flex-wrap justify-end gap-3">
                  {enableViewEditToggle ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (editingRecordId) {
                          const record = records.find(r => Number(r.id) === editingRecordId);
                          if (record) {
                            const nextValues = buildInitialFormValues(fields);
                            for (const field of fields) {
                              const recordValue = record[field.id] ?? record[columnNameFromFieldId(field.id)];
                              nextValues[field.id] = normalizeRecordValue(recordValue, field);
                            }
                            setFormValues(nextValues);
                          }
                        } else {
                          resetFormState();
                        }
                        setIsEditingMode(false);
                      }}
                      className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                    >
                      Cancel
                    </button>
                  ) : profileLayoutTab !== "edit" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          resetFormState();
                          setIsShowingForm(false);
                        }}
                        className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void saveForm("saveNext")}
                        className="inline-flex items-center justify-center rounded-lg border border-brand-500 px-4 py-2.5 text-sm font-medium text-brand-500 transition hover:bg-brand-50 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25 dark:border-brand-500 dark:text-brand-400 dark:hover:bg-brand-500/10"
                      >
                        {isSubmitting ? "Saving..." : "Save Next"}
                      </button>
                    </>
                  ) : null}
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25"
                  >
                    {isSubmitting ? "Saving..." : "Save"}
                  </button>
                </div>
              ) : null}
            </div>

            {submitMessage ? (
              <p className="text-sm text-green-600 dark:text-green-400">
                {submitMessage}
              </p>
            ) : null}

            {submitError ? (
              <p className="text-sm text-red-600 dark:text-red-400">
                {submitError}
              </p>
            ) : null}
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-medium text-gray-800 dark:text-white/90">
                  Saved Records
                </h3>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  {hasActiveFilter
                    ? `Showing ${displayedRecords.length} of ${records.length} records in `
                    : "Entries stored in the "}
                  <span className="font-medium">{tableName}</span> table.
                </p>
              </div>

              {records.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowFilterBar((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${showFilterBar || hasActiveFilter
                        ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-500/10 dark:text-brand-300"
                        : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-white/5"
                      }`}
                  >
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                    </svg>
                    Filter
                    {hasActiveFilter ? (
                      <span className="ml-0.5 rounded-full bg-brand-500 px-1.5 py-0.2 text-[10px] text-white">
                        1
                      </span>
                    ) : null}
                  </button>

                  <div className="inline-flex items-center overflow-hidden rounded-lg border border-gray-300 bg-white dark:border-gray-700 dark:bg-gray-900">
                    <select
                      aria-label="Sort by column"
                      value={effectiveSortColumn}
                      onChange={(e) => setSortColumn(e.target.value)}
                      className="bg-transparent px-2.5 py-2 text-xs font-medium text-gray-700 focus:outline-hidden dark:text-gray-300"
                    >
                      {recordColumns.map((col) => (
                        <option key={col} value={col} className="dark:bg-gray-900">
                          Sort: {col.replace(/_/g, " ")}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"))
                      }
                      title={sortDirection === "asc" ? "Ascending order" : "Descending order"}
                      className="inline-flex items-center gap-1 border-l border-gray-300 px-2.5 py-2 text-xs font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                    >
                      {sortDirection === "asc" ? "Asc ↑" : "Desc ↓"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {showFilterBar && records.length > 0 && (
              <div className="flex flex-col gap-2 rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-white/[0.02] sm:flex-row sm:items-center">
                <select
                  aria-label="Filter column"
                  value={filterColumn}
                  onChange={(e) => setFilterColumn(e.target.value)}
                  className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-700 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                >
                  <option value="all">All columns</option>
                  {recordColumns.map((col) => (
                    <option key={col} value={col}>
                      {col.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Type to filter records..."
                  className="h-9 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30"
                />

                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterQuery("");
                      setFilterColumn("all");
                    }}
                    className="h-9 rounded-lg border border-gray-300 px-3 text-xs font-medium text-gray-600 transition hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            {submitMessage ? (
              <p className="text-sm text-green-600 dark:text-green-400">
                {submitMessage}
              </p>
            ) : null}

            {submitError ? (
              <p className="text-sm text-red-600 dark:text-red-400">
                {submitError}
              </p>
            ) : null}

            {isLoadingRecords ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Loading saved records...
              </p>
            ) : records.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                No records saved yet.
              </p>
            ) : displayedRecords.length === 0 ? (
              <div className="flex items-center justify-between rounded-lg border border-dashed border-gray-200 px-4 py-3 text-sm text-gray-500 dark:border-gray-800 dark:text-gray-400">
                <span>No records match your current filter.</span>
                <button
                  type="button"
                  onClick={() => {
                    setFilterQuery("");
                    setFilterColumn("all");
                  }}
                  className="font-medium text-brand-600 hover:underline dark:text-brand-400"
                >
                  Clear filter
                </button>
              </div>
            ) : (
              <div className="w-full min-w-0 overflow-x-auto">
                <table className="w-full min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
                  <thead>
                    <tr>
                      {recordColumns.map((column) => (
                        <th
                          key={column}
                          className="px-4 py-3 text-left font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400"
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleColumnSort(column)}
                            className="inline-flex items-center gap-1 uppercase tracking-wide transition hover:text-gray-800 dark:hover:text-white"
                          >
                            <span>{column.replace(/_/g, " ")}</span>
                            {effectiveSortColumn === column ? (
                              <span className="text-brand-500">
                                {sortDirection === "asc" ? "↑" : "↓"}
                              </span>
                            ) : null}
                          </button>
                        </th>
                      ))}
                      <th className="px-4 py-3 text-left font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {displayedRecords.map((record, index) => (
                      <tr key={`${String(record.id ?? index)}-${index}`}>
                        {recordColumns.map((column) => {
                          const value = record[column];
                          const matchedField = fields.find(
                            (f) => f.id === column || columnNameFromFieldId(f.id) === column,
                          );
                          const isDateOnlyColumn = matchedField?.type === "date" || isDateOnlyString(value);
                          const isDateTimeColumn =
                            matchedField?.type === "datetime-local" ||
                            column === "created_at" ||
                            column === "updated_at" ||
                            column === "active_from" ||
                            column === "inactive_from" ||
                            column === "inactive_date_from" ||
                            column.endsWith("_at") ||
                            isTimestampString(value);

                          if (value === null || value === undefined || value === "") {
                            return (
                              <td
                                key={`${index}-${column}`}
                                className="px-4 py-3 text-gray-700 dark:text-gray-300"
                              >
                                —
                              </td>
                            );
                          }

                          if (isDateOnlyColumn && !isDateTimeColumn) {
                            return (
                              <td
                                key={`${index}-${column}`}
                                className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300"
                              >
                                <FormattedDateTime value={value} mode="date" />
                              </td>
                            );
                          }

                          if (isDateTimeColumn) {
                            return (
                              <td
                                key={`${index}-${column}`}
                                className="px-4 py-3 text-gray-700 dark:text-gray-300"
                              >
                                <FormattedDateTime value={value} mode="datetime" multiline />
                              </td>
                            );
                          }

                          const displayValue = Array.isArray(value)
                            ? value.join(", ")
                            : typeof value === "object" && value !== null
                              ? JSON.stringify(value)
                              : value;

                          return (
                            <td
                              key={`${index}-${column}`}
                              className="px-4 py-3 text-gray-700 dark:text-gray-300"
                            >
                              {displayValue === null ||
                                displayValue === undefined ||
                                displayValue === ""
                                  ? "—"
                                  : String(displayValue)}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleEditRecord(record)}
                              title="Edit record"
                              aria-label="Edit record"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-brand-300 text-brand-600 transition hover:bg-brand-50 dark:border-brand-800 dark:text-brand-300 dark:hover:bg-brand-500/10"
                            >
                              <PencilIcon className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const recordId = Number(record.id);
                                if (Number.isInteger(recordId) && recordId > 0) {
                                  void handleDeleteRecord(recordId);
                                }
                              }}
                              title="Delete record"
                              aria-label="Delete record"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-red-300 text-red-600 transition hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-500/10"
                            >
                              <TrashBinIcon className="h-4 w-4" />
                            </button>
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
      </div>
    </section>
  );

  return (
    <PageLayout title={profileLayoutTab ? "Patient Profile" : title}>
      {profileLayoutTab ? (
        <PatientProfileLayout activeTab={profileLayoutTab} hname={hname}>
          {content}
        </PatientProfileLayout>
      ) : (
        content
      )}
    </PageLayout>
  );
}

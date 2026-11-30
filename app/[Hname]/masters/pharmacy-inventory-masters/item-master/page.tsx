"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";
import { fetchFormRowsBatch } from "@/lib/api";

const DOSAGE_FORM_OPTIONS = [
  "Tablet",
  "Capsule",
  "Syrup",
  "Suspension",
  "Injection",
  "Ointment",
  "Cream",
  "Drops",
  "Inhaler",
  "Powder",
  "IV Fluid",
  "Consumable",
  "Surgical",
  "Other",
];

export default function ItemMasterPage() {
  const params = useParams();
  const hname = params?.Hname as string;
  const [itemCategoryOptions, setItemCategoryOptions] = useState<string[]>([]);
  const [uomOptions, setUomOptions] = useState<string[]>([]);
  const [manufacturerOptions, setManufacturerOptions] = useState<string[]>([]);
  const [genericOptions, setGenericOptions] = useState<string[]>([]);
  const [taxRateSuggestions, setTaxRateSuggestions] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    async function loadMasterOptions() {
      if (!hname) return;

      try {
        const tables = await fetchFormRowsBatch<Record<string, unknown>>(hname, [
          "item_category_master",
          "uom_master",
          "manufacturer_master",
          "generic_master",
          "tax_master",
        ]);
        if (!active) return;

        const categories = (tables.item_category_master ?? [])
          .map((row) => String(row.group_name ?? row.groupName ?? "").trim())
          .filter(Boolean);

        const uoms = (tables.uom_master ?? [])
          .map((row) => {
            const code = String(row.uom_code ?? row.uomCode ?? "").trim();
            const description = String(
              row.uom_description ?? row.uomDescription ?? "",
            ).trim();
            if (!code) return "";
            return description ? `${code} - ${description}` : code;
          })
          .filter(Boolean);

        const manufacturers = (tables.manufacturer_master ?? [])
          .map((row) => {
            const code = String(
              row.manufacturer_code ?? row.manufacturerCode ?? "",
            ).trim();
            const name = String(
              row.manufacturer_name ?? row.manufacturerName ?? "",
            ).trim();
            if (!code && !name) return "";
            if (code && name) return `${code} - ${name}`;
            return name || code;
          })
          .filter(Boolean);

        const generics = (tables.generic_master ?? [])
          .map((row) => String(row.generic_name ?? row.genericName ?? "").trim())
          .filter(Boolean);

        const taxRates = (tables.tax_master ?? [])
          .filter((row) => String(row.status ?? "Active").toLowerCase() !== "inactive")
          .map((row) => {
            const rate = Number(row.tax_rate ?? row.taxRate);
            return Number.isFinite(rate) && rate >= 0 ? String(rate) : "";
          })
          .filter(Boolean);

        setItemCategoryOptions(Array.from(new Set(categories)));
        setUomOptions(Array.from(new Set(uoms)));
        setManufacturerOptions(Array.from(new Set(manufacturers)));
        setGenericOptions(Array.from(new Set(generics)));
        setTaxRateSuggestions(Array.from(new Set(taxRates)));
      } catch (error) {
        console.error("Failed to load Item Master lookup options", error);
      }
    }

    void loadMasterOptions();
    return () => {
      active = false;
    };
  }, [hname]);

  const itemMasterFields: MastersFormField[] = useMemo(
    () => [
      {
        id: "itemCode",
        label: "Item Code (SKU)",
        type: "text",
        pattern: "[a-zA-Z0-9]*",
        placeholder: "e.g. MED001",
      },
      {
        id: "itemName",
        label: "Brand / Item Name",
        type: "text",
        maxLength: 255,
        placeholder: "e.g. Dolo 650",
      },
      {
        id: "genericName",
        label: "Generic / Salt Name",
        type: "text",
        maxLength: 255,
        suggestions: genericOptions,
        placeholder: "e.g. Paracetamol",
        hint: "Used to group multiple manufacturers for doctor prescribing & pharmacist substitution",
      },
      {
        id: "medicineCombination",
        label: "Composition / Formula",
        type: "text",
        maxLength: 255,
        placeholder: "e.g. Paracetamol IP 650mg",
      },
      {
        id: "strength",
        label: "Strength / Concentration",
        type: "text",
        maxLength: 100,
        placeholder: "e.g. 650 mg, 250mg/5ml",
      },
      {
        id: "dosageForm",
        label: "Dosage Form",
        type: "select",
        options: DOSAGE_FORM_OPTIONS,
        defaultValue: "Tablet",
      },
      {
        id: "itemCategory",
        label: "Item Category",
        type: "select",
        options: itemCategoryOptions,
      },
      {
        id: "manufacturer",
        label: "Manufacturer",
        type: "select",
        options: manufacturerOptions,
      },
      {
        id: "purchaseUom",
        label: "Purchase UOM",
        type: "select",
        options: uomOptions,
      },
      {
        id: "saleUom",
        label: "Sale UOM",
        type: "select",
        options: uomOptions,
      },
      {
        id: "conversionFactor",
        label: "Conversion Factor",
        type: "number",
        min: 1,
        step: "1",
        defaultValue: "1",
        placeholder: "Sale units per 1 Purchase unit (e.g. 10)",
      },
      {
        id: "hsnCode",
        label: "HSN / SAC Code",
        type: "text",
        maxLength: 30,
        placeholder: "e.g. 3004",
      },
      {
        id: "taxPercent",
        label: "Default Tax / GST Slab %",
        type: "number",
        min: 0,
        max: 100,
        step: "0.01",
        suggestions: taxRateSuggestions,
        placeholder: "Reference slab only (e.g. 5, 12)",
      },
      {
        id: "prescriptionRequired",
        label: "Dispensing Class",
        type: "select",
        options: ["Rx (Prescription)", "OTC (Over the Counter)", "Schedule H / Controlled"],
        defaultValue: "Rx (Prescription)",
      },
      {
        id: "minimumStockQty",
        label: "Min Reorder Qty (Sale UOM)",
        type: "number",
        min: 0,
      },
      {
        id: "maximumStockQty",
        label: "Max Stock Qty (Sale UOM)",
        type: "number",
        min: 0,
      },
      {
        id: "status",
        label: "Status",
        type: "select",
        options: ["Active", "Inactive"],
        defaultValue: "Active",
      },
    ],
    [itemCategoryOptions, uomOptions, manufacturerOptions, genericOptions, taxRateSuggestions],
  );

  return (
    <MastersFormPage
      title="Masters - Pharmacy Inventory Masters - Item Master"
      cardTitle="Item Master (Medicine)"
      description="Catalog setup for medicines & consumables. Live stock batches are received in Inventory & Stock; selling prices are configured in Pricing."
      fields={itemMasterFields}
    />
  );
}

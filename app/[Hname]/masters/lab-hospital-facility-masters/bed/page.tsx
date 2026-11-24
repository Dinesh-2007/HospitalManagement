"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";
import { fetchFormRows } from "@/lib/api";

export default function BedPage() {
  const params = useParams();
  const hname = params?.Hname as string;
  const [wardOptions, setWardOptions] = useState<string[]>([]);
  const [bedTypeOptions, setBedTypeOptions] = useState<string[]>([]);

  useEffect(() => {
    async function loadOptions() {
      if (!hname) {
        return;
      }

      try {
        const [wardRows, bedTypeRows] = await Promise.all([
          fetchFormRows<Record<string, unknown>>(hname, "ward_master").catch(() => null),
          fetchFormRows<Record<string, unknown>>(hname, "bed_type_master").catch(() => null),
        ]);

        if (wardRows) {
          const options = wardRows.map(row => {
            const code = String(row.code ?? "").trim();
            const description = String(row.description ?? "").trim();
            if (!code) return "";
            return description ? `${code} - ${description}` : code;
          }).filter(Boolean);
          setWardOptions(options);
        }

        if (bedTypeRows) {
          const options = bedTypeRows.map(row => {
            const code = String(row.code ?? "").trim();
            const description = String(row.description ?? "").trim();
            if (!code) return "";
            return description ? `${code} - ${description}` : code;
          }).filter(Boolean);
          setBedTypeOptions(options);
        }
      } catch (error) {
        console.error("Failed to load options", error);
      }
    }

    void loadOptions();
  }, [hname]);

  const bedFields: MastersFormField[] = useMemo(
    () => [
      { id: "code", label: "Code", type: "text", pattern: "[a-zA-Z0-9]*" },
      { id: "description", label: "Description", type: "text", maxLength: 500, pattern: "[a-zA-Z\\s]*" },
      { id: "bedNumber", label: "Bed Number", type: "text", maxLength: 50 },
      {
        id: "bedType",
        label: "Bed Type",
        type: "select",
        options: bedTypeOptions,
      },
      { id: "rate", label: "Rate", type: "number" },
      { id: "charge", label: "Charge Per Day", type: "number" },
      {
        id: "status",
        label: "Status",
        type: "select",
        options: [
          "Available",
          "Occupied",
          "Reserved",
          "Cleaning",
          "Maintenance",
          "Blocked",
        ],
      },
      {
        id: "ward",
        label: "Ward",
        type: "select",
        options: wardOptions,
      },
      { id: "roomName", label: "Room", type: "text", maxLength: 200 },
      { id: "buildingName", label: "Building", type: "text", maxLength: 200 },
      { id: "floorName", label: "Floor", type: "text", maxLength: 200 },
      { id: "departmentName", label: "Department", type: "text", maxLength: 200 },
      { id: "wardName", label: "Ward Name", type: "text", maxLength: 200 },
      { id: "activeFrom", label: "Active From", type: "datetime-local" },
      { id: "inactiveFrom", label: "Inactive From", type: "datetime-local" },
      {
        id: "inactiveReason",
        label: "Inactive Reason",
        type: "textarea",
        fullWidth: true,
      },
    ],
    [wardOptions, bedTypeOptions],
  );

  return (
    <MastersFormPage
      title="Masters - Lab Hospital Facility Masters - Bed"
      cardTitle="Bed Master"
      description=""
      fields={bedFields}
    />
  );
}

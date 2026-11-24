"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";
import { fetchFormRows } from "@/lib/api";

export default function FloorMasterPage() {
  const params = useParams();
  const hname = params?.Hname as string;
  const [buildingOptions, setBuildingOptions] = useState<string[]>([]);

  useEffect(() => {
    async function loadBuildingOptions() {
      if (!hname) return;

      try {
        const rows = await fetchFormRows<Record<string, unknown>>(hname, "building_master");
        const options = rows
          .map((row) => {
            const code = String(row.code ?? "").trim();
            const name = String(row.building_name ?? "").trim();
            if (!code) return "";
            return name ? `${code} - ${name}` : code;
          })
          .filter(Boolean);

        setBuildingOptions(options);
      } catch (error) {
        console.error("Failed to load building options", error);
      }
    }

    void loadBuildingOptions();
  }, [hname]);

  const floorMasterFields: MastersFormField[] = useMemo(
    () => [
      { id: "code", label: "Code", type: "text", pattern: "[a-zA-Z0-9]*" },
      { id: "floorName", label: "Floor Name", type: "text", maxLength: 200 },
      { id: "floorNumber", label: "Floor Number", type: "number", min: 0 },
      {
        id: "building",
        label: "Building",
        type: "select",
        options: buildingOptions,
      },
      { id: "activeFrom", label: "Active From", type: "datetime-local" },
      {
        id: "inactiveDateFrom",
        label: "Inactivate Date From",
        type: "datetime-local",
      },
      {
        id: "inactiveReason",
        label: "Inactivate Reason",
        type: "textarea",
        fullWidth: true,
      },
    ],
    [buildingOptions]
  );

  return (
    <MastersFormPage
      title="Masters - Lab Hospital Facility Masters - Floor Master"
      cardTitle="Floor Master"
      description=""
      fields={floorMasterFields}
    />
  );
}

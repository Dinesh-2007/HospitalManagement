"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { PageLayout } from "../../../../components/page-layout";
import { FormattedDateTime } from "../../../../components/ui/formatted-date-time";
import { bedStatusColor } from "../../../../lib/infrastructure";
import { fetchInfrastructure, postInfrastructureAction, searchPatients } from "@/lib/api";
import { getCurrentUser } from "../../../../app/actions/user";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";

const ALLOCATION_TOPICS = ["consultations", "infrastructure", "housekeeping"] as const;

/* ─── Types ─── */

type Row = Record<string, unknown>;
type StepId = "block" | "floor" | "department" | "ward" | "beds";

type PatientRecord = {
  patient_id: string;
  patient_name: string;
  mobile?: string;
  dob?: string;
};

type HierarchyData = {
  buildings: Row[];
  floors: Row[];
  floorDepartments: Row[];
  wardInstances: Row[];
  wardMasters: Row[];
  rooms: Row[];
  beds: Row[];
};

/* ─── Pure helper functions (module-level, no closures) ─── */

function floorsOf(h: HierarchyData, building: Row): Row[] {
  return (h.floors ?? []).filter(
    (f) => String(f.building_id) === String(building.id)
  );
}

function deptsOf(h: HierarchyData, floor: Row | null, building: Row): Row[] {
  const fds = (h.floorDepartments ?? []).filter((fd) =>
    floor
      ? String(fd.floor_id) === String(floor.id)
      : String(fd.building_id) === String(building.id)
  );
  const map = new Map<string, Row>();
  fds.forEach((fd) => {
    const name = String(fd.department_name ?? "");
    if (name && !map.has(name.toLowerCase())) map.set(name.toLowerCase(), fd);
  });
  return Array.from(map.values());
}

function wardsOf(
  h: HierarchyData,
  dept: string,
  floor: Row | null,
  building: Row
): Row[] {
  const floorName = floor ? String(floor.floor_name ?? "") : "";
  const bldName = String(building.building_name ?? "");
  const wardMap = new Map<string, Row>();

  (h.wardInstances ?? []).forEach((w) => {
    const wDept = String(w.department_name ?? "");
    const wFloor = String(w.floor_name ?? "");
    const wBld = String(w.building_name ?? "");
    if (
      wDept.toLowerCase() === dept.toLowerCase() &&
      (!floorName || wFloor.toLowerCase() === floorName.toLowerCase()) &&
      wBld.toLowerCase() === bldName.toLowerCase()
    ) {
      const type = String(w.ward_type ?? "");
      if (type && !wardMap.has(type.toLowerCase()))
        wardMap.set(type.toLowerCase(), w);
    }
  });

  // Fallback to ward_master if no instances found
  if (wardMap.size === 0) {
    (h.wardMasters ?? []).forEach((w) => {
      const desc = String(w.description ?? w.code ?? "");
      if (desc && !wardMap.has(desc.toLowerCase()))
        wardMap.set(desc.toLowerCase(), { ward_type: desc, _from_master: true });
    });
  }

  return Array.from(wardMap.values());
}

function bedsOfWard(
  h: HierarchyData,
  ward: string,
  dept: string,
  building: Row,
  floor: Row | null
): Row[] {
  const bN = String(building.building_name ?? "").toLowerCase();
  const fN = floor ? String(floor.floor_name ?? "").toLowerCase() : "";
  return (h.beds ?? []).filter((b) => {
    const bW = String(b.ward_name ?? b.ward ?? "").toLowerCase();
    const bD = String(b.department_name ?? "").toLowerCase();
    const bB = String(b.building_name ?? "").toLowerCase();
    const bF = String(b.floor_name ?? "").toLowerCase();
    return (
      bW === ward.toLowerCase() &&
      bD === dept.toLowerCase() &&
      bB === bN &&
      (!fN || bF === fN)
    );
  });
}

function bedsOfBuilding(h: HierarchyData, building: Row): Row[] {
  const name = String(building.building_name ?? "").toLowerCase();
  return (h.beds ?? []).filter(
    (b) => String(b.building_name ?? "").toLowerCase() === name
  );
}

function bedsOfFloor(h: HierarchyData, floor: Row, building: Row): Row[] {
  const bN = String(building.building_name ?? "").toLowerCase();
  const fN = String(floor.floor_name ?? "").toLowerCase();
  return (h.beds ?? []).filter(
    (b) =>
      String(b.building_name ?? "").toLowerCase() === bN &&
      String(b.floor_name ?? "").toLowerCase() === fN
  );
}

function bedsOfDept(
  h: HierarchyData,
  dept: string,
  building: Row,
  floor: Row | null
): Row[] {
  const bN = String(building.building_name ?? "").toLowerCase();
  const fN = floor ? String(floor.floor_name ?? "").toLowerCase() : "";
  return (h.beds ?? []).filter((b) => {
    const bD = String(b.department_name ?? "").toLowerCase();
    const bB = String(b.building_name ?? "").toLowerCase();
    const bF = String(b.floor_name ?? "").toLowerCase();
    return bD === dept.toLowerCase() && bB === bN && (!fN || bF === fN);
  });
}

function stats(beds: Row[]) {
  let available = 0,
    occupied = 0;
  beds.forEach((b) => {
    const s = String(b.status || "Available");
    if (s === "Available") available++;
    else if (s === "Occupied") occupied++;
  });
  return { total: beds.length, available, occupied };
}

/* ─── CSS keyframes ─── */

const ANIM_CSS = `
@keyframes bedStepIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
.bed-step-in{animation:bedStepIn .32s ease-out both}
@keyframes bedCardPop{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:scale(1)}}
.bed-card-pop{animation:bedCardPop .25s ease-out both}
`;

/** Returns the best human-readable label for a bed row */
function bedLabel(bed: Row): string {
  return String(bed.bed_id || bed.description || bed.bed_number || bed.code || "Bed");
}

/* ═══════════════════════════════════════════════════════════
   Bed Allocation Page – Step-by-step hospital structure
   ═══════════════════════════════════════════════════════════ */

type UnallocatedInpatient = {
  id: number;
  patient_id?: string | null;
  appt_patient_id?: string | null;
  patient_name?: string | null;
  appt_patient_name?: string | null;
  patient_details?: string | null;
  patient_phone?: string | null;
  mobile?: string | null;
  token_number?: string | null;
  diagnosis_name?: string | null;
  doctor?: string | null;
  doctor_name?: string | null;
  created_at?: string | null;
};

export default function BedAllocationPage() {
  const params = useParams();
  const hname = params?.Hname as string;

  /* ── State ── */
  const [currentUser, setCurrentUser] = useState("");
  const [hierarchy, setHierarchy] = useState<HierarchyData | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<"direct" | "queue">("direct");
  const [queueAllocationPatient, setQueueAllocationPatient] = useState<UnallocatedInpatient | null>(null);
  const [unallocatedInpatients, setUnallocatedInpatients] = useState<UnallocatedInpatient[]>([]);
  const [isQueueLoading, setIsQueueLoading] = useState(false);

  const [currentStep, setCurrentStep] = useState<StepId>("block");
  const [selectedBuilding, setSelectedBuilding] = useState<Row | null>(null);
  const [selectedFloor, setSelectedFloor] = useState<Row | null>(null);
  const [selectedDepartment, setSelectedDepartment] = useState("");
  const [selectedWard, setSelectedWard] = useState("");
  const [selectedBed, setSelectedBed] = useState<Row | null>(null);

  const [patientSearchQuery, setPatientSearchQuery] = useState("");
  const [patientSearchResults, setPatientSearchResults] = useState<
    PatientRecord[]
  >([]);
  const [isSearchingPatient, setIsSearchingPatient] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<PatientRecord | null>(
    null
  );

  const [isAllocating, setIsAllocating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchUnallocated = useCallback(async () => {
    setIsQueueLoading(true);
    try {
      const d = await fetchInfrastructure<{ rows?: UnallocatedInpatient[] }>(hname, {
        action: "unallocated_inpatients",
      });
      setUnallocatedInpatients(d.rows || []);
    } catch {
      setUnallocatedInpatients([]);
    } finally {
      setIsQueueLoading(false);
    }
  }, [hname]);

  useEffect(() => {
    if (!hname) return;
    const t = window.setTimeout(() => {
      void fetchUnallocated();
    }, 0);
    return () => window.clearTimeout(t);
  }, [hname, fetchUnallocated]);

  const refreshLiveData = useCallback(async () => {
    if (!hname) return;
    try {
      const [unallocatedData, hierarchyData] = await Promise.all([
        fetchInfrastructure<{ rows?: UnallocatedInpatient[] }>(hname, {
          action: "unallocated_inpatients",
        }),
        fetchInfrastructure<HierarchyData>(hname, { action: "hierarchy" }),
      ]);
      setUnallocatedInpatients(unallocatedData.rows || []);
      setHierarchy(hierarchyData);
    } catch {
      // Preserve current screen state if background refresh fails
    }
  }, [hname]);

  const handleSelectFromQueue = (patient: UnallocatedInpatient) => {
    const pid = patient.patient_id || patient.appt_patient_id || "N/A";
    const pName = patient.patient_name || patient.appt_patient_name || "Unknown Patient";
    const mobile = patient.patient_phone || patient.mobile || "";

    setQueueAllocationPatient({
      ...patient,
      id: patient.id,
      patient_id: pid,
      patient_name: pName,
      token_number: patient.token_number,
      mobile,
    });

    setSelectedPatient({
      patient_id: pid,
      patient_name: pName,
      mobile,
    });

    setSelectedBed(null);
    setPatientSearchQuery("");
    setPatientSearchResults([]);
    setError(null);
    setMessage(null);
    setActiveTab("direct");
    setCurrentStep("block");
    setSelectedBuilding(null);
    setSelectedFloor(null);
    setSelectedDepartment("");
    setSelectedWard("");
  };

  // ── Occupied bed action modal ──
  const [occupiedBedModal, setOccupiedBedModal] = useState<Row | null>(null);

  // ── Transfer mode ──
  type TransferMode = "idle" | "selecting"; // idle = not transferring, selecting = picking new bed
  const [transferMode, setTransferMode] = useState<TransferMode>("idle");
  const [transferSourceBed, setTransferSourceBed] = useState<Row | null>(null); // the occupied bed being transferred FROM
  const [transferTargetBed, setTransferTargetBed] = useState<Row | null>(null); // new bed picked by user
  const [isTransferring, setIsTransferring] = useState(false);
  const [showTransferConfirm, setShowTransferConfirm] = useState(false);

  useLiveRefresh(hname, ALLOCATION_TOPICS, refreshLiveData, {
    paused: Boolean(selectedBed || occupiedBedModal || isAllocating || transferMode === "selecting"),
  });

  /* ── Load session user ── */
  useEffect(() => {
    if (!hname) return;
    getCurrentUser(hname)
      .then((u) => {
        if (u) setCurrentUser(u);
      })
      .catch(() => { });
  }, [hname]);

  /* ── Load ALL hierarchy data & run initial auto-skip cascade ── */
  useEffect(() => {
    if (!hname) return;
    let active = true;
    const t = window.setTimeout(() => {
      setIsLoading(true);
      (async () => {
        try {
          // Reset any beds stuck at "Cleaning" (no active patient) back to Available
          await postInfrastructureAction(hname, "resetCleaning").catch(() => { });

          // Migrate existing beds to the new [BuildCode][FloorNum]R[RoomNum]B[BedIndex] ID format
          await postInfrastructureAction(hname, "migrateBedIds").catch(() => { });

          const data = await fetchInfrastructure<HierarchyData>(hname, { action: "hierarchy" });
          if (!active) return;
          setHierarchy(data);
          const blds = data.buildings ?? [];

          // No buildings or multiple → show block selection
          if (blds.length === 0 || blds.length >= 2) {
            setCurrentStep("block");
            return;
          }

          // Single building → auto-skip & cascade
          const b = blds[0];
          setSelectedBuilding(b);

          const fls = floorsOf(data, b);
          if (fls.length >= 2) {
            setCurrentStep("floor");
            return;
          }
          const f = fls[0] ?? null;
          setSelectedFloor(f);

          const ds = deptsOf(data, f, b);
          if (ds.length >= 2) {
            setCurrentStep("department");
            return;
          }
          const d = ds.length === 1 ? String(ds[0].department_name) : "";
          setSelectedDepartment(d);
          if (!d) {
            setCurrentStep("beds");
            return;
          }

          const ws = wardsOf(data, d, f, b);
          if (ws.length >= 2) {
            setCurrentStep("ward");
            return;
          }
          setSelectedWard(ws.length === 1 ? String(ws[0].ward_type) : "");
          setCurrentStep("beds");
        } catch { /* ignore */ } finally {
          if (active) setIsLoading(false);
        }
      })();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [hname]);

  /* ─────────────────────────────────────────────
     Selection handlers with auto-skip cascade
     ───────────────────────────────────────────── */

  function handleSelectBuilding(b: Row) {
    if (!hierarchy) return;
    setSelectedBuilding(b);
    setSelectedFloor(null);
    setSelectedDepartment("");
    setSelectedWard("");
    setSelectedBed(null);
    if (!queueAllocationPatient) setSelectedPatient(null);
    setMessage(null);
    setError(null);

    const fls = floorsOf(hierarchy, b);
    if (fls.length >= 2) {
      setCurrentStep("floor");
      return;
    }
    const f = fls[0] ?? null;
    setSelectedFloor(f);

    const ds = deptsOf(hierarchy, f, b);
    if (ds.length >= 2) {
      setCurrentStep("department");
      return;
    }
    const d = ds.length === 1 ? String(ds[0].department_name) : "";
    setSelectedDepartment(d);
    if (!d) {
      setCurrentStep("beds");
      return;
    }

    const ws = wardsOf(hierarchy, d, f, b);
    if (ws.length >= 2) {
      setCurrentStep("ward");
      return;
    }
    setSelectedWard(ws.length === 1 ? String(ws[0].ward_type) : "");
    setCurrentStep("beds");
  }

  function handleSelectFloor(f: Row) {
    if (!hierarchy || !selectedBuilding) return;
    setSelectedFloor(f);
    setSelectedDepartment("");
    setSelectedWard("");
    setSelectedBed(null);
    if (!queueAllocationPatient) setSelectedPatient(null);
    setMessage(null);
    setError(null);

    const ds = deptsOf(hierarchy, f, selectedBuilding);
    if (ds.length >= 2) {
      setCurrentStep("department");
      return;
    }
    const d = ds.length === 1 ? String(ds[0].department_name) : "";
    setSelectedDepartment(d);
    if (!d) {
      setCurrentStep("beds");
      return;
    }

    const ws = wardsOf(hierarchy, d, f, selectedBuilding);
    if (ws.length >= 2) {
      setCurrentStep("ward");
      return;
    }
    setSelectedWard(ws.length === 1 ? String(ws[0].ward_type) : "");
    setCurrentStep("beds");
  }

  function handleSelectDepartment(dept: string) {
    if (!hierarchy || !selectedBuilding) return;
    setSelectedDepartment(dept);
    setSelectedWard("");
    setSelectedBed(null);
    if (!queueAllocationPatient) setSelectedPatient(null);
    setMessage(null);
    setError(null);

    const ws = wardsOf(hierarchy, dept, selectedFloor, selectedBuilding);
    if (ws.length >= 2) {
      setCurrentStep("ward");
      return;
    }
    setSelectedWard(ws.length === 1 ? String(ws[0].ward_type) : "");
    setCurrentStep("beds");
  }

  function handleSelectWard(w: string) {
    setSelectedWard(w);
    setSelectedBed(null);
    if (!queueAllocationPatient) setSelectedPatient(null);
    setMessage(null);
    setError(null);
    setCurrentStep("beds");
  }

  function handleSelectBed(bed: Row) {
    const st = String(bed.status || "Available");
    if (st !== "Available") {
      // In transfer mode – occupied beds are not selectable as destination
      if (transferMode === "selecting") return;
      // Normal mode – show the cancel/transfer modal
      setOccupiedBedModal(bed);
      return;
    }
    if (transferMode === "selecting") {
      // User picked a new bed for the transfer
      setTransferTargetBed(bed);
      setShowTransferConfirm(true);
      return;
    }
    if (queueAllocationPatient) {
      setSelectedPatient({
        patient_id: queueAllocationPatient.patient_id || queueAllocationPatient.appt_patient_id || "",
        patient_name: queueAllocationPatient.patient_name || queueAllocationPatient.appt_patient_name || "",
        mobile: queueAllocationPatient.mobile || queueAllocationPatient.patient_phone || "",
      });
    } else {
      setSelectedPatient(null);
      setPatientSearchQuery("");
      setPatientSearchResults([]);
    }
    setSelectedBed(bed);
    setMessage(null);
    setError(null);
  }

  /* ── Breadcrumb back-navigation ── */

  function handleBreadcrumbClick(step: StepId) {
    setSelectedBed(null);
    if (!queueAllocationPatient) setSelectedPatient(null);
    setPatientSearchQuery("");
    setMessage(null);
    setError(null);
    switch (step) {
      case "block":
        setSelectedBuilding(null);
        setSelectedFloor(null);
        setSelectedDepartment("");
        setSelectedWard("");
        break;
      case "floor":
        setSelectedFloor(null);
        setSelectedDepartment("");
        setSelectedWard("");
        break;
      case "department":
        setSelectedDepartment("");
        setSelectedWard("");
        break;
      case "ward":
        setSelectedWard("");
        break;
    }
    setCurrentStep(step);
  }

  function handleGoBack() {
    for (let i = breadcrumbs.length - 1; i >= 0; i--) {
      if (breadcrumbs[i].clickable) {
        handleBreadcrumbClick(breadcrumbs[i].step);
        return;
      }
    }
  }

  /* ─────────────────────────
     Derived / computed data
     ───────────────────────── */

  const buildings = useMemo(
    () => hierarchy?.buildings ?? [],
    [hierarchy]
  );

  const currentFloors = useMemo(() => {
    if (!hierarchy || !selectedBuilding) return [];
    return floorsOf(hierarchy, selectedBuilding);
  }, [hierarchy, selectedBuilding]);

  const currentDepts = useMemo(() => {
    if (!hierarchy || !selectedBuilding) return [];
    return deptsOf(hierarchy, selectedFloor, selectedBuilding);
  }, [hierarchy, selectedFloor, selectedBuilding]);

  const currentWards = useMemo(() => {
    if (!hierarchy || !selectedBuilding || !selectedDepartment) return [];
    return wardsOf(
      hierarchy,
      selectedDepartment,
      selectedFloor,
      selectedBuilding
    );
  }, [hierarchy, selectedDepartment, selectedFloor, selectedBuilding]);

  const currentBeds =
    hierarchy && selectedBuilding && selectedWard
      ? bedsOfWard(
        hierarchy,
        selectedWard,
        selectedDepartment,
        selectedBuilding,
        selectedFloor,
      )
      : [];

  const bedsByRoom = useMemo(() => {
    const groups = new Map<string, Row[]>();
    currentBeds.forEach((bed) => {
      const room = String(bed.room_name || "General");
      if (!groups.has(room)) groups.set(room, []);
      groups.get(room)!.push(bed);
    });
    return groups;
  }, [currentBeds]);

  /* ── Breadcrumb items ── */
  const breadcrumbs = (() => {
    if (!hierarchy) return [];
    const items: { step: StepId; label: string; clickable: boolean }[] = [];
    if (selectedBuilding) {
      items.push({
        step: "block",
        label: String(selectedBuilding.building_name || "Building"),
        clickable: hierarchy.buildings.length >= 2,
      });
      if (selectedFloor) {
        items.push({
          step: "floor",
          label: String(selectedFloor.floor_name || "Floor"),
          clickable: floorsOf(hierarchy, selectedBuilding).length >= 2,
        });
      }
      if (selectedDepartment) {
        items.push({
          step: "department",
          label: selectedDepartment,
          clickable:
            deptsOf(hierarchy, selectedFloor, selectedBuilding).length >= 2,
        });
      }
      if (selectedWard && selectedDepartment) {
        items.push({
          step: "ward",
          label: selectedWard,
          clickable:
            wardsOf(
              hierarchy,
              selectedDepartment,
              selectedFloor,
              selectedBuilding,
            ).length >= 2,
        });
      }
    }
    return items;
  })();

  const canGoBack = breadcrumbs.some((bc) => bc.clickable);

  /* ── Patient search ── */
  useEffect(() => {
    if (queueAllocationPatient || !patientSearchQuery.trim() || selectedPatient) {
      const clearTimer = window.setTimeout(() => setPatientSearchResults([]), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const timer = setTimeout(() => {
      setIsSearchingPatient(true);
      searchPatients<PatientRecord>(hname, patientSearchQuery.trim())
        .then((rows) => setPatientSearchResults(rows))
        .catch(() => setPatientSearchResults([]))
        .finally(() => setIsSearchingPatient(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [queueAllocationPatient, patientSearchQuery, selectedPatient, hname]);

  /* ── Shared: await-able hierarchy refresh ── */
  async function refreshHierarchy() {
    try {
      // First reset any beds stuck at "Cleaning" back to Available
      await postInfrastructureAction(hname, "resetCleaning").catch(() => { });
      // Then fetch fresh hierarchy
      const d = await fetchInfrastructure<HierarchyData>(hname, { action: "hierarchy" });
      setHierarchy(d);
    } catch { /* ignore */ }
  }

  /* ── Cancel bed (deallocate) ── */
  async function handleCancelBed(bed: Row) {
    setOccupiedBedModal(null);
    setError(null);
    setMessage(null);
    try {
      await postInfrastructureAction(hname, "deallocate", {
        bedId: Number(bed.id),
      });
      setMessage(`Bed ${bedLabel(bed)} has been cancelled successfully.`);
      // Await the refresh so building counts update immediately
      await refreshHierarchy();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cancellation failed.");
    }
  }

  /* ── Enter transfer mode ── */
  function handleStartTransfer(bed: Row) {
    setOccupiedBedModal(null);
    setTransferSourceBed(bed);
    setTransferMode("selecting");
    setTransferTargetBed(null);
    setShowTransferConfirm(false);
    setQueueAllocationPatient(null);
    setSelectedBed(null);
    setSelectedPatient(null);
    setPatientSearchQuery("");
    setMessage(null);
    setError(null);
    // Reset drill-down back to building step so user can pick a new bed
    setSelectedBuilding(null);
    setSelectedFloor(null);
    setSelectedDepartment("");
    setSelectedWard("");
    setCurrentStep("block");
  }

  /* ── Abort transfer mode ── */
  function handleCancelTransfer() {
    setTransferMode("idle");
    setTransferSourceBed(null);
    setTransferTargetBed(null);
    setShowTransferConfirm(false);
    setCurrentStep("block");
  }

  /* ── Confirm and execute transfer ── */
  async function handleConfirmTransfer() {
    if (!transferSourceBed || !transferTargetBed) return;
    setIsTransferring(true);
    setError(null);
    setMessage(null);
    try {
      await postInfrastructureAction(hname, "transfer", {
        patientId: transferSourceBed.patient_id,
        patientName: transferSourceBed.patient_name,
        oldBedId: Number(transferSourceBed.id),
        newBedId: Number(transferTargetBed.id),
      });
      setMessage(
        `Patient ${String(transferSourceBed.patient_name)} successfully transferred to ${String(transferTargetBed.description || transferTargetBed.bed_number || transferTargetBed.code)}.`
      );
      // Reset transfer mode
      setTransferMode("idle");
      setTransferSourceBed(null);
      setTransferTargetBed(null);
      setShowTransferConfirm(false);
      setCurrentStep("block");
      // Await the refresh so building counts update immediately
      await refreshHierarchy();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transfer failed.");
      setShowTransferConfirm(false);
    } finally {
      setIsTransferring(false);
    }
  }

  /* ── Allocate bed ── */
  async function handleAllocate() {
    const isQueueAlloc = Boolean(queueAllocationPatient);
    const effectivePatient: PatientRecord | null = isQueueAlloc && queueAllocationPatient
      ? {
          patient_id:
            queueAllocationPatient.patient_id ||
            queueAllocationPatient.appt_patient_id ||
            "",
          patient_name:
            queueAllocationPatient.patient_name ||
            queueAllocationPatient.appt_patient_name ||
            "",
          mobile:
            queueAllocationPatient.mobile ||
            queueAllocationPatient.patient_phone ||
            "",
        }
      : selectedPatient;

    if (!selectedBed || !effectivePatient?.patient_id || !effectivePatient?.patient_name) {
      setError(
        isQueueAlloc
          ? "Queue patient ID or name is missing. Please select a valid patient."
          : "Please search and select a registered patient using mobile number.",
      );
      return;
    }
    setIsAllocating(true);
    setError(null);
    setMessage(null);
    try {
      const data = await postInfrastructureAction<{ patientName?: string }>(hname, "allocate", {
        bedId: Number(selectedBed.id),
        patientId: effectivePatient.patient_id,
        patientName: effectivePatient.patient_name,
        ...(isQueueAlloc && queueAllocationPatient
          ? {
            tokenNumber: queueAllocationPatient.token_number,
            consultationId: queueAllocationPatient.id,
          }
          : {}),
      });
      setMessage(
        `Bed ${bedLabel(selectedBed)} allocated to ${data.patientName || effectivePatient.patient_name
        } (${effectivePatient.patient_id}).`
      );
      // Reset queue patient if we allocated from queue
      if (isQueueAlloc) {
        setQueueAllocationPatient(null);
        fetchUnallocated();
      }
      // Refresh hierarchy to reflect updated bed statuses
      await refreshHierarchy();
      setSelectedBed(null);
      setSelectedPatient(null);
      setPatientSearchQuery("");
      setPatientSearchResults([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Allocation failed.");
    } finally {
      setIsAllocating(false);
    }
  }

  /* ═══════════════════
     RENDER
     ═══════════════════ */

  const STEPS_ARR: StepId[] = ["block", "floor", "department", "ward", "beds"];
  const STEP_LABEL: Record<StepId, string> = {
    block: "Building",
    floor: "Floor",
    department: "Dept",
    ward: "Ward",
    beds: "Beds",
  };

  return (
    <PageLayout title="Bed Allocation">
      {/* Inject CSS keyframes */}
      <style dangerouslySetInnerHTML={{ __html: ANIM_CSS }} />

      <div className="space-y-5">
        {/* ────────────────────────────────────────
            Breadcrumb Row
           ──────────────────────────────────────── */}
        <div className="py-2">
          {/* Breadcrumb row */}
          <div className="flex items-center gap-2 text-sm flex-wrap">
            {/* Back button */}
            {currentStep !== "block" && canGoBack && (
              <button
                type="button"
                onClick={handleGoBack}
                className="mr-2 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 hover:text-gray-900 transition dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 text-sm font-semibold shadow-theme-xs"
                title="Go back"
              >
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.5}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 19l-7-7 7-7"
                  />
                </svg>
                <span>BACK</span>
              </button>
            )}

            <span className="font-semibold text-gray-800 dark:text-white">
              🏥 Bed Allocation
            </span>

            {breadcrumbs.map((bc) => (
              <span key={bc.step} className="flex items-center gap-1.5">
                <svg
                  className="h-3.5 w-3.5 text-gray-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.5}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 5l7 7-7 7"
                  />
                </svg>
                {bc.clickable ? (
                  <button
                    type="button"
                    onClick={() => handleBreadcrumbClick(bc.step)}
                    className="font-medium text-brand-600 dark:text-brand-400 hover:underline transition"
                  >
                    {bc.label}
                  </button>
                ) : (
                  <span className="font-medium text-gray-500 dark:text-gray-400">
                    {bc.label}
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>

        {/* ────────────────────────────────────────
            Loading Spinner
           ──────────────────────────────────────── */}
        {isLoading && (
          <div className="flex items-center justify-center py-20">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600 dark:border-gray-700 dark:border-t-brand-400" />
          </div>
        )}

        {/* ────────────────────────────────────────
            Step Content
           ──────────────────────────────────────── */}
        {/* Tab Selection */}
        {!isLoading && (
          <div className="flex border-b border-gray-200 dark:border-gray-800 gap-6 mb-4">
            <button
              type="button"
              onClick={() => {
                setActiveTab("direct");
                setError(null);
                setMessage(null);
              }}
              className={`pb-3 text-sm font-semibold border-b-2 transition ${activeTab === "direct"
                ? "border-brand-500 text-brand-600 dark:text-brand-400"
                : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                }`}
            >
              Direct Bed Management
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("queue");
                setError(null);
                setMessage(null);
                fetchUnallocated();
              }}
              className={`pb-3 text-sm font-semibold border-b-2 transition flex items-center gap-2 ${activeTab === "queue"
                ? "border-brand-500 text-brand-600 dark:text-brand-400"
                : "border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                }`}
            >
              <span>Bed Allocation Queue</span>
              {unallocatedInpatients.length > 0 && (
                <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400 font-mono">
                  {unallocatedInpatients.length}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Active Queue Allocation Banner */}
        {!isLoading && activeTab === "direct" && queueAllocationPatient && (
          <div className="mb-4 rounded-xl border border-brand-300 bg-brand-50/50 dark:bg-brand-950/20 dark:border-brand-800 p-4 flex items-center justify-between shadow-theme-xs">
            <div className="flex items-center gap-3">
              <span className="text-xl">🛏️</span>
              <div>
                <p className="text-sm font-semibold text-gray-800 dark:text-white">
                  Allocating Bed for patient:{" "}
                  <span className="text-brand-600 dark:text-brand-400 font-bold">
                    {queueAllocationPatient.patient_name}
                  </span>{" "}
                  ({queueAllocationPatient.patient_id})
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Token: {queueAllocationPatient.token_number} • Select any available green bed to assign.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setQueueAllocationPatient(null);
                setSelectedPatient(null);
                setSelectedBed(null);
              }}
              className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-gray-800 transition"
            >
              Cancel Queue Mode
            </button>
          </div>
        )}

        {!isLoading && activeTab === "direct" && (
          <div key={currentStep} className="bed-step-in">
            {/* ═══ BLOCK (Building) Selection ═══ */}
            {currentStep === "block" && (
              <div>
                <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90 mb-1">
                  Select Building
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                  Choose a building block to view available beds
                </p>

                {buildings.length === 0 ? (
                  <div className="rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-700 p-16 text-center">
                    <div className="text-4xl mb-3">🏗️</div>
                    <p className="text-gray-500 dark:text-gray-400 font-medium">
                      No buildings configured
                    </p>
                    <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
                      Set up your hospital infrastructure in Bed Management →
                      Infrastructure Setup
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {buildings.map((b, i) => {
                      const s = stats(
                        hierarchy ? bedsOfBuilding(hierarchy, b) : []
                      );
                      return (
                        <button
                          key={String(b.id)}
                          type="button"
                          onClick={() => handleSelectBuilding(b)}
                          className="bed-card-pop group relative aspect-square flex flex-col items-center justify-center rounded-2xl border-2 border-gray-200 bg-white p-4 transition-all hover:border-brand-400 hover:shadow-xl hover:shadow-brand-500/10 hover:-translate-y-1 active:scale-95 dark:border-gray-700 dark:bg-gray-900 dark:hover:border-brand-500"
                          style={{ animationDelay: `${i * 60}ms` }}
                        >
                          <span className="font-semibold text-gray-800 dark:text-white/90 text-sm text-center">
                            {String(b.building_name || b.code)}
                          </span>
                          <div className="mt-2 flex items-center justify-center gap-1.5 text-xs">
                            <span className="inline-flex items-center gap-1 text-green-600 dark:text-green-400">
                              <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                              {s.available}
                            </span>
                            <span className="text-gray-300 dark:text-gray-600">
                              /
                            </span>
                            <span className="text-gray-500 dark:text-gray-400">
                              {s.total} beds
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ═══ FLOOR Selection ═══ */}
            {currentStep === "floor" && (
              <div>
                <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90 mb-1">
                  Select Floor
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                  Choose a floor in{" "}
                  {String(selectedBuilding?.building_name || "the building")}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {currentFloors.map((f, i) => {
                    const s = stats(
                      hierarchy && selectedBuilding
                        ? bedsOfFloor(hierarchy, f, selectedBuilding)
                        : []
                    );
                    return (
                      <button
                        key={String(f.id)}
                        type="button"
                        onClick={() => handleSelectFloor(f)}
                        className="bed-card-pop group flex flex-col items-center justify-center rounded-xl border-2 border-gray-200 bg-white p-5 transition-all hover:border-brand-400 hover:shadow-lg hover:shadow-brand-500/10 active:scale-[0.98] dark:border-gray-700 dark:bg-gray-900 dark:hover:border-brand-500 text-center"
                        style={{ animationDelay: `${i * 60}ms` }}
                      >
                        <span className="font-semibold text-gray-800 dark:text-white/90 block truncate">
                          {String(f.floor_name)}
                        </span>
                        <div className="mt-1 flex items-center justify-center gap-2 text-xs">
                          <span className="text-green-600 dark:text-green-400 inline-flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                            {s.available} available
                          </span>
                          <span className="text-gray-400">•</span>
                          <span className="text-gray-500 dark:text-gray-400">
                            {s.total} total
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ═══ DEPARTMENT Selection ═══ */}
            {currentStep === "department" && (
              <div>
                <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90 mb-1">
                  Select Department
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                  Choose a department
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {currentDepts.map((d, i) => {
                    const dn = String(d.department_name);
                    const s = stats(
                      hierarchy && selectedBuilding
                        ? bedsOfDept(
                          hierarchy,
                          dn,
                          selectedBuilding,
                          selectedFloor
                        )
                        : []
                    );
                    return (
                      <button
                        key={dn}
                        type="button"
                        onClick={() => handleSelectDepartment(dn)}
                        className="bed-card-pop group flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-gray-200 bg-white p-5 transition-all hover:border-brand-400 hover:shadow-lg hover:shadow-brand-500/10 active:scale-95 dark:border-gray-700 dark:bg-gray-900 dark:hover:border-brand-500 text-center"
                        style={{ animationDelay: `${i * 60}ms` }}
                      >
                        <span className="font-semibold text-gray-800 dark:text-white/90 text-sm">
                          {dn}
                        </span>
                        <div className="flex items-center justify-center gap-1.5 text-xs">
                          <span className="text-green-600 dark:text-green-400 inline-flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                            {s.available}
                          </span>
                          <span className="text-gray-300 dark:text-gray-600">
                            /
                          </span>
                          <span className="text-gray-500 dark:text-gray-400">
                            {s.total}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ═══ WARD Selection ═══ */}
            {currentStep === "ward" && (
              <div>
                <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90 mb-1">
                  Select Ward
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                  Choose a ward in {selectedDepartment}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {currentWards.map((w, i) => {
                    const wt = String(w.ward_type ?? "");
                    const s = stats(
                      hierarchy && selectedBuilding
                        ? bedsOfWard(
                          hierarchy,
                          wt,
                          selectedDepartment,
                          selectedBuilding,
                          selectedFloor
                        )
                        : []
                    );
                    const pct =
                      s.total > 0
                        ? Math.round((s.available / s.total) * 100)
                        : 0;
                    return (
                      <button
                        key={wt}
                        type="button"
                        onClick={() => handleSelectWard(wt)}
                        className="bed-card-pop group flex flex-col gap-3 rounded-xl border-2 border-gray-200 bg-white p-5 transition-all hover:border-brand-400 hover:shadow-lg hover:shadow-brand-500/10 active:scale-95 dark:border-gray-700 dark:bg-gray-900 dark:hover:border-brand-500 text-center items-center justify-center"
                        style={{ animationDelay: `${i * 60}ms` }}
                      >
                        <span className="font-semibold text-gray-800 dark:text-white/90 text-sm">
                          {wt}
                        </span>
                        {/* Occupancy progress bar */}
                        <div className="w-full">
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-green-600 dark:text-green-400 font-medium">
                              {s.available} free
                            </span>
                            <span className="text-gray-500 dark:text-gray-400">
                              {s.total} total
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-green-400 to-green-500 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ═══ BEDS Grid ═══ */}
            {currentStep === "beds" && (
              <div>
                {/* Transfer mode inline banner */}
                {transferMode === "selecting" && transferSourceBed && (
                  <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700 p-4 flex items-center gap-3 bed-step-in">
                    <svg className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                    </svg>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                        Transfer mode — Select a new bed for {String(transferSourceBed.patient_name || "the patient")}
                      </p>
                      <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                        Currently in: <span className="font-mono font-semibold">{bedLabel(transferSourceBed)}</span>. Click any <span className="font-semibold">green (available)</span> bed to transfer.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCancelTransfer}
                      className="shrink-0 rounded-lg border border-amber-400 dark:border-amber-600 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <div className="mb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90">
                      {selectedWard || "Beds"}
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                      {stats(currentBeds).available} available out of{" "}
                      {currentBeds.length} beds
                    </p>
                  </div>
                  {/* Legend */}
                  <div className="flex items-center gap-4 text-xs text-gray-600 dark:text-gray-400">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded"
                        style={{ backgroundColor: "#22c55e" }}
                      />
                      Available
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded"
                        style={{ backgroundColor: "#ef4444" }}
                      />
                      Occupied
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded"
                        style={{ backgroundColor: "#3b82f6" }}
                      />
                      Reserved
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded"
                        style={{ backgroundColor: "#6b7280" }}
                      />
                      Other
                    </span>
                  </div>
                </div>

                {currentBeds.length === 0 ? (
                  <div className="rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-700 p-12 text-center">
                    <div className="text-4xl mb-3">🛏️</div>
                    <p className="text-gray-500 dark:text-gray-400 font-medium">
                      No beds found
                    </p>
                    <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
                      No beds are configured for this selection
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {Array.from(bedsByRoom.entries()).map(
                      ([roomName, roomBeds]) => (
                        <div key={roomName}>
                          {/* Room header (only when multiple rooms) */}
                          {bedsByRoom.size > 1 && (
                            <h4 className="text-sm font-semibold text-gray-600 dark:text-gray-300 mb-3 flex items-center gap-2">
                              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                              {roomName}
                              <span className="text-xs font-normal text-gray-400 ml-1">
                                ({stats(roomBeds).available}/{roomBeds.length}{" "}
                                available)
                              </span>
                            </h4>
                          )}

                          {/* Bed tiles */}
                          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
                            {roomBeds.map((bed, i) => {
                              const st = String(bed.status || "Available");
                              const isAvail = st === "Available";
                              const isSel =
                                selectedBed &&
                                Number(selectedBed.id) === Number(bed.id);
                              return (
                                <button
                                  key={String(bed.id)}
                                  type="button"
                                  disabled={!isAvail && transferMode === "selecting"}
                                  onClick={() => handleSelectBed(bed)}
                                  className={`bed-card-pop relative flex flex-col items-center justify-center rounded-xl border-2 p-3 min-h-[76px] transition-all ${isSel
                                    ? "border-brand-500 bg-brand-50 dark:bg-brand-950/30 ring-2 ring-brand-500/30 scale-105 shadow-lg"
                                    : isAvail
                                      ? "border-green-200 bg-green-50/50 hover:border-green-400 hover:shadow-md hover:-translate-y-0.5 cursor-pointer dark:border-green-900 dark:bg-green-950/20 dark:hover:border-green-500"
                                      : transferMode === "selecting"
                                        ? "border-gray-200 bg-gray-50/50 cursor-not-allowed opacity-50 dark:border-gray-700 dark:bg-gray-900/50"
                                        : "border-red-200 bg-red-50/50 hover:border-red-400 hover:shadow-md hover:-translate-y-0.5 cursor-pointer dark:border-red-900 dark:bg-red-950/20 dark:hover:border-red-500"
                                    }`}
                                  style={{ animationDelay: `${i * 25}ms` }}
                                  title={
                                    isAvail
                                      ? `${bedLabel(bed)} – Click to select`
                                      : `${bedLabel(bed)} – ${st}${bed.patient_name
                                        ? ` (${String(bed.patient_name)})`
                                        : ""
                                      }`
                                  }
                                >
                                  <span
                                    className="h-3 w-3 rounded-full mb-1"
                                    style={{
                                      backgroundColor: bedStatusColor(st),
                                    }}
                                  />
                                  <span
                                    className={`text-xs font-bold font-mono truncate max-w-full leading-tight ${isAvail
                                        ? "text-gray-800 dark:text-white/90"
                                        : "text-gray-400 dark:text-gray-500"
                                      }`}
                                  >
                                    {bedLabel(bed)}
                                  </span>
                                  {!!bed.bed_type && (
                                    <span className="text-[10px] text-gray-400 dark:text-gray-500 truncate max-w-full">
                                      {String(bed.bed_type)}
                                    </span>
                                  )}
                                  {!isAvail && !!bed.patient_name && (
                                    <span className="text-[10px] text-red-500 dark:text-red-400 truncate max-w-full mt-0.5">
                                      {String(bed.patient_name)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!isLoading && activeTab === "queue" && (
          <div className="bed-step-in space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-gray-800 dark:text-white/90">
                  Unallocated Inpatients Queue
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  List of admissions marked as Inpatient (IP) who do not have a bed assignment.
                </p>
              </div>
              <button
                type="button"
                onClick={fetchUnallocated}
                disabled={isQueueLoading}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 hover:text-gray-900 transition dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 text-sm font-semibold shadow-theme-xs disabled:opacity-50"
              >
                <svg
                  className={`h-4 w-4 ${isQueueLoading ? "animate-spin" : ""}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 1121.21 16.5m-3.072 1.5H21v-5"
                  />
                </svg>
                <span>Refresh</span>
              </button>
            </div>

            {isQueueLoading && unallocatedInpatients.length === 0 ? (
              <div className="flex items-center justify-center py-20">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600 dark:border-gray-700 dark:border-t-brand-400" />
              </div>
            ) : unallocatedInpatients.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-gray-200 dark:border-gray-800 p-16 text-center">
                <span className="text-4xl text-gray-400">🎉</span>
                <p className="text-gray-500 dark:text-gray-400 font-medium mt-3">
                  All caught up!
                </p>
                <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
                  There are no unallocated Inpatient admissions in the queue.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-theme-xs">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-850 text-left text-sm">
                  <thead className="bg-gray-50 dark:bg-gray-950 text-gray-700 dark:text-gray-300 font-semibold uppercase text-[11px] tracking-wider">
                    <tr>
                      <th className="px-5 py-3">Token No</th>
                      <th className="px-5 py-3">Patient Details</th>
                      <th className="px-5 py-3">Contact</th>
                      <th className="px-5 py-3">Doctor</th>
                      <th className="px-5 py-3">Date / Type</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80 text-gray-600 dark:text-gray-400 font-medium">
                    {unallocatedInpatients.map((p) => {
                      const tokenNo = String(p.token_number || "-");
                      const pid = String(p.patient_id || p.appt_patient_id || "N/A");
                      const pName = String(p.patient_name || p.appt_patient_name || "Unknown");
                      const mobile = String(p.patient_phone || p.mobile || "-");
                      const doc = String(p.doctor_name || p.doctor || "-");
                      const created = <FormattedDateTime value={p.created_at} mode="datetime" multiline />;

                      return (
                        <tr key={String(p.id)} className="hover:bg-gray-50/50 dark:hover:bg-gray-800/20 transition-colors">
                          <td className="px-5 py-4 font-mono text-xs text-gray-900 dark:text-white font-bold">{tokenNo}</td>
                          <td className="px-5 py-4">
                            <div className="font-semibold text-gray-900 dark:text-white">{pName}</div>
                            <div className="text-xs text-gray-400 dark:text-gray-500 font-mono mt-0.5">ID: {pid}</div>
                          </td>
                          <td className="px-5 py-4 font-mono text-xs">{mobile}</td>
                          <td className="px-5 py-4 text-gray-800 dark:text-gray-200">{doc}</td>
                          <td className="px-5 py-4">
                            <div className="text-xs text-gray-900 dark:text-white">{created}</div>
                            <div className="text-[10px] text-brand-600 dark:text-brand-400 uppercase mt-0.5 font-bold font-mono">Inpatient (IP)</div>
                          </td>
                          <td className="px-5 py-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleSelectFromQueue(p)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-brand-500 text-white hover:bg-brand-600 hover:shadow-md hover:shadow-brand-500/10 active:scale-95 transition-all"
                            >
                              <span>Allocate Bed</span>
                              <span>🛏️</span>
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
        )}



        {/* ── Success / Error Messages ── */}
        {message && (
          <p className="text-sm font-medium text-green-600 dark:text-green-400 p-3 rounded-lg bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800">
            ✅ {message}
          </p>
        )}
        {error && !selectedBed && (
          <p className="text-sm font-medium text-red-600 dark:text-red-400 p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800">
            ⚠️ {error}
          </p>
        )}
      </div>

      {/* ══════════════════════════════════════════════
          Bed Allocation Modal (Focused Popup)
         ══════════════════════════════════════════════ */}
      {selectedBed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-[1px]"
          style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-brand-200 bg-white p-6 shadow-2xl dark:border-brand-800 dark:bg-gray-900 space-y-5 bed-step-in">
            {/* Popup Header */}
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4 dark:border-gray-800">
              <div>
                <h3 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-white">
                  <span className="h-3 w-3 rounded-full bg-green-500 animate-pulse" />
                  Allocating Bed:{" "}
                  <span className="font-mono text-brand-600 dark:text-brand-400">
                    {bedLabel(selectedBed)}
                  </span>
                </h3>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  {selectedBed.building_name
                    ? `${String(selectedBed.building_name)} • `
                    : ""}
                  {selectedBed.floor_name
                    ? `${String(selectedBed.floor_name)} • `
                    : ""}
                  {selectedBed.room_name
                    ? `Room: ${String(selectedBed.room_name)} • `
                    : ""}
                  Ward: {String(selectedBed.ward_name || selectedWard || "-")} • Rate: ₹
                  {String(selectedBed.charge || selectedBed.rate || 0)}/day
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {currentUser && (
                  <span className="rounded-full bg-blue-100 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                    Staff: {currentUser}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBed(null);
                    if (!queueAllocationPatient) setSelectedPatient(null);
                    setPatientSearchQuery("");
                    setPatientSearchResults([]);
                    setError(null);
                  }}
                  disabled={isAllocating}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition disabled:opacity-50"
                  aria-label="Close"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                ⚠️ {error}
              </div>
            )}

            {/* Queue Patient Flow: Show full details directly, no mobile prompt */}
            {queueAllocationPatient ? (
              <div className="space-y-3 rounded-xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-800/60 dark:bg-brand-950/20">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-brand-700 dark:text-brand-300">
                    Queue Inpatient Details
                  </span>
                  <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-brand-700 dark:bg-brand-900/50 dark:text-brand-300">
                    Token: {queueAllocationPatient.token_number || "-"}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 text-sm sm:grid-cols-2">
                  <div>
                    <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400">
                      Patient Name
                    </span>
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {queueAllocationPatient.patient_name || queueAllocationPatient.appt_patient_name || "-"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400">
                      Patient ID
                    </span>
                    <span className="font-mono font-semibold text-brand-600 dark:text-brand-400">
                      {queueAllocationPatient.patient_id || queueAllocationPatient.appt_patient_id || "-"}
                    </span>
                  </div>
                  {(queueAllocationPatient.doctor_name || queueAllocationPatient.doctor) && (
                    <div>
                      <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400">
                        Consulting Doctor
                      </span>
                      <span className="font-medium text-gray-800 dark:text-gray-200">
                        {queueAllocationPatient.doctor_name || queueAllocationPatient.doctor}
                      </span>
                    </div>
                  )}
                  {queueAllocationPatient.diagnosis_name && (
                    <div>
                      <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400">
                        Diagnosis
                      </span>
                      <span className="font-medium text-gray-800 dark:text-gray-200">
                        {queueAllocationPatient.diagnosis_name}
                      </span>
                    </div>
                  )}
                  {(queueAllocationPatient.mobile || queueAllocationPatient.patient_phone) && (
                    <div>
                      <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400">
                        Contact on Record
                      </span>
                      <span className="font-mono text-xs text-gray-700 dark:text-gray-300">
                        {queueAllocationPatient.mobile || queueAllocationPatient.patient_phone}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ) : !selectedPatient ? (
              /* Direct Bed Booking Flow: Ask for Mobile Number to look up registered patient */
              <div className="relative space-y-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Patient Mobile Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  autoFocus
                  value={patientSearchQuery}
                  onChange={(e) => setPatientSearchQuery(e.target.value)}
                  placeholder="Enter registered mobile number (or PID / Name)..."
                  className="h-11 w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-800 dark:text-white/90"
                />

                {isSearchingPatient && (
                  <p className="text-xs text-gray-500">
                    Searching registered patients...
                  </p>
                )}

                {patientSearchResults.length > 0 && (
                  <div className="max-h-52 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-800">
                    {patientSearchResults.map((p) => (
                      <button
                        key={p.patient_id}
                        type="button"
                        onClick={() => {
                          setSelectedPatient(p);
                          setPatientSearchQuery("");
                          setPatientSearchResults([]);
                          setError(null);
                        }}
                        className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm transition hover:bg-brand-50 dark:hover:bg-brand-500/10"
                      >
                        <div>
                          <span className="font-semibold text-gray-800 dark:text-white">
                            {p.patient_name}
                          </span>
                          <span className="ml-2 font-mono text-xs text-brand-600 dark:text-brand-400">
                            ({p.patient_id})
                          </span>
                        </div>
                        {p.mobile && (
                          <span className="font-mono text-xs text-gray-500 dark:text-gray-300">
                            📱 {p.mobile}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {patientSearchQuery.trim() &&
                  !isSearchingPatient &&
                  patientSearchResults.length === 0 && (
                    <p className="text-xs text-red-500">
                      No registered patient found matching &quot;{patientSearchQuery}&quot;. Please verify the mobile number or register the patient first.
                    </p>
                  )}
              </div>
            ) : (
              /* Direct Booking: Verified Selected Patient Details */
              <div className="flex items-center justify-between rounded-xl border border-green-200 bg-green-50/70 p-4 dark:border-green-800 dark:bg-green-950/20">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-md bg-green-100 px-2 py-0.5 font-mono text-xs font-semibold text-green-800 dark:bg-green-900/60 dark:text-green-200">
                      {selectedPatient.patient_id}
                    </span>
                    <span className="font-bold text-gray-900 dark:text-white">
                      {selectedPatient.patient_name}
                    </span>
                  </div>
                  {selectedPatient.mobile && (
                    <p className="mt-1 font-mono text-xs text-gray-600 dark:text-gray-300">
                      Mobile: {selectedPatient.mobile}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPatient(null)}
                  className="text-xs font-medium text-red-600 underline hover:text-red-800"
                >
                  Change
                </button>
              </div>
            )}

            {/* Modal Footer Buttons */}
            <div className="flex items-center justify-end gap-3 border-t border-gray-100 pt-4 dark:border-gray-800">
              <button
                type="button"
                onClick={() => {
                  setSelectedBed(null);
                  if (!queueAllocationPatient) setSelectedPatient(null);
                  setPatientSearchQuery("");
                  setPatientSearchResults([]);
                  setError(null);
                }}
                disabled={isAllocating}
                className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAllocate}
                disabled={isAllocating || (!queueAllocationPatient && !selectedPatient)}
                className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-600 focus:outline-hidden focus:ring-3 focus:ring-brand-500/25 disabled:opacity-50"
              >
                {isAllocating ? "Allocating Bed..." : "Confirm Bed Allocation"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════
          Occupied Bed – Action Modal (Cancel / Transfer)
         ══════════════════════════════════════════════ */}
      {occupiedBedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: "rgba(0,0,0,0.5)" }}>
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-900 shadow-2xl p-6 space-y-5 bed-step-in">
            {/* Header */}
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                  🛏️{" "}
                  <span className="font-mono text-brand-600 dark:text-brand-400">
                    {bedLabel(occupiedBedModal)}
                  </span>
                </h3>
                {!!occupiedBedModal.patient_name && (
                  <p className="text-sm text-red-600 dark:text-red-400 mt-1 font-medium">
                    Occupied by: {String(occupiedBedModal.patient_name)}
                  </p>
                )}
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {occupiedBedModal.room_name ? `Room: ${String(occupiedBedModal.room_name)} • ` : ""}
                  Ward: {String(occupiedBedModal.ward_name || "-")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOccupiedBedModal(null)}
                className="ml-4 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition"
                aria-label="Close"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Divider */}
            <div className="border-t border-gray-100 dark:border-gray-800" />

            {/* Actions */}
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => handleStartTransfer(occupiedBedModal)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-500/30 shadow-md shadow-brand-500/20"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                </svg>
                Transfer Bed
              </button>
              <button
                type="button"
                onClick={() => handleCancelBed(occupiedBedModal)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-5 py-3 text-sm font-semibold text-red-700 dark:text-red-400 transition hover:bg-red-100 dark:hover:bg-red-900/40 focus:outline-none focus:ring-3 focus:ring-red-500/20"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
                Cancel Bed
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════
          Transfer Mode – Banner
         ══════════════════════════════════════════════ */}
      {transferMode === "selecting" && transferSourceBed && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-lg px-4">
          <div className="rounded-2xl border border-brand-200 dark:border-brand-700 bg-white dark:bg-gray-900 shadow-2xl p-4 flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                🔄 Transferring: {String(transferSourceBed.patient_name || "-")}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                From: {String(transferSourceBed.description || transferSourceBed.bed_number || "")} — Select a new <span className="font-semibold text-green-600 dark:text-green-400">available</span> bed below
              </p>
            </div>
            <button
              type="button"
              onClick={handleCancelTransfer}
              className="shrink-0 rounded-lg border border-gray-300 dark:border-gray-700 px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/5 transition"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════
          Confirm Transfer Modal
         ══════════════════════════════════════════════ */}
      {showTransferConfirm && transferSourceBed && transferTargetBed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: "rgba(0,0,0,0.5)" }}>
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-900 shadow-2xl p-6 space-y-5 bed-step-in">
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">Confirm Transfer</h3>
            <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 p-4 space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <span className="font-medium text-gray-700 dark:text-gray-300 w-16 shrink-0">Patient</span>
                <span className="text-gray-900 dark:text-white font-semibold">{String(transferSourceBed.patient_name || "-")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-gray-700 dark:text-gray-300 w-16 shrink-0">From</span>
                <span className="text-red-600 dark:text-red-400 font-mono font-semibold">{bedLabel(transferSourceBed)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-gray-700 dark:text-gray-300 w-16 shrink-0">To</span>
                <span className="text-green-600 dark:text-green-400 font-mono font-semibold">{bedLabel(transferTargetBed)}</span>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleConfirmTransfer}
                disabled={isTransferring}
                className="flex-1 inline-flex items-center justify-center rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-600 disabled:opacity-50 focus:outline-none focus:ring-3 focus:ring-brand-500/30 shadow-md shadow-brand-500/20"
              >
                {isTransferring ? "Transferring..." : "Confirm Transfer"}
              </button>
              <button
                type="button"
                onClick={() => { setShowTransferConfirm(false); setTransferTargetBed(null); }}
                disabled={isTransferring}
                className="flex-1 inline-flex items-center justify-center rounded-xl border border-gray-300 dark:border-gray-700 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/5 transition disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </PageLayout>
  );
}

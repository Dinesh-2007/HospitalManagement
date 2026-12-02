import type { Pool, PoolClient } from "pg";
import { getTenantDB } from "@/lib/db";
import { tableExists } from "@/lib/db/helpers";
import { ensureTenantSchema } from "@/lib/db/schema";
import {
  DEFAULT_DAILY_FOOD_SCHEDULE,
  HOSPITAL_MEAL_SCHEDULE_TEMPLATE_TABLE,
  INPATIENT_MEAL_PLAN_TABLE,
} from "@/lib/db/schema/meal-plan";
import { TABLE_NAMES } from "@/lib/infrastructure";
import { quoteIdentifier } from "@/lib/master-form-table";
import { getHospitalTimezone, getTodayInTimezone } from "@/lib/timezone";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { NotFoundError, ValidationError } from "@/lib/api/response";

export type MealScheduleSlot = {
  id: string;
  time: string;
  mealSlot: string;
  menuItems: string;
  notes?: string;
  enabled: boolean;
};

export type ActiveInpatientInfo = {
  patientId: string;
  patientName: string;
  patientPhone: string;
  admissionNumber: string;
  bedAllocationId: number | null;
  buildingName: string;
  floorName: string;
  departmentName: string;
  wardName: string;
  roomName: string;
  bedName: string;
  wardRoomBed: string;
  doctorName: string;
  allocatedAt: string | null;
  knownAllergies: string[];
  source: "bed_allocation" | "ip_consultation";
};

export type InpatientMealPlanRecord = {
  id: number;
  patient_id: string;
  patient_name: string;
  patient_phone: string | null;
  admission_number: string;
  bed_allocation_id: number | null;
  ward_name: string | null;
  room_name: string | null;
  bed_name: string | null;
  doctor_name: string | null;
  diet_type: string;
  start_date: string;
  end_date: string | null;
  food_allergies: string[];
  special_instructions: string | null;
  prescribed_by: string;
  daily_schedule: MealScheduleSlot[];
  status: string;
  computed_status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type SaveMealPlanInput = {
  id?: number;
  patientId: string;
  dietType: string;
  startDate: string;
  endDate?: string | null;
  foodAllergies?: string[];
  specialInstructions?: string | null;
  prescribedBy: string;
  dailySchedule?: MealScheduleSlot[];
  status?: "Active" | "Completed" | "Cancelled";
};

function cleanDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").trim();
}

function phoneMatches(rawCandidate: string, queryDigits: string): boolean {
  if (!queryDigits) return false;
  const candDigits = cleanDigits(rawCandidate);
  if (!candDigits) return false;
  if (candDigits === queryDigits) return true;
  if (candDigits.length >= 10 && queryDigits.length >= 10) {
    return candDigits.slice(-10) === queryDigits.slice(-10);
  }
  return candDigits.endsWith(queryDigits) || candDigits.includes(queryDigits);
}

function normalizeDateInput(value: unknown): string | null {
  const s = String(value ?? "").trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function formatDateCompactInTz(value: unknown, timezone: string): string {
  if (!value) {
    return getTodayInTimezone(timezone).replace(/-/g, "");
  }
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) {
    return getTodayInTimezone(timezone).replace(/-/g, "");
  }
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .format(d)
      .replace(/-/g, "");
  } catch {
    return getTodayInTimezone(timezone).replace(/-/g, "");
  }
}

function parseJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v ?? "").trim()).filter(Boolean);
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v ?? "").trim()).filter(Boolean);
      }
    } catch {
      return raw
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function parseScheduleArray(
  raw: unknown,
  fallbackToDefault = false,
): MealScheduleSlot[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  if (list.length === 0) {
    return fallbackToDefault
      ? DEFAULT_DAILY_FOOD_SCHEDULE.map((slot) => ({ ...slot }))
      : [];
  }
  return list
    .map((entry, idx) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      return {
        id: String(item.id || `slot-${idx + 1}`).trim(),
        time: String(item.time ?? "").trim(),
        mealSlot: String(item.mealSlot ?? item.meal_slot ?? "").trim(),
        menuItems: String(item.menuItems ?? item.menu_items ?? "").trim(),
        notes: String(item.notes ?? "").trim(),
        enabled: item.enabled === undefined ? true : Boolean(item.enabled),
      };
    })
    .filter((s) => s.time || s.mealSlot || s.menuItems);
}

function computeMealPlanStatus(
  storedStatus: string,
  startDate: string,
  endDate: string | null,
  todayDate: string,
): string {
  const s = (storedStatus || "Active").trim();
  if (s === "Cancelled") return "Cancelled";
  if (s === "Completed") return "Completed";
  if (endDate && endDate < todayDate) return "Completed";
  if (startDate > todayDate) return "Scheduled";
  return "Active";
}

function buildAdmissionNumber(
  allocationId: number | null,
  allocatedAt: unknown,
  timezone: string,
  fallbackConsultId?: number | null,
): string {
  if (allocationId) {
    const compact = formatDateCompactInTz(allocatedAt, timezone);
    return `ADM-${compact}-${String(allocationId).padStart(4, "0")}`;
  }
  if (fallbackConsultId) {
    const compact = formatDateCompactInTz(allocatedAt, timezone);
    return `IP-${compact}-${String(fallbackConsultId).padStart(4, "0")}`;
  }
  return "IP-ADMITTED";
}

export async function listActiveInpatientsWithClient(
  db: Pool | PoolClient,
  timezone: string,
): Promise<ActiveInpatientInfo[]> {
  const hasAlloc = await tableExists(db, TABLE_NAMES.BED_ALLOCATION);
  const hasPatients = await tableExists(db, "patient_registration");
  const hasConsult = await tableExists(db, "doctor_consultation_entry");
  const hasAppts = await tableExists(db, "appointments");

  const results: ActiveInpatientInfo[] = [];
  const seenPatientIds = new Set<string>();

  if (hasAlloc) {
    const patientJoin = hasPatients
      ? `LEFT JOIN patient_registration pr ON pr.patient_id = ba.patient_id`
      : "";
    const patientCols = hasPatients
      ? `COALESCE(NULLIF(TRIM(COALESCE(pr.mobile_country_code, '') || COALESCE(pr.mobile, '')), ''), NULLIF(TRIM(pr.mobile), ''), '') AS reg_phone,
         COALESCE(NULLIF(TRIM(pr.patient_name), ''), TRIM(COALESCE(pr.first_name, '') || ' ' || COALESCE(pr.last_name, ''))) AS reg_name`
      : `''::text AS reg_phone, ''::text AS reg_name`;

    const consultJoin = hasConsult
      ? `LEFT JOIN LATERAL (
          SELECT to_jsonb(dce) AS dce_json
          FROM doctor_consultation_entry dce
          ${hasAppts ? `LEFT JOIN appointments a ON a.id::text = (to_jsonb(dce)->>'token_number')` : ""}
          WHERE (
            (to_jsonb(dce)->>'token_number') = ba.patient_id
            ${hasAppts ? `OR a.patient_id = ba.patient_id` : ""}
            OR LOWER(TRIM(COALESCE(to_jsonb(dce)->>'patient_details', ''))) = LOWER(TRIM(COALESCE(ba.patient_name, '')))
          )
          ORDER BY (CASE WHEN LOWER(COALESCE(to_jsonb(dce)->>'patient_type', '')) = 'ip' THEN 0 ELSE 1 END), dce.id DESC
          LIMIT 1
        ) dce ON true`
      : "";

    const consultCols = hasConsult
      ? `dce.dce_json`
      : `NULL::jsonb AS dce_json`;

    const apptJoin = hasAppts
      ? `LEFT JOIN LATERAL (
          SELECT ap.doctor, ap.patient_phone
          FROM appointments ap
          WHERE ap.patient_id = ba.patient_id
          ORDER BY ap.appointment_date DESC, ap.id DESC
          LIMIT 1
        ) ap ON true`
      : "";

    const apptCols = hasAppts
      ? `COALESCE(ap.doctor, '') AS appt_doctor, COALESCE(ap.patient_phone, '') AS appt_phone`
      : `''::text AS appt_doctor, ''::text AS appt_phone`;

    const allocRes = await db.query<{
      id: number;
      patient_id: string | null;
      patient_name: string | null;
      building_name: string | null;
      floor_name: string | null;
      department_name: string | null;
      ward_name: string | null;
      room_name: string | null;
      bed_name: string | null;
      allocated_at: string | null;
      reg_phone: string;
      reg_name: string;
      dce_json: Record<string, unknown> | null;
      appt_doctor: string;
      appt_phone: string;
    }>(`
      SELECT
        ba.id,
        ba.patient_id,
        ba.patient_name,
        ba.building_name,
        ba.floor_name,
        ba.department_name,
        ba.ward_name,
        ba.room_name,
        ba.bed_name,
        ba.allocated_at,
        ${patientCols},
        ${consultCols},
        ${apptCols}
      FROM ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)} ba
      ${patientJoin}
      ${consultJoin}
      ${apptJoin}
      WHERE ba.status = 'Active'
        AND ba.patient_id IS NOT NULL
        AND TRIM(ba.patient_id) <> ''
      ORDER BY ba.allocated_at DESC, ba.id DESC
    `);

    for (const row of allocRes.rows) {
      const pid = String(row.patient_id ?? "").trim();
      if (!pid || seenPatientIds.has(pid.toLowerCase())) continue;
      seenPatientIds.add(pid.toLowerCase());

      const dceJson = row.dce_json ?? {};
      const consultDoctor = String(
        dceJson.doctor ??
          dceJson.consultant_doctor ??
          dceJson.duty_doctor_name ??
          "",
      ).trim();

      const wardName = String(row.ward_name ?? "").trim();
      const roomName = String(row.room_name ?? "").trim();
      const bedName = String(row.bed_name ?? "").trim();
      const wardRoomBed =
        [wardName, roomName, bedName].filter(Boolean).join(" / ") ||
        "Bed Allocated";

      results.push({
        patientId: pid,
        patientName:
          String(row.reg_name || row.patient_name || "").trim() || pid,
        patientPhone:
          String(row.reg_phone || row.appt_phone || "").trim(),
        admissionNumber: buildAdmissionNumber(
          Number(row.id),
          row.allocated_at,
          timezone,
        ),
        bedAllocationId: Number(row.id),
        buildingName: String(row.building_name ?? "").trim(),
        floorName: String(row.floor_name ?? "").trim(),
        departmentName: String(row.department_name ?? "").trim(),
        wardName,
        roomName,
        bedName,
        wardRoomBed,
        doctorName: consultDoctor || String(row.appt_doctor || "").trim(),
        allocatedAt: row.allocated_at ? String(row.allocated_at) : null,
        knownAllergies: parseJsonStringArray(dceJson.allergies_detail),
        source: "bed_allocation",
      });
    }
  }

  // Also include active IP consultation entries whose bed allocation is pending
  if (hasConsult) {
    const ipConsultRes = await db.query<{
      consultation_id: number;
      dce_json: Record<string, unknown>;
      created_at: string | null;
      ap_patient_id: string | null;
      ap_patient_name: string | null;
      ap_patient_phone: string | null;
      ap_doctor: string | null;
      pr_patient_id: string | null;
      pr_patient_name: string | null;
      pr_phone: string | null;
    }>(`
      SELECT
        dce.id AS consultation_id,
        to_jsonb(dce) AS dce_json,
        dce.created_at,
        ${
          hasAppts
            ? `ap.patient_id AS ap_patient_id,
               ap.patient_name AS ap_patient_name,
               ap.patient_phone AS ap_patient_phone,
               ap.doctor AS ap_doctor`
            : `NULL::text AS ap_patient_id,
               NULL::text AS ap_patient_name,
               NULL::text AS ap_patient_phone,
               NULL::text AS ap_doctor`
        },
        ${
          hasPatients && hasAppts
            ? `pr.patient_id AS pr_patient_id,
               COALESCE(NULLIF(TRIM(pr.patient_name), ''), TRIM(COALESCE(pr.first_name, '') || ' ' || COALESCE(pr.last_name, ''))) AS pr_patient_name,
               COALESCE(NULLIF(TRIM(COALESCE(pr.mobile_country_code, '') || COALESCE(pr.mobile, '')), ''), NULLIF(TRIM(pr.mobile), ''), '') AS pr_phone`
            : `NULL::text AS pr_patient_id,
               NULL::text AS pr_patient_name,
               NULL::text AS pr_phone`
        }
      FROM doctor_consultation_entry dce
      ${
        hasAppts
          ? `LEFT JOIN appointments ap ON (ap.id::text = (to_jsonb(dce)->>'token_number') OR ap.appointment_id_display = (to_jsonb(dce)->>'token_number'))`
          : ""
      }
      ${
        hasPatients && hasAppts
          ? `LEFT JOIN patient_registration pr ON (pr.patient_id = ap.patient_id OR LOWER(TRIM(COALESCE(pr.patient_name, ''))) = LOWER(TRIM(COALESCE(to_jsonb(dce)->>'patient_details', ''))))`
          : ""
      }
      WHERE LOWER(COALESCE(to_jsonb(dce)->>'patient_type', '')) = 'ip'
        AND LOWER(COALESCE(to_jsonb(dce)->>'status', '')) <> 'completed'
      ORDER BY dce.id DESC
      LIMIT 100
    `);

    for (const row of ipConsultRes.rows) {
      const dceJson = row.dce_json ?? {};
      const tokenNumber = String(dceJson.token_number ?? "").trim();
      const patientDetails = String(dceJson.patient_details ?? "").trim();
      const pid =
        String(row.ap_patient_id ?? "").trim() ||
        String(row.pr_patient_id ?? "").trim() ||
        tokenNumber;
      if (!pid || seenPatientIds.has(pid.toLowerCase())) continue;
      seenPatientIds.add(pid.toLowerCase());

      const rno = String(dceJson.rno ?? "").trim();
      const doctorName = String(
        dceJson.doctor ??
          dceJson.consultant_doctor ??
          dceJson.duty_doctor_name ??
          row.ap_doctor ??
          "",
      ).trim();

      results.push({
        patientId: pid,
        patientName:
          String(
            row.pr_patient_name || row.ap_patient_name || patientDetails || "",
          ).trim() || pid,
        patientPhone: String(
          row.pr_phone || row.ap_patient_phone || "",
        ).trim(),
        admissionNumber: buildAdmissionNumber(
          null,
          row.created_at,
          timezone,
          Number(row.consultation_id),
        ),
        bedAllocationId: null,
        buildingName: "",
        floorName: "",
        departmentName: "",
        wardName: "",
        roomName: "",
        bedName: rno,
        wardRoomBed: rno || "IP Admitted (Bed Pending)",
        doctorName,
        allocatedAt: row.created_at ? String(row.created_at) : null,
        knownAllergies: parseJsonStringArray(dceJson.allergies_detail),
        source: "ip_consultation",
      });
    }
  }

  return results;
}

export async function checkInpatientEligibility(hname: string, query: string) {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new ValidationError("Please enter a Mobile Number or Patient ID.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const inpatients = await listActiveInpatientsWithClient(pool, tz.timezone);
  const queryLower = cleanQuery.toLowerCase();
  const queryDigits = cleanDigits(cleanQuery);

  const exactMatches = inpatients.filter((ip) => {
    if (ip.patientId.toLowerCase() === queryLower) return true;
    if (ip.admissionNumber.toLowerCase() === queryLower) return true;
    if (queryDigits.length >= 6 && phoneMatches(ip.patientPhone, queryDigits)) {
      return true;
    }
    return false;
  });

  const partialMatches =
    exactMatches.length > 0
      ? exactMatches
      : inpatients.filter((ip) => {
          if (ip.patientId.toLowerCase().includes(queryLower)) return true;
          if (ip.admissionNumber.toLowerCase().includes(queryLower)) return true;
          if (queryDigits.length >= 4 && phoneMatches(ip.patientPhone, queryDigits)) {
            return true;
          }
          if (ip.patientName.toLowerCase().includes(queryLower)) return true;
          return false;
        });

  if (partialMatches.length > 0) {
    return {
      verified: true,
      inpatient: partialMatches[0],
      matches: partialMatches,
      patientFound: true,
      reason: `Verified In-Patient: ${partialMatches[0].patientName} (${partialMatches[0].patientId}).`,
    };
  }

  // Not an active inpatient — check if registered/OP patient exists to return clear diagnostic feedback
  if (await tableExists(pool, "patient_registration")) {
    const regParams: unknown[] = [cleanQuery];
    let phoneWhere = "";
    if (queryDigits.length >= 6) {
      regParams.push(queryDigits.slice(-10));
      phoneWhere = `OR RIGHT(regexp_replace(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = $2
         OR regexp_replace(COALESCE(mobile_country_code || mobile, ''), '\\D', '', 'g') LIKE '%' || $2`;
    }
    const regRes = await pool.query<{
      patient_id: string | null;
      patient_name: string | null;
      first_name: string | null;
      last_name: string | null;
      mobile: string | null;
      patient_type: string | null;
    }>(
      `SELECT patient_id, patient_name, first_name, last_name, mobile, patient_type
       FROM patient_registration
       WHERE LOWER(COALESCE(patient_id, '')) = LOWER($1)
         ${phoneWhere}
       LIMIT 1`,
      regParams,
    );

    if ((regRes.rowCount ?? 0) > 0) {
      const reg = regRes.rows[0];
      const name =
        String(reg.patient_name ?? "").trim() ||
        `${reg.first_name ?? ""} ${reg.last_name ?? ""}`.trim() ||
        cleanQuery;
      return {
        verified: false,
        inpatient: null,
        matches: [],
        patientFound: true,
        reason: `Patient "${name}" (${reg.patient_id || "No ID"}) is registered as an Out-Patient / not currently admitted as an In-Patient. Allocate a bed or admit as IP first.`,
      };
    }
  }

  return {
    verified: false,
    inpatient: null,
    matches: [],
    patientFound: false,
    reason:
      "No active In-Patient record found for the entered Mobile Number or Patient ID.",
  };
}

export async function getMealPlanInitData(
  hname: string,
  filters?: { search?: string; status?: string; dietType?: string },
) {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const todayDate = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  const [inpatients, doctors, allergyOptions, templateRes, plansRes] =
    await Promise.all([
      listActiveInpatientsWithClient(pool, tz.timezone),
      (async () => {
        if (!(await tableExists(pool, "consultant_doctor_master"))) {
          return [] as Array<{ id: number; code: string; name: string; department: string }>;
        }
        const docRes = await pool.query<Record<string, unknown>>(
          `SELECT * FROM consultant_doctor_master ORDER BY id ASC`,
        );
        return docRes.rows
          .map((r) => ({
            id: Number(r.id),
            code: String(r.code ?? "").trim(),
            name: String(
              r.doctor_consultant_name ??
                r.doctorConsultantName ??
                r.consultant_doctor_name ??
                r.name ??
                "",
            ).trim(),
            department: String(
              r.clinic ?? r.department ?? r.department_type ?? "",
            ).trim(),
          }))
          .filter((d) => d.name);
      })(),
      (async () => {
        if (!(await tableExists(pool, "allergy_master"))) {
          return [] as string[];
        }
        const res = await pool.query<Record<string, unknown>>(
          `SELECT * FROM allergy_master ORDER BY id ASC`,
        );
        const list = res.rows
          .map((r) => {
            const desc = String(r.description ?? "").trim();
            const code = String(r.code ?? "").trim();
            return desc || code;
          })
          .filter(Boolean);
        return Array.from(new Set(list));
      })(),
      pool.query<{ slots: unknown }>(
        `SELECT slots FROM ${quoteIdentifier(HOSPITAL_MEAL_SCHEDULE_TEMPLATE_TABLE)} WHERE template_key = 'default' LIMIT 1`,
      ),
      (async () => {
        const where: string[] = ["1=1"];
        const params: unknown[] = [];

        const search = filters?.search?.trim();
        if (search) {
          params.push(`%${search}%`);
          const idx = `$${params.length}`;
          where.push(
            `(LOWER(patient_id) LIKE LOWER(${idx}) OR LOWER(patient_name) LIKE LOWER(${idx}) OR LOWER(admission_number) LIKE LOWER(${idx}) OR LOWER(COALESCE(patient_phone, '')) LIKE LOWER(${idx}) OR LOWER(prescribed_by) LIKE LOWER(${idx}))`,
          );
        }

        const dietType = filters?.dietType?.trim();
        if (dietType && dietType !== "All") {
          params.push(dietType);
          where.push(`diet_type = $${params.length}`);
        }

        const rowsRes = await pool.query<{
          id: number;
          patient_id: string;
          patient_name: string;
          patient_phone: string | null;
          admission_number: string;
          bed_allocation_id: number | null;
          ward_name: string | null;
          room_name: string | null;
          bed_name: string | null;
          doctor_name: string | null;
          diet_type: string;
          start_date: string;
          end_date: string | null;
          food_allergies: unknown;
          special_instructions: string | null;
          prescribed_by: string;
          daily_schedule: unknown;
          status: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        }>(
          `SELECT
             id, patient_id, patient_name, patient_phone, admission_number,
             bed_allocation_id, ward_name, room_name, bed_name, doctor_name,
             diet_type,
             TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
             TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
             food_allergies, special_instructions, prescribed_by, daily_schedule,
             status, created_by, created_at, updated_at
           FROM ${quoteIdentifier(INPATIENT_MEAL_PLAN_TABLE)}
           WHERE ${where.join(" AND ")}
           ORDER BY created_at DESC, id DESC
           LIMIT 250`,
          params,
        );

        const mapped: InpatientMealPlanRecord[] = rowsRes.rows.map((r) => ({
          id: Number(r.id),
          patient_id: r.patient_id,
          patient_name: r.patient_name,
          patient_phone: r.patient_phone,
          admission_number: r.admission_number,
          bed_allocation_id: r.bed_allocation_id ? Number(r.bed_allocation_id) : null,
          ward_name: r.ward_name,
          room_name: r.room_name,
          bed_name: r.bed_name,
          doctor_name: r.doctor_name,
          diet_type: r.diet_type,
          start_date: r.start_date,
          end_date: r.end_date,
          food_allergies: parseJsonStringArray(r.food_allergies),
          special_instructions: r.special_instructions,
          prescribed_by: r.prescribed_by,
          daily_schedule: parseScheduleArray(r.daily_schedule),
          status: r.status,
          computed_status: computeMealPlanStatus(
            r.status,
            r.start_date,
            r.end_date,
            todayDate,
          ),
          created_by: r.created_by,
          created_at: r.created_at,
          updated_at: r.updated_at,
        }));

        const statusFilter = filters?.status?.trim();
        if (statusFilter && statusFilter !== "All") {
          return mapped.filter((m) => m.computed_status === statusFilter);
        }
        return mapped;
      })(),
    ]);

  const hospitalScheduleTemplate = parseScheduleArray(
    templateRes.rows[0]?.slots,
    true,
  );

  return {
    todayDate,
    inpatients,
    doctors,
    allergyOptions,
    hospitalScheduleTemplate,
    mealPlans: plansRes,
  };
}

export async function saveHospitalMealScheduleTemplate(
  hname: string,
  slots: MealScheduleSlot[],
  updatedBy: string,
) {
  if (!Array.isArray(slots) || slots.length === 0) {
    throw new ValidationError("At least one meal schedule slot is required.");
  }

  const sanitizedSlots = slots.map((s, idx) => ({
    id: String(s.id || `slot-${idx + 1}`).trim(),
    time: String(s.time ?? "").trim(),
    mealSlot: String(s.mealSlot ?? "").trim(),
    menuItems: String(s.menuItems ?? "").trim(),
    notes: String(s.notes ?? "").trim(),
    enabled: s.enabled === undefined ? true : Boolean(s.enabled),
  }));

  for (const slot of sanitizedSlots) {
    if (!slot.time || !slot.mealSlot) {
      throw new ValidationError(
        "Each daily schedule slot must specify both Time and Meal Slot name.",
      );
    }
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await pool.query(
    `INSERT INTO ${quoteIdentifier(HOSPITAL_MEAL_SCHEDULE_TEMPLATE_TABLE)}
       (template_key, slots, updated_by, updated_at)
     VALUES ('default', $1::jsonb, $2, NOW())
     ON CONFLICT (template_key) DO UPDATE
     SET slots = EXCLUDED.slots,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
    [JSON.stringify(sanitizedSlots), updatedBy],
  );

  publishTenantEvent(hname, ["care_plans"]);
  return { slots: sanitizedSlots };
}

export async function saveInpatientMealPlan(
  hname: string,
  input: SaveMealPlanInput,
  actorUsername: string,
) {
  const patientId = String(input.patientId ?? "").trim();
  const dietType = String(input.dietType ?? "").trim();
  const startDate = normalizeDateInput(input.startDate);
  const endDate =
    input.endDate && String(input.endDate).trim()
      ? normalizeDateInput(input.endDate)
      : null;
  const prescribedBy = String(input.prescribedBy ?? "").trim();
  const specialInstructions = input.specialInstructions
    ? String(input.specialInstructions).trim()
    : null;
  const foodAllergies = Array.isArray(input.foodAllergies)
    ? input.foodAllergies.map((a) => String(a).trim()).filter(Boolean)
    : [];

  if (!patientId) {
    throw new ValidationError("Patient ID selection is required.");
  }
  if (!dietType) {
    throw new ValidationError("Diet Type is required.");
  }
  if (!startDate) {
    throw new ValidationError("Valid Meal Plan Start Date (YYYY-MM-DD) is required.");
  }
  if (input.endDate && String(input.endDate).trim() && !endDate) {
    throw new ValidationError("Meal Plan End Date must be a valid date.");
  }
  if (endDate && endDate < startDate) {
    throw new ValidationError(
      "Meal Plan End Date cannot be earlier than Start Date.",
    );
  }
  if (!prescribedBy) {
    throw new ValidationError("Prescribed By doctor selection is required.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const todayDate = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  // Enforce backend verification that patient is an active In-Patient
  const inpatients = await listActiveInpatientsWithClient(pool, tz.timezone);
  const inpatient = inpatients.find(
    (ip) => ip.patientId.toLowerCase() === patientId.toLowerCase(),
  );
  if (!inpatient) {
    throw new ValidationError(
      `Patient "${patientId}" is not currently an active In-Patient. Only admitted In-Patients can receive an Inpatient Meal Plan.`,
    );
  }

  const isNpo = dietType.toLowerCase().startsWith("npo");
  const scheduleToSave = isNpo
    ? []
    : parseScheduleArray(input.dailySchedule);

  const rowStatus = input.status || "Active";

  const savedRow = input.id
    ? await (async () => {
        const updateRes = await pool.query<{ id: number }>(
          `UPDATE ${quoteIdentifier(INPATIENT_MEAL_PLAN_TABLE)}
           SET patient_id = $1,
               patient_name = $2,
               patient_phone = $3,
               admission_number = $4,
               bed_allocation_id = $5,
               ward_name = $6,
               room_name = $7,
               bed_name = $8,
               doctor_name = $9,
               diet_type = $10,
               start_date = $11::date,
               end_date = $12::date,
               food_allergies = $13::jsonb,
               special_instructions = $14,
               prescribed_by = $15,
               daily_schedule = $16::jsonb,
               status = $17,
               updated_at = NOW()
           WHERE id = $18
           RETURNING id`,
          [
            inpatient.patientId,
            inpatient.patientName,
            inpatient.patientPhone || null,
            inpatient.admissionNumber,
            inpatient.bedAllocationId,
            inpatient.wardName || null,
            inpatient.roomName || null,
            inpatient.bedName || null,
            inpatient.doctorName || null,
            dietType,
            startDate,
            endDate,
            JSON.stringify(foodAllergies),
            specialInstructions,
            prescribedBy,
            JSON.stringify(scheduleToSave),
            rowStatus,
            input.id,
          ],
        );
        if ((updateRes.rowCount ?? 0) === 0) {
          throw new NotFoundError("Meal plan record not found.");
        }
        return updateRes.rows[0].id;
      })()
    : await (async () => {
        const insertRes = await pool.query<{ id: number }>(
          `INSERT INTO ${quoteIdentifier(INPATIENT_MEAL_PLAN_TABLE)} (
             patient_id, patient_name, patient_phone, admission_number,
             bed_allocation_id, ward_name, room_name, bed_name, doctor_name,
             diet_type, start_date, end_date, food_allergies,
             special_instructions, prescribed_by, daily_schedule, status, created_by
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9,
             $10, $11::date, $12::date, $13::jsonb,
             $14, $15, $16::jsonb, $17, $18
           )
           RETURNING id`,
          [
            inpatient.patientId,
            inpatient.patientName,
            inpatient.patientPhone || null,
            inpatient.admissionNumber,
            inpatient.bedAllocationId,
            inpatient.wardName || null,
            inpatient.roomName || null,
            inpatient.bedName || null,
            inpatient.doctorName || null,
            dietType,
            startDate,
            endDate,
            JSON.stringify(foodAllergies),
            specialInstructions,
            prescribedBy,
            JSON.stringify(scheduleToSave),
            rowStatus,
            actorUsername,
          ],
        );
        return insertRes.rows[0].id;
      })();

  const fetched = await pool.query<{
    id: number;
    patient_id: string;
    patient_name: string;
    patient_phone: string | null;
    admission_number: string;
    bed_allocation_id: number | null;
    ward_name: string | null;
    room_name: string | null;
    bed_name: string | null;
    doctor_name: string | null;
    diet_type: string;
    start_date: string;
    end_date: string | null;
    food_allergies: unknown;
    special_instructions: string | null;
    prescribed_by: string;
    daily_schedule: unknown;
    status: string;
    created_by: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT
       id, patient_id, patient_name, patient_phone, admission_number,
       bed_allocation_id, ward_name, room_name, bed_name, doctor_name,
       diet_type,
       TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
       TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
       food_allergies, special_instructions, prescribed_by, daily_schedule,
       status, created_by, created_at, updated_at
     FROM ${quoteIdentifier(INPATIENT_MEAL_PLAN_TABLE)}
     WHERE id = $1 LIMIT 1`,
    [savedRow],
  );

  const row = fetched.rows[0];
  publishTenantEvent(hname, ["care_plans", "infrastructure"]);

  return {
    row: {
      id: Number(row.id),
      patient_id: row.patient_id,
      patient_name: row.patient_name,
      patient_phone: row.patient_phone,
      admission_number: row.admission_number,
      bed_allocation_id: row.bed_allocation_id
        ? Number(row.bed_allocation_id)
        : null,
      ward_name: row.ward_name,
      room_name: row.room_name,
      bed_name: row.bed_name,
      doctor_name: row.doctor_name,
      diet_type: row.diet_type,
      start_date: row.start_date,
      end_date: row.end_date,
      food_allergies: parseJsonStringArray(row.food_allergies),
      special_instructions: row.special_instructions,
      prescribed_by: row.prescribed_by,
      daily_schedule: parseScheduleArray(row.daily_schedule),
      status: row.status,
      computed_status: computeMealPlanStatus(
        row.status,
        row.start_date,
        row.end_date,
        todayDate,
      ),
      created_by: row.created_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
    } satisfies InpatientMealPlanRecord,
  };
}

export async function updateMealPlanStatus(
  hname: string,
  id: number,
  status: "Active" | "Completed" | "Cancelled",
) {
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError("Valid meal plan ID is required.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const res = await pool.query<{ id: number; status: string }>(
    `UPDATE ${quoteIdentifier(INPATIENT_MEAL_PLAN_TABLE)}
     SET status = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING id, status`,
    [status, id],
  );
  if ((res.rowCount ?? 0) === 0) {
    throw new NotFoundError("Meal plan record not found.");
  }

  publishTenantEvent(hname, ["care_plans"]);
  return res.rows[0];
}

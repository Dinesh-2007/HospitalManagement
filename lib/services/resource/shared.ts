import type { Pool, PoolClient } from "pg";
import { tableExists } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import { normalizeDateStr } from "@/lib/services/consultation-fee.service";

export type DepartmentOptionDto = {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
};

export type StaffCategoryDto = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isSystem: boolean;
  isActive: boolean;
};

export type StaffResourceDto = {
  id: number;
  staffCode: string;
  staffName: string;
  categoryId: number;
  categoryCode: string;
  categoryName: string;
  designation: string;
  primaryDepartmentId: number | null;
  primaryDepartmentName: string;
  eligibleDepartmentIds: number[];
  eligibleDepartmentNames: string[];
  employmentType: string;
  phone: string;
  email: string;
  isActive: boolean;
  linkedUserId: number | null;
  linkedUsername: string | null;
  consultantDoctorId: number | null;
  consultantDoctorCode: string | null;
  maxWeeklyHours: number | null;
  notes: string;
};

export type ShiftDto = {
  id: number;
  shiftUid: string;
  shiftCode: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  breakMinutes: number;
  durationMinutes: number;
  color: string;
  displayOrder: number;
  isActive: boolean;
};

export type StaffingRequirementDto = {
  id: number;
  departmentId: number;
  departmentName: string;
  categoryId: number;
  categoryName: string;
  shiftId: number;
  shiftCode: string;
  shiftName: string;
  requiredCount: number;
  dayOfWeek: string;
  wardId: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
};

export type PolicySettingsDto = {
  maxDailyDutyHours: number | null;
  maxWeeklyDutyHours: number | null;
  minRestHours: number;
  maxConsecutiveDays: number | null;
  allowMultipleShiftsPerDay: boolean;
  allowPublishWithShortage: boolean;
};

export type DutyAssignmentDto = {
  id: number;
  staffId: number;
  staffCode: string;
  staffName: string;
  categoryId: number;
  categoryCode: string;
  categoryName: string;
  departmentId: number | null;
  departmentName: string;
  shiftId: number | null;
  shiftCode: string | null;
  shiftName: string | null;
  startTime: string | null;
  endTime: string | null;
  isOvernight: boolean;
  durationMinutes: number;
  breakMinutes: number;
  color: string | null;
  dutyDate: string;
  entryType: "SHIFT" | "WEEKLY_OFF";
  rosterStatus: "Draft" | "Published" | "Cancelled";
  conflictFlag: boolean;
  conflictReason: string | null;
  replacedFromStaffId: number | null;
  wardName: string | null;
  remarks: string | null;
  startAtUtc: string | null;
  endAtUtc: string | null;
  version: number;
};

export type LeaveTypeDto = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
};

export type LeaveEntryDto = {
  id: number;
  staffId: number;
  staffCode: string;
  staffName: string;
  categoryName: string;
  departmentId: number | null;
  departmentName: string;
  leaveTypeId: number;
  leaveTypeName: string;
  fromDate: string;
  toDate: string;
  isPartial: boolean;
  startTime: string | null;
  endTime: string | null;
  durationDays: number;
  reason: string | null;
  status: "Active" | "Cancelled";
  recordedBy: string | null;
  createdAt: string;
  conflictingAssignments: Array<{
    assignmentId: number;
    dutyDate: string;
    departmentName: string;
    shiftCode: string | null;
    shiftName: string | null;
    rosterStatus: string;
    replacedByStaffName: string | null;
  }>;
  replacementStatus: "None" | "Pending Replacement" | "Resolved";
};

export async function fetchNormalizedDepartments(
  db: Pool | PoolClient,
): Promise<DepartmentOptionDto[]> {
  const hasDept = await tableExists(db, "department_master");
  if (!hasDept) return [];
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM ${quoteIdentifier("department_master")} ORDER BY id ASC`,
  );
  const now = new Date();
  return res.rows
    .map((r) => {
      const name = String(
        r.department_type ?? r.departmentType ?? r.department_name ?? r.name ?? r.code ?? "",
      ).trim();
      if (!name) return null;
      const activeFrom = r.active_from ? new Date(String(r.active_from)) : null;
      const inactiveFrom = r.inactive_date_from
        ? new Date(String(r.inactive_date_from))
        : r.inactive_from
          ? new Date(String(r.inactive_from))
          : null;
      const active =
        (!activeFrom || Number.isNaN(activeFrom.getTime()) || now >= activeFrom) &&
        (!inactiveFrom || Number.isNaN(inactiveFrom.getTime()) || now < inactiveFrom);
      return {
        id: Number(r.id),
        code: String(r.code ?? "").trim(),
        name,
        isActive: active,
      };
    })
    .filter((d): d is DepartmentOptionDto => d !== null);
}

/**
 * Idempotently links all existing rows from consultant_doctor_master into staff_master
 * using consultant_doctor_id so doctors are never duplicated across tables.
 */
export async function syncDoctorsToStaffResources(
  db: Pool | PoolClient,
): Promise<{ syncedCount: number }> {
  const hasDoc = await tableExists(db, "consultant_doctor_master");
  if (!hasDoc) return { syncedCount: 0 };

  const catRes = await db.query<{ id: number }>(
    `SELECT id FROM staff_category_master WHERE UPPER(code) = 'DOCTOR' LIMIT 1`,
  );
  const doctorCatId = Number(catRes.rows[0]?.id ?? 0);
  if (!doctorCatId) return { syncedCount: 0 };

  const [docsRes, existingMapRes, depts, usersRes] = await Promise.all([
    db.query<Record<string, unknown>>(
      `SELECT * FROM ${quoteIdentifier("consultant_doctor_master")} ORDER BY id ASC`,
    ),
    db.query<{
      id: number;
      consultant_doctor_id: number | null;
      linked_user_id: number | null;
    }>(`SELECT id, consultant_doctor_id, linked_user_id FROM staff_master`),
    fetchNormalizedDepartments(db),
    db.query<{ id: number; username: string }>(`SELECT id, username FROM users`),
  ]);

  const deptByName = new Map<string, number>();
  for (const d of depts) {
    deptByName.set(d.name.trim().toLowerCase(), d.id);
    if (d.code) deptByName.set(d.code.trim().toLowerCase(), d.id);
  }

  const userByUsername = new Map<string, number>();
  for (const u of usersRes.rows) {
    userByUsername.set(u.username.trim().toLowerCase(), Number(u.id));
  }

  const existingByDocId = new Map<number, number>();
  const usedUserIds = new Set<number>();
  for (const row of existingMapRes.rows) {
    if (row.consultant_doctor_id !== null) {
      existingByDocId.set(Number(row.consultant_doctor_id), Number(row.id));
    }
    if (row.linked_user_id !== null) {
      usedUserIds.add(Number(row.linked_user_id));
    }
  }

  const now = new Date();
  let syncedCount = 0;

  for (const doc of docsRes.rows) {
    const docId = Number(doc.id);
    const name = String(
      doc.doctor_consultant_name ?? doc.doctorConsultantName ?? doc.name ?? "",
    ).trim();
    if (!docId || !name) continue;

    const deptRaw = String(doc.clinic ?? doc.department ?? "").trim().toLowerCase();
    const deptId = deptByName.get(deptRaw) ?? null;

    const activeFrom = doc.active_from ? new Date(String(doc.active_from)) : null;
    const inactiveFrom = doc.inactive_from ? new Date(String(doc.inactive_from)) : null;
    const isActive =
      (!activeFrom || Number.isNaN(activeFrom.getTime()) || now >= activeFrom) &&
      (!inactiveFrom || Number.isNaN(inactiveFrom.getTime()) || now < inactiveFrom);

    const username = doc.username ? String(doc.username).trim().toLowerCase() : "";
    const candidateUserId = username ? userByUsername.get(username) ?? null : null;

    const designation = String(doc.specialization ?? doc.type ?? "").trim() || null;
    const phone = String(doc.mobile ?? doc.phone_office ?? "").trim() || null;
    const email = String(doc.email ?? "").trim() || null;
    const rawType = String(doc.type ?? "").trim();
    const empType = rawType
      ? rawType.toLowerCase().includes("visit")
        ? "Visiting"
        : rawType.toLowerCase().includes("part")
          ? "Part-Time"
          : rawType.toLowerCase().includes("contract")
            ? "Contract"
            : "Full-Time"
      : "Not Configured";

    const existingStaffId = existingByDocId.get(docId);
    if (existingStaffId) {
      // Sync ONLY Doctor Master-owned fields (name, specialization, official contact, active, primary dept);
      // preserve Resource Management-owned fields (staff_code, category_id, eligible_department_ids, max_weekly_hours, employment_type).
      await db.query(
        `UPDATE staff_master
         SET staff_name = $1,
             designation = COALESCE($2, designation),
             primary_department_id = COALESCE($3, primary_department_id),
             eligible_department_ids = CASE
               WHEN $3::bigint IS NOT NULL AND NOT ($3::bigint = ANY(eligible_department_ids))
                 THEN array_append(eligible_department_ids, $3::bigint)
               ELSE eligible_department_ids
             END,
             phone = COALESCE($4, phone),
             email = COALESCE($5, email),
             is_active = $6,
             updated_at = NOW()
         WHERE id = $7`,
        [name, designation, deptId, phone, email, isActive, existingStaffId],
      );
    } else {
      const seqRes = await db.query<{ seq: string }>(
        `SELECT nextval('staff_master_code_seq') AS seq`,
      );
      const rawCode = String(doc.code ?? "").trim();
      const seqNum = String(seqRes.rows[0]?.seq ?? "1").padStart(4, "0");
      const staffCode = rawCode ? `DR-${rawCode}` : `STF-${seqNum}`;
      const finalLinkedUserId =
        candidateUserId && !usedUserIds.has(candidateUserId) ? candidateUserId : null;
      if (finalLinkedUserId) usedUserIds.add(finalLinkedUserId);

      const eligible = deptId ? [deptId] : [];
      await db.query(
        `INSERT INTO staff_master (
           staff_code, staff_name, category_id, designation, primary_department_id,
           eligible_department_ids, employment_type, phone, email, is_active,
           linked_user_id, consultant_doctor_id, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6::bigint[], $7, $8, $9, $10, $11, $12, 'system-sync')
         ON CONFLICT DO NOTHING`,
        [
          staffCode,
          name,
          doctorCatId,
          designation,
          deptId,
          eligible,
          empType,
          phone,
          email,
          isActive,
          finalLinkedUserId,
          docId,
        ],
      );
      syncedCount += 1;
    }
  }

  return { syncedCount };
}

export async function fetchPolicySettings(
  db: Pool | PoolClient,
): Promise<PolicySettingsDto> {
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM resource_policy_settings WHERE id = 1 LIMIT 1`,
  );
  const row = res.rows[0];
  return {
    maxDailyDutyHours:
      row?.max_daily_duty_hours !== null && row?.max_daily_duty_hours !== undefined
        ? Number(row.max_daily_duty_hours)
        : null,
    maxWeeklyDutyHours:
      row?.max_weekly_duty_hours !== null && row?.max_weekly_duty_hours !== undefined
        ? Number(row.max_weekly_duty_hours)
        : null,
    minRestHours:
      row?.min_rest_hours !== null && row?.min_rest_hours !== undefined
        ? Number(row.min_rest_hours)
        : 8,
    maxConsecutiveDays:
      row?.max_consecutive_days !== null && row?.max_consecutive_days !== undefined
        ? Number(row.max_consecutive_days)
        : null,
    allowMultipleShiftsPerDay: Boolean(row?.allow_multiple_shifts_per_day),
    allowPublishWithShortage:
      row?.allow_publish_with_shortage === undefined
        ? true
        : Boolean(row.allow_publish_with_shortage),
  };
}

export async function recordResourceAudit(
  db: Pool | PoolClient,
  entry: {
    entityType: string;
    entityId: string;
    action: string;
    dutyDate?: string | null;
    staffId?: number | null;
    departmentId?: number | null;
    previousData?: unknown;
    newData?: unknown;
    reason?: string | null;
    changedBy?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO resource_audit_logs (
       entity_type, entity_id, action, duty_date, staff_id, department_id,
       previous_data, new_data, reason, changed_by
     )
     VALUES ($1, $2, $3, $4::date, $5, $6, $7::jsonb, $8::jsonb, $9, $10)`,
    [
      entry.entityType,
      entry.entityId,
      entry.action,
      entry.dutyDate ? normalizeDateStr(entry.dutyDate) : null,
      entry.staffId ?? null,
      entry.departmentId ?? null,
      entry.previousData ? JSON.stringify(entry.previousData) : null,
      entry.newData ? JSON.stringify(entry.newData) : null,
      entry.reason?.trim() || null,
      entry.changedBy?.trim() || null,
    ],
  );
}

import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/api/response";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { getHospitalTimezone, getTodayInTimezone } from "@/lib/timezone";
import {
  computeShiftDurationMinutes,
  computeShiftUtcWindow,
  isOvernightShift,
} from "@/lib/services/resource-calculations";
import {
  copyRequirementsSchema,
  policySettingsSchema,
  shiftMasterSchema,
  staffCategorySchema,
  staffingRequirementSchema,
  staffMasterSchema,
} from "@/lib/validation/resource-schemas";
import {
  fetchNormalizedDepartments,
  fetchPolicySettings,
  recordResourceAudit,
  syncDoctorsToStaffResources,
  type DepartmentOptionDto,
  type PolicySettingsDto,
  type ShiftDto,
  type StaffCategoryDto,
  type StaffingRequirementDto,
  type StaffResourceDto,
} from "@/lib/services/resource/shared";

// ─── Staff Categories ─────────────────────────────────────────────────────────

export async function listStaffCategories(
  hname: string,
): Promise<StaffCategoryDto[]> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  const res = await pool.query<Record<string, unknown>>(
    `SELECT * FROM staff_category_master ORDER BY display_order ASC, id ASC`,
  );
  return res.rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code ?? ""),
    name: String(r.name ?? ""),
    description: r.description ? String(r.description) : null,
    displayOrder: Number(r.display_order ?? 1),
    isSystem: Boolean(r.is_system),
    isActive: Boolean(r.is_active),
  }));
}

export async function upsertStaffCategory(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
): Promise<StaffCategoryDto> {
  const parsed = staffCategorySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid category data.");
  }
  const input = parsed.data;
  const code = input.code.trim().toUpperCase().replace(/\s+/g, "_");
  const name = input.name.trim();

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  try {
    const saved = await withTransaction(pool, async (client) => {
      if (input.id) {
        const res = await client.query<Record<string, unknown>>(
          `UPDATE staff_category_master
           SET code = $1,
               name = $2,
               description = $3,
               display_order = COALESCE($4, display_order),
               is_active = COALESCE($5, is_active),
               updated_at = NOW()
           WHERE id = $6
           RETURNING *`,
          [
            code,
            name,
            input.description?.trim() || null,
            input.displayOrder ?? null,
            input.isActive ?? null,
            input.id,
          ],
        );
        if (res.rowCount === 0) throw new NotFoundError("Staff category not found.");
        await recordResourceAudit(client, {
          entityType: "staff_category",
          entityId: String(input.id),
          action: "update",
          newData: res.rows[0],
          changedBy: actorUsername,
        });
        return res.rows[0];
      }

      const res = await client.query<Record<string, unknown>>(
        `INSERT INTO staff_category_master (code, name, description, display_order, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          code,
          name,
          input.description?.trim() || null,
          input.displayOrder ?? 10,
          input.isActive ?? true,
        ],
      );
      await recordResourceAudit(client, {
        entityType: "staff_category",
        entityId: String(res.rows[0].id),
        action: "create",
        newData: res.rows[0],
        changedBy: actorUsername,
      });
      return res.rows[0];
    });

    publishTenantEvent(hname, ["resources"]);
    return {
      id: Number(saved.id),
      code: String(saved.code),
      name: String(saved.name),
      description: saved.description ? String(saved.description) : null,
      displayOrder: Number(saved.display_order ?? 1),
      isSystem: Boolean(saved.is_system),
      isActive: Boolean(saved.is_active),
    };
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "23505") {
      throw new ConflictError("A staff category with this code or name already exists.");
    }
    throw err;
  }
}

// ─── Staff Master ─────────────────────────────────────────────────────────────

export type StaffMasterBootstrapDto = {
  staff: StaffResourceDto[];
  categories: StaffCategoryDto[];
  departments: DepartmentOptionDto[];
  users: Array<{ id: number; username: string; role: string }>;
  policy: PolicySettingsDto;
};

export type StaffDeactivationImpactDto = {
  staffId: number;
  futureDutiesCount: number;
  publishedFutureDutiesCount: number;
  pendingReplacementCount: number;
  affectedDuties: Array<{
    id: number;
    dutyDate: string;
    departmentName: string;
    shiftCode: string | null;
    shiftName: string | null;
    rosterStatus: string;
  }>;
};

export type ShiftImpactSummaryDto = {
  shiftId: number;
  futureDutiesCount: number;
  futurePublishedDutiesCount: number;
  totalHistoricalCount: number;
  sampleFutureDates: string[];
};

export async function listStaffMasterData(
  hname: string,
  options: { syncDoctors?: boolean } = {},
): Promise<StaffMasterBootstrapDto> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  if (options.syncDoctors !== false) {
    await syncDoctorsToStaffResources(pool);
  }

  const [departments, categories, staffRes, usersRes, policy] = await Promise.all([
    fetchNormalizedDepartments(pool),
    listStaffCategories(hname),
    pool.query<Record<string, unknown>>(
      `SELECT
         s.*,
         c.code AS category_code,
         c.name AS category_name,
         u.username AS linked_username,
         cd.code AS consultant_doctor_code
       FROM staff_master s
       JOIN staff_category_master c ON c.id = s.category_id
       LEFT JOIN users u ON u.id = s.linked_user_id
       LEFT JOIN consultant_doctor_master cd ON cd.id = s.consultant_doctor_id
       ORDER BY s.is_active DESC, c.display_order ASC, s.staff_name ASC`,
    ),
    pool.query<{ id: number; username: string; role: string }>(
      `SELECT id, username, role FROM users ORDER BY username ASC`,
    ),
    fetchPolicySettings(pool),
  ]);

  const deptNameById = new Map<number, string>(departments.map((d) => [d.id, d.name]));

  const staff: StaffResourceDto[] = staffRes.rows.map((r) => {
    const primaryId =
      r.primary_department_id !== null && r.primary_department_id !== undefined
        ? Number(r.primary_department_id)
        : null;
    const rawEligible = Array.isArray(r.eligible_department_ids)
      ? r.eligible_department_ids.map((v) => Number(v)).filter((n) => Number.isFinite(n))
      : [];
    const eligibleIds =
      primaryId && !rawEligible.includes(primaryId)
        ? [primaryId, ...rawEligible]
        : rawEligible;

    return {
      id: Number(r.id),
      staffCode: String(r.staff_code ?? ""),
      staffName: String(r.staff_name ?? ""),
      categoryId: Number(r.category_id),
      categoryCode: String(r.category_code ?? ""),
      categoryName: String(r.category_name ?? ""),
      designation: String(r.designation ?? ""),
      primaryDepartmentId: primaryId,
      primaryDepartmentName: primaryId ? deptNameById.get(primaryId) ?? "Unassigned" : "Unassigned",
      eligibleDepartmentIds: eligibleIds,
      eligibleDepartmentNames: eligibleIds
        .map((id) => deptNameById.get(id))
        .filter((n): n is string => Boolean(n)),
      employmentType: String(r.employment_type ?? "Full-Time"),
      phone: String(r.phone ?? ""),
      email: String(r.email ?? ""),
      isActive: Boolean(r.is_active),
      linkedUserId: r.linked_user_id ? Number(r.linked_user_id) : null,
      linkedUsername: r.linked_username ? String(r.linked_username) : null,
      consultantDoctorId: r.consultant_doctor_id ? Number(r.consultant_doctor_id) : null,
      consultantDoctorCode: r.consultant_doctor_code ? String(r.consultant_doctor_code) : null,
      maxWeeklyHours:
        r.max_weekly_hours !== null && r.max_weekly_hours !== undefined
          ? Number(r.max_weekly_hours)
          : null,
      notes: String(r.notes ?? ""),
    };
  });

  return {
    staff,
    categories,
    departments,
    users: usersRes.rows.map((u) => ({
      id: Number(u.id),
      username: String(u.username),
      role: String(u.role),
    })),
    policy,
  };
}

export async function getStaffResourceById(
  hname: string,
  staffId: number,
): Promise<{
  staff: StaffResourceDto;
  categories: StaffCategoryDto[];
  departments: DepartmentOptionDto[];
  users: Array<{ id: number; username: string; role: string }>;
  policy: PolicySettingsDto;
  impact: StaffDeactivationImpactDto;
}> {
  const boot = await listStaffMasterData(hname, { syncDoctors: true });
  const found = boot.staff.find((s) => s.id === staffId);
  if (!found) throw new NotFoundError("Staff member not found.");
  const impact = await getStaffDeactivationImpact(hname, staffId);
  return {
    staff: found,
    categories: boot.categories,
    departments: boot.departments,
    users: boot.users,
    policy: boot.policy,
    impact,
  };
}

export async function getStaffDeactivationImpact(
  hname: string,
  staffId: number,
): Promise<StaffDeactivationImpactDto> {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);
  const today = getTodayInTimezone(tz.timezone);

  const [depts, assignRes] = await Promise.all([
    fetchNormalizedDepartments(pool),
    pool.query<Record<string, unknown>>(
      `SELECT id, duty_date::text AS duty_date, department_id, snapshot_shift_code,
              snapshot_shift_name, roster_status, conflict_flag
       FROM resource_duty_assignments
       WHERE staff_id = $1
         AND duty_date >= $2::date
         AND roster_status <> 'Cancelled'
       ORDER BY duty_date ASC`,
      [staffId, today],
    ),
  ]);
  const deptById = new Map(depts.map((d) => [d.id, d.name]));

  const affectedDuties = assignRes.rows.map((r) => ({
    id: Number(r.id),
    dutyDate: String(r.duty_date ?? "").slice(0, 10),
    departmentName: r.department_id
      ? deptById.get(Number(r.department_id)) ?? `Dept #${r.department_id}`
      : "Weekly Off",
    shiftCode: r.snapshot_shift_code ? String(r.snapshot_shift_code) : null,
    shiftName: r.snapshot_shift_name ? String(r.snapshot_shift_name) : null,
    rosterStatus: String(r.roster_status ?? "Draft"),
  }));

  return {
    staffId,
    futureDutiesCount: affectedDuties.length,
    publishedFutureDutiesCount: affectedDuties.filter((a) => a.rosterStatus === "Published").length,
    pendingReplacementCount: assignRes.rows.filter((r) => Boolean(r.conflict_flag)).length,
    affectedDuties,
  };
}

export async function upsertStaffResource(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
): Promise<{ id: number; staffCode: string }> {
  const parsed = staffMasterSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid staff data.");
  }
  const input = parsed.data;
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const eligibleSet = new Set<number>(input.eligibleDepartmentIds);
  if (input.primaryDepartmentId) {
    eligibleSet.add(input.primaryDepartmentId);
  }
  const eligibleIds = Array.from(eligibleSet);

  try {
    const result = await withTransaction(pool, async (client) => {
      if (input.linkedUserId) {
        const dupUser = await client.query<{ id: number }>(
          `SELECT id FROM staff_master WHERE linked_user_id = $1 AND ($2::bigint IS NULL OR id <> $2::bigint) LIMIT 1`,
          [input.linkedUserId, input.id ?? null],
        );
        if ((dupUser.rowCount ?? 0) > 0) {
          throw new ConflictError("This HMS user account is already linked to another staff member.");
        }
      }

      if (input.id) {
        const prevRes = await client.query<Record<string, unknown>>(
          `SELECT * FROM staff_master WHERE id = $1 LIMIT 1`,
          [input.id],
        );
        if (prevRes.rowCount === 0) throw new NotFoundError("Staff member not found.");

        const updated = await client.query<{ id: number; staff_code: string }>(
          `UPDATE staff_master
           SET staff_name = $1,
               category_id = $2,
               designation = $3,
               primary_department_id = $4,
               eligible_department_ids = $5::bigint[],
               employment_type = $6,
               phone = $7,
               email = $8,
               is_active = $9,
               linked_user_id = $10,
               max_weekly_hours = $11,
               notes = $12,
               updated_by = $13,
               updated_at = NOW()
           WHERE id = $14
           RETURNING id, staff_code`,
          [
            input.staffName.trim(),
            input.categoryId,
            input.designation?.trim() || null,
            input.primaryDepartmentId ?? null,
            eligibleIds,
            input.employmentType,
            input.phone?.trim() || null,
            input.email?.trim() || null,
            input.isActive,
            input.linkedUserId ?? null,
            input.maxWeeklyHours ?? null,
            input.notes?.trim() || null,
            actorUsername ?? null,
            input.id,
          ],
        );

        // Flag future duties if staff deactivated or assigned department removed from eligibility (never silently delete!)
        const tz = await getHospitalTimezone(hname);
        const today = getTodayInTimezone(tz.timezone);
        if (!input.isActive) {
          await client.query(
            `UPDATE resource_duty_assignments
             SET conflict_flag = TRUE,
                 conflict_reason = 'Staff member deactivated',
                 version = version + 1,
                 updated_by = $1,
                 updated_at = NOW()
             WHERE staff_id = $2
               AND duty_date >= $3::date
               AND roster_status <> 'Cancelled'`,
            [actorUsername ?? null, input.id, today],
          );
        } else {
          await client.query(
            `UPDATE resource_duty_assignments
             SET conflict_flag = TRUE,
                 conflict_reason = 'Department removed from staff eligibility',
                 version = version + 1,
                 updated_by = $1,
                 updated_at = NOW()
             WHERE staff_id = $2
               AND duty_date >= $3::date
               AND roster_status <> 'Cancelled'
               AND entry_type = 'SHIFT'
               AND department_id IS NOT NULL
               AND NOT (department_id = ANY($4::bigint[]))`,
            [actorUsername ?? null, input.id, today, eligibleIds],
          );
        }

        await recordResourceAudit(client, {
          entityType: "staff_master",
          entityId: String(input.id),
          action: "update",
          staffId: input.id,
          departmentId: input.primaryDepartmentId ?? null,
          previousData: prevRes.rows[0],
          newData: input,
          changedBy: actorUsername,
        });

        return updated.rows[0];
      }

      const seqRes = await client.query<{ seq: string }>(
        `SELECT nextval('staff_master_code_seq') AS seq`,
      );
      const staffCode =
        input.staffCode && input.staffCode.trim()
          ? input.staffCode.trim().toUpperCase()
          : `STF-${String(seqRes.rows[0]?.seq ?? "1").padStart(4, "0")}`;

      const inserted = await client.query<{ id: number; staff_code: string }>(
        `INSERT INTO staff_master (
           staff_code, staff_name, category_id, designation, primary_department_id,
           eligible_department_ids, employment_type, phone, email, is_active,
           linked_user_id, consultant_doctor_id, max_weekly_hours, notes, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6::bigint[], $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING id, staff_code`,
        [
          staffCode,
          input.staffName.trim(),
          input.categoryId,
          input.designation?.trim() || null,
          input.primaryDepartmentId ?? null,
          eligibleIds,
          input.employmentType,
          input.phone?.trim() || null,
          input.email?.trim() || null,
          input.isActive,
          input.linkedUserId ?? null,
          input.consultantDoctorId ?? null,
          input.maxWeeklyHours ?? null,
          input.notes?.trim() || null,
          actorUsername ?? null,
        ],
      );

      await recordResourceAudit(client, {
        entityType: "staff_master",
        entityId: String(inserted.rows[0].id),
        action: "create",
        staffId: Number(inserted.rows[0].id),
        departmentId: input.primaryDepartmentId ?? null,
        newData: { ...input, staffCode },
        changedBy: actorUsername,
      });

      return inserted.rows[0];
    });

    publishTenantEvent(hname, ["resources"]);
    return { id: Number(result.id), staffCode: String(result.staff_code) };
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "23505") {
      throw new ConflictError("Staff code, linked user, or doctor reference already exists.");
    }
    throw err;
  }
}

// ─── Shift Master ─────────────────────────────────────────────────────────────

export async function listShifts(hname: string): Promise<ShiftDto[]> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  const res = await pool.query<Record<string, unknown>>(
    `SELECT * FROM resource_shift_master ORDER BY display_order ASC, id ASC`,
  );
  return res.rows.map((r) => ({
    id: Number(r.id),
    shiftUid: String(r.shift_uid ?? ""),
    shiftCode: String(r.shift_code ?? ""),
    shiftName: String(r.shift_name ?? ""),
    startTime: String(r.start_time ?? "").slice(0, 5),
    endTime: String(r.end_time ?? "").slice(0, 5),
    isOvernight: Boolean(r.is_overnight),
    breakMinutes: Number(r.break_minutes ?? 0),
    durationMinutes: Number(r.duration_minutes ?? 0),
    color: String(r.color ?? "#3B82F6"),
    displayOrder: Number(r.display_order ?? 1),
    isActive: Boolean(r.is_active),
  }));
}

export async function getShiftById(
  hname: string,
  shiftId: number,
): Promise<{ shift: ShiftDto; impact: ShiftImpactSummaryDto }> {
  const shifts = await listShifts(hname);
  const shift = shifts.find((s) => s.id === shiftId);
  if (!shift) throw new NotFoundError("Shift not found.");
  const impact = await getShiftImpactSummary(hname, shiftId);
  return { shift, impact };
}

export async function getShiftImpactSummary(
  hname: string,
  shiftId: number,
): Promise<ShiftImpactSummaryDto> {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);
  const today = getTodayInTimezone(tz.timezone);

  const res = await pool.query<{
    duty_date: string;
    roster_status: string;
  }>(
    `SELECT duty_date::text AS duty_date, roster_status
     FROM resource_duty_assignments
     WHERE shift_id = $1 AND roster_status <> 'Cancelled'
     ORDER BY duty_date ASC`,
    [shiftId],
  );

  const futureRows = res.rows.filter((r) => String(r.duty_date).slice(0, 10) >= today);
  return {
    shiftId,
    futureDutiesCount: futureRows.length,
    futurePublishedDutiesCount: futureRows.filter((r) => r.roster_status === "Published").length,
    totalHistoricalCount: res.rows.length - futureRows.length,
    sampleFutureDates: Array.from(
      new Set(futureRows.slice(0, 5).map((r) => String(r.duty_date).slice(0, 10))),
    ),
  };
}

export async function upsertShift(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
): Promise<ShiftDto> {
  const parsed = shiftMasterSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid shift data.");
  }
  const input = parsed.data;
  const shiftCode = input.shiftCode.trim().toUpperCase();
  const startTime = input.startTime.slice(0, 5);
  const endTime = input.endTime.slice(0, 5);
  if (startTime === endTime) {
    throw new ValidationError("Start time and end time cannot be identical.");
  }
  const overnight = isOvernightShift(startTime, endTime);
  const grossMinutes = computeShiftDurationMinutes(startTime, endTime, 0);
  if (input.breakMinutes < 0 || input.breakMinutes >= grossMinutes) {
    throw new ValidationError("Break duration must be non-negative and less than gross shift duration.");
  }
  const durationMinutes = computeShiftDurationMinutes(
    startTime,
    endTime,
    input.breakMinutes,
  );
  if (durationMinutes <= 0) {
    throw new ValidationError("Net shift duration must be greater than 0 minutes.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  const today = getTodayInTimezone(tz.timezone);
  await ensureTenantSchema(pool, hname);

  try {
    const row = await withTransaction(pool, async (client) => {
      if (input.id) {
        const prev = await client.query<Record<string, unknown>>(
          `SELECT * FROM resource_shift_master WHERE id = $1 LIMIT 1`,
          [input.id],
        );
        if (prev.rowCount === 0) throw new NotFoundError("Shift not found.");

        const res = await client.query<Record<string, unknown>>(
          `UPDATE resource_shift_master
           SET shift_code = $1,
               shift_name = $2,
               start_time = $3::time,
               end_time = $4::time,
               is_overnight = $5,
               break_minutes = $6,
               duration_minutes = $7,
               color = $8,
               display_order = $9,
               is_active = $10,
               updated_by = $11,
               updated_at = NOW()
           WHERE id = $12
           RETURNING *`,
          [
            shiftCode,
            input.shiftName.trim(),
            startTime,
            endTime,
            overnight,
            input.breakMinutes,
            durationMinutes,
            input.color,
            input.displayOrder,
            input.isActive,
            actorUsername ?? null,
            input.id,
          ],
        );

        await recordResourceAudit(client, {
          entityType: "shift_master",
          entityId: String(input.id),
          action: "update",
          previousData: prev.rows[0],
          newData: res.rows[0],
          changedBy: actorUsername,
        });

        // Update presentation fields (code/name/color) on future assignments;
        // update future timings ONLY if explicitly confirmed via applyToFutureAssignments
        if (input.applyToFutureAssignments) {
          const futRows = await client.query<{ id: number; duty_date: string }>(
            `SELECT id, duty_date::text AS duty_date
             FROM resource_duty_assignments
             WHERE shift_id = $1 AND duty_date >= $2::date AND roster_status <> 'Cancelled'`,
            [input.id, today],
          );
          for (const fr of futRows.rows) {
            const win = computeShiftUtcWindow(
              String(fr.duty_date).slice(0, 10),
              startTime,
              endTime,
              tz.timezone,
            );
            await client.query(
              `UPDATE resource_duty_assignments
               SET snapshot_shift_code = $1,
                   snapshot_shift_name = $2,
                   snapshot_start_time = $3,
                   snapshot_end_time = $4,
                   snapshot_is_overnight = $5,
                   snapshot_duration_minutes = $6,
                   snapshot_break_minutes = $7,
                   snapshot_color = $8,
                   start_at_utc = $9::timestamptz,
                   end_at_utc = $10::timestamptz,
                   version = version + 1,
                   updated_by = $11,
                   updated_at = NOW()
               WHERE id = $12`,
              [
                shiftCode,
                input.shiftName.trim(),
                startTime,
                endTime,
                overnight,
                durationMinutes,
                input.breakMinutes,
                input.color,
                win.startAtIso,
                win.endAtIso,
                actorUsername ?? null,
                fr.id,
              ],
            );
          }
        } else {
          await client.query(
            `UPDATE resource_duty_assignments
             SET snapshot_shift_name = $1,
                 snapshot_color = $2,
                 updated_at = NOW()
             WHERE shift_id = $3 AND duty_date >= $4::date AND roster_status <> 'Cancelled'`,
            [input.shiftName.trim(), input.color, input.id, today],
          );
        }

        return res.rows[0];
      }

      const seqRes = await client.query<{ seq: string }>(
        `SELECT nextval('resource_shift_uid_seq') AS seq`,
      );
      const shiftUid = `SHF-${String(seqRes.rows[0]?.seq ?? "1").padStart(3, "0")}`;

      const res = await client.query<Record<string, unknown>>(
        `INSERT INTO resource_shift_master (
           shift_uid, shift_code, shift_name, start_time, end_time,
           is_overnight, break_minutes, duration_minutes, color, display_order,
           is_active, created_by
         )
         VALUES ($1, $2, $3, $4::time, $5::time, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          shiftUid,
          shiftCode,
          input.shiftName.trim(),
          startTime,
          endTime,
          overnight,
          input.breakMinutes,
          durationMinutes,
          input.color,
          input.displayOrder,
          input.isActive,
          actorUsername ?? null,
        ],
      );

      await recordResourceAudit(client, {
        entityType: "shift_master",
        entityId: String(res.rows[0].id),
        action: "create",
        newData: res.rows[0],
        changedBy: actorUsername,
      });

      return res.rows[0];
    });

    publishTenantEvent(hname, ["resources"]);
    return {
      id: Number(row.id),
      shiftUid: String(row.shift_uid),
      shiftCode: String(row.shift_code),
      shiftName: String(row.shift_name),
      startTime: String(row.start_time).slice(0, 5),
      endTime: String(row.end_time).slice(0, 5),
      isOvernight: Boolean(row.is_overnight),
      breakMinutes: Number(row.break_minutes ?? 0),
      durationMinutes: Number(row.duration_minutes ?? 0),
      color: String(row.color ?? "#3B82F6"),
      displayOrder: Number(row.display_order ?? 1),
      isActive: Boolean(row.is_active),
    };
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "23505") {
      throw new ConflictError(`Shift code '${shiftCode}' already exists.`);
    }
    throw err;
  }
}

export async function initializeStandardShifts(
  hname: string,
  actorUsername?: string,
): Promise<ShiftDto[]> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  const defaults = [
    { shiftCode: "M", shiftName: "Morning", startTime: "06:00", endTime: "14:00", breakMinutes: 0, color: "#0EA5E9", displayOrder: 1, isActive: true },
    { shiftCode: "E", shiftName: "Evening", startTime: "14:00", endTime: "22:00", breakMinutes: 0, color: "#F59E0B", displayOrder: 2, isActive: true },
    { shiftCode: "N", shiftName: "Night", startTime: "22:00", endTime: "06:00", breakMinutes: 0, color: "#6366F1", displayOrder: 3, isActive: true },
  ];

  const existing = await listShifts(hname);
  const existingCodes = new Set(existing.map((s) => s.shiftCode.toUpperCase()));
  for (const def of defaults) {
    if (!existingCodes.has(def.shiftCode)) {
      await upsertShift(hname, def, actorUsername);
    }
  }
  return listShifts(hname);
}

// ─── Staffing Requirements ────────────────────────────────────────────────────

export async function listStaffingRequirements(
  hname: string,
  filters: { departmentId?: number | null } = {},
): Promise<StaffingRequirementDto[]> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const [departments, reqRes] = await Promise.all([
    fetchNormalizedDepartments(pool),
    pool.query<Record<string, unknown>>(
      `SELECT
         r.*,
         c.name AS category_name,
         sh.shift_code,
         sh.shift_name
       FROM department_staffing_requirements r
       JOIN staff_category_master c ON c.id = r.category_id
       JOIN resource_shift_master sh ON sh.id = r.shift_id
       WHERE ($1::bigint IS NULL OR r.department_id = $1::bigint)
       ORDER BY r.department_id ASC, sh.display_order ASC, c.display_order ASC, r.effective_from DESC`,
      [filters.departmentId ?? null],
    ),
  ]);

  const deptById = new Map<number, string>(departments.map((d) => [d.id, d.name]));

  return reqRes.rows.map((r) => ({
    id: Number(r.id),
    departmentId: Number(r.department_id),
    departmentName: deptById.get(Number(r.department_id)) ?? `Dept #${r.department_id}`,
    categoryId: Number(r.category_id),
    categoryName: String(r.category_name ?? ""),
    shiftId: Number(r.shift_id),
    shiftCode: String(r.shift_code ?? ""),
    shiftName: String(r.shift_name ?? ""),
    requiredCount: Number(r.required_count ?? 0),
    dayOfWeek: String(r.day_of_week ?? "ALL"),
    wardId: r.ward_id ? Number(r.ward_id) : null,
    effectiveFrom: String(r.effective_from ?? "").slice(0, 10),
    effectiveTo: r.effective_to ? String(r.effective_to).slice(0, 10) : null,
    isActive: Boolean(r.is_active),
  }));
}

export async function upsertStaffingRequirement(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
): Promise<{ id: number }> {
  const parsed = staffingRequirementSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid staffing requirement.");
  }
  const input = parsed.data;
  const effTo = input.effectiveTo && input.effectiveTo.trim() ? input.effectiveTo.trim() : null;
  if (effTo && effTo < input.effectiveFrom) {
    throw new ValidationError("Effective To date cannot precede Effective From date.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const savedId = await withTransaction(pool, async (client) => {
    if (input.id) {
      const prev = await client.query<Record<string, unknown>>(
        `SELECT * FROM department_staffing_requirements WHERE id = $1 LIMIT 1`,
        [input.id],
      );
      if (prev.rowCount === 0) throw new NotFoundError("Staffing requirement not found.");

      await client.query(
        `UPDATE department_staffing_requirements
         SET department_id = $1,
             category_id = $2,
             shift_id = $3,
             required_count = $4,
             day_of_week = $5,
             ward_id = $6,
             effective_from = $7::date,
             effective_to = $8::date,
             is_active = $9,
             updated_by = $10,
             updated_at = NOW()
         WHERE id = $11`,
        [
          input.departmentId,
          input.categoryId,
          input.shiftId,
          input.requiredCount,
          input.dayOfWeek,
          input.wardId ?? null,
          input.effectiveFrom,
          effTo,
          input.isActive,
          actorUsername ?? null,
          input.id,
        ],
      );

      await recordResourceAudit(client, {
        entityType: "staffing_requirement",
        entityId: String(input.id),
        action: "update",
        departmentId: input.departmentId,
        previousData: prev.rows[0],
        newData: input,
        changedBy: actorUsername,
      });
      return input.id;
    }

    const inserted = await client.query<{ id: number }>(
      `INSERT INTO department_staffing_requirements (
         department_id, category_id, shift_id, required_count, day_of_week,
         ward_id, effective_from, effective_to, is_active, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9, $10)
       RETURNING id`,
      [
        input.departmentId,
        input.categoryId,
        input.shiftId,
        input.requiredCount,
        input.dayOfWeek,
        input.wardId ?? null,
        input.effectiveFrom,
        effTo,
        input.isActive,
        actorUsername ?? null,
      ],
    );
    const newId = Number(inserted.rows[0].id);

    await recordResourceAudit(client, {
      entityType: "staffing_requirement",
      entityId: String(newId),
      action: "create",
      departmentId: input.departmentId,
      newData: input,
      changedBy: actorUsername,
    });
    return newId;
  });

  publishTenantEvent(hname, ["resources"]);
  return { id: savedId };
}

export async function deleteStaffingRequirement(
  hname: string,
  id: number,
  actorUsername?: string,
): Promise<void> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  await withTransaction(pool, async (client) => {
    const prev = await client.query<Record<string, unknown>>(
      `DELETE FROM department_staffing_requirements WHERE id = $1 RETURNING *`,
      [id],
    );
    if (prev.rowCount === 0) throw new NotFoundError("Staffing requirement not found.");
    await recordResourceAudit(client, {
      entityType: "staffing_requirement",
      entityId: String(id),
      action: "delete",
      departmentId: Number(prev.rows[0].department_id),
      previousData: prev.rows[0],
      changedBy: actorUsername,
    });
  });
  publishTenantEvent(hname, ["resources"]);
}

export async function copyStaffingRequirements(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
): Promise<{ copiedCount: number }> {
  const parsed = copyRequirementsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid copy parameters.");
  }
  const input = parsed.data;
  const targets = input.targetDepartmentIds.filter((id) => id !== input.sourceDepartmentId);
  if (targets.length === 0) {
    throw new ValidationError("Select at least one target department different from the source.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const copiedCount = await withTransaction(pool, async (client) => {
    const sourceRows = await client.query<Record<string, unknown>>(
      `SELECT * FROM department_staffing_requirements
       WHERE department_id = $1 AND is_active = TRUE
       ORDER BY id ASC`,
      [input.sourceDepartmentId],
    );
    if (sourceRows.rowCount === 0) {
      throw new ValidationError("Source department has no active staffing requirements to copy.");
    }

    let count = 0;
    for (const targetDeptId of targets) {
      if (input.overwriteExisting) {
        await client.query(
          `UPDATE department_staffing_requirements
           SET is_active = FALSE, updated_by = $1, updated_at = NOW()
           WHERE department_id = $2 AND effective_from >= $3::date`,
          [actorUsername ?? null, targetDeptId, input.effectiveFrom],
        );
      }

      for (const src of sourceRows.rows) {
        await client.query(
          `INSERT INTO department_staffing_requirements (
             department_id, category_id, shift_id, required_count, day_of_week,
             effective_from, effective_to, is_active, created_by
           )
           VALUES ($1, $2, $3, $4, $5, $6::date, NULL, TRUE, $7)`,
          [
            targetDeptId,
            src.category_id,
            src.shift_id,
            src.required_count,
            src.day_of_week,
            input.effectiveFrom,
            actorUsername ?? null,
          ],
        );
        count += 1;
      }

      await recordResourceAudit(client, {
        entityType: "staffing_requirement",
        entityId: `copy-${input.sourceDepartmentId}->${targetDeptId}`,
        action: "copy",
        departmentId: targetDeptId,
        newData: {
          sourceDepartmentId: input.sourceDepartmentId,
          effectiveFrom: input.effectiveFrom,
          copiedRows: sourceRows.rowCount,
        },
        changedBy: actorUsername,
      });
    }

    return count;
  });

  publishTenantEvent(hname, ["resources"]);
  return { copiedCount };
}

// ─── Policy Settings ──────────────────────────────────────────────────────────

export async function getPolicySettings(hname: string): Promise<PolicySettingsDto> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  return fetchPolicySettings(pool);
}

export async function updatePolicySettings(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
): Promise<PolicySettingsDto> {
  const parsed = policySettingsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid policy settings.");
  }
  const input = parsed.data;
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await withTransaction(pool, async (client) => {
    const prev = await fetchPolicySettings(client);
    await client.query(
      `INSERT INTO resource_policy_settings (
         id, max_daily_duty_hours, max_weekly_duty_hours, min_rest_hours,
         max_consecutive_days, allow_multiple_shifts_per_day,
         allow_publish_with_shortage, updated_by, updated_at
       )
       VALUES (1, $1, $2, $3, $4, $5, $6, $7, NOW())
       ON CONFLICT (id) DO UPDATE SET
         max_daily_duty_hours = EXCLUDED.max_daily_duty_hours,
         max_weekly_duty_hours = EXCLUDED.max_weekly_duty_hours,
         min_rest_hours = EXCLUDED.min_rest_hours,
         max_consecutive_days = EXCLUDED.max_consecutive_days,
         allow_multiple_shifts_per_day = EXCLUDED.allow_multiple_shifts_per_day,
         allow_publish_with_shortage = EXCLUDED.allow_publish_with_shortage,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [
        input.maxDailyDutyHours ?? null,
        input.maxWeeklyDutyHours ?? null,
        input.minRestHours,
        input.maxConsecutiveDays ?? null,
        input.allowMultipleShiftsPerDay,
        input.allowPublishWithShortage,
        actorUsername ?? null,
      ],
    );
    await recordResourceAudit(client, {
      entityType: "policy_settings",
      entityId: "1",
      action: "update",
      previousData: prev,
      newData: input,
      changedBy: actorUsername,
    });
  });

  publishTenantEvent(hname, ["resources"]);
  return getPolicySettings(hname);
}

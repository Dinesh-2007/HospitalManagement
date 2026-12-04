import { getTenantDB, withTransaction } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/api/response";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { getHospitalTimezone } from "@/lib/timezone";
import {
  addDaysToIsoDate,
  computeLeaveUtcWindow,
  computeShiftDurationMinutes,
  getWeekCalendarDays,
  intervalsOverlap,
  minRestHoursAroundCandidate,
} from "@/lib/services/resource-calculations";
import {
  leaveCreateSchema,
  leaveReplacementSchema,
} from "@/lib/validation/resource-schemas";
import {
  fetchNormalizedDepartments,
  fetchPolicySettings,
  recordResourceAudit,
  type LeaveEntryDto,
  type LeaveTypeDto,
  type StaffResourceDto,
} from "@/lib/services/resource/shared";
import { listStaffMasterData } from "@/lib/services/resource/masters.service";

export async function listLeaveTypes(hname: string): Promise<LeaveTypeDto[]> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  const res = await pool.query<Record<string, unknown>>(
    `SELECT * FROM resource_leave_types ORDER BY id ASC`,
  );
  return res.rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code ?? ""),
    name: String(r.name ?? ""),
    description: r.description ? String(r.description) : null,
    isActive: Boolean(r.is_active),
  }));
}

export async function upsertLeaveType(
  hname: string,
  input: { id?: number; code: string; name: string; description?: string; isActive?: boolean },
  actorUsername?: string,
): Promise<LeaveTypeDto> {
  const code = input.code?.trim().toUpperCase();
  const name = input.name?.trim();
  if (!code || !name) {
    throw new ValidationError("Leave type code and name are required.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  try {
    const res = input.id
      ? await pool.query<Record<string, unknown>>(
          `UPDATE resource_leave_types
           SET code = $1, name = $2, description = $3, is_active = COALESCE($4, is_active), updated_at = NOW()
           WHERE id = $5 RETURNING *`,
          [code, name, input.description?.trim() || null, input.isActive ?? null, input.id],
        )
      : await pool.query<Record<string, unknown>>(
          `INSERT INTO resource_leave_types (code, name, description, is_active)
           VALUES ($1, $2, $3, $4) RETURNING *`,
          [code, name, input.description?.trim() || null, input.isActive ?? true],
        );

    if (res.rowCount === 0) throw new NotFoundError("Leave type not found.");
    const r = res.rows[0];
    await recordResourceAudit(pool, {
      entityType: "leave_type",
      entityId: String(r.id),
      action: input.id ? "update" : "create",
      newData: r,
      changedBy: actorUsername,
    });
    return {
      id: Number(r.id),
      code: String(r.code),
      name: String(r.name),
      description: r.description ? String(r.description) : null,
      isActive: Boolean(r.is_active),
    };
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "23505") {
      throw new ConflictError("Leave type code or name already exists.");
    }
    throw err;
  }
}

export async function listLeaveEntries(
  hname: string,
  filters: {
    fromDate?: string | null;
    toDate?: string | null;
    departmentId?: number | null;
    categoryId?: number | null;
    staffId?: number | null;
    leaveTypeId?: number | null;
  } = {},
): Promise<LeaveEntryDto[]> {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const [departments, leaveRes, assignRes] = await Promise.all([
    fetchNormalizedDepartments(pool),
    pool.query<Record<string, unknown>>(
      `SELECT
         l.*,
         s.staff_code,
         s.staff_name,
         s.category_id,
         s.primary_department_id,
         c.name AS category_name
       FROM resource_leave_entries l
       JOIN staff_master s ON s.id = l.staff_id
       JOIN staff_category_master c ON c.id = s.category_id
       WHERE ($1::date IS NULL OR l.to_date >= $1::date)
         AND ($2::date IS NULL OR l.from_date <= $2::date)
         AND ($3::bigint IS NULL OR s.primary_department_id = $3::bigint OR $3::bigint = ANY(s.eligible_department_ids))
         AND ($4::bigint IS NULL OR s.category_id = $4::bigint)
         AND ($5::bigint IS NULL OR l.staff_id = $5::bigint)
         AND ($6::bigint IS NULL OR l.leave_type_id = $6::bigint)
       ORDER BY l.from_date DESC, l.id DESC`,
      [
        filters.fromDate || null,
        filters.toDate || null,
        filters.departmentId ?? null,
        filters.categoryId ?? null,
        filters.staffId ?? null,
        filters.leaveTypeId ?? null,
      ],
    ),
    pool.query<Record<string, unknown>>(
      `SELECT a.*, rep.staff_name AS replaced_by_staff_name
       FROM resource_duty_assignments a
       LEFT JOIN LATERAL (
         SELECT r2.staff_id, s2.staff_name
         FROM resource_duty_assignments r2
         JOIN staff_master s2 ON s2.id = r2.staff_id
         WHERE r2.replaced_from_staff_id = a.staff_id
           AND r2.duty_date = a.duty_date
           AND r2.shift_id IS NOT DISTINCT FROM a.shift_id
           AND r2.roster_status <> 'Cancelled'
         ORDER BY r2.id DESC
         LIMIT 1
       ) rep ON TRUE
       WHERE a.roster_status <> 'Cancelled'`,
    ),
  ]);

  const deptById = new Map<number, string>(departments.map((d) => [d.id, d.name]));
  const assignsByStaff = new Map<number, Record<string, unknown>[]>();
  for (const a of assignRes.rows) {
    const sid = Number(a.staff_id);
    const arr = assignsByStaff.get(sid) ?? [];
    arr.push(a);
    assignsByStaff.set(sid, arr);
  }

  return leaveRes.rows.map((r) => {
    const fromDate = String(r.from_date ?? "").slice(0, 10);
    const toDate = String(r.to_date ?? "").slice(0, 10);
    const isPartial = Boolean(r.is_partial);
    const lvWin = computeLeaveUtcWindow(
      fromDate,
      toDate,
      isPartial,
      r.start_time ? String(r.start_time) : null,
      r.end_time ? String(r.end_time) : null,
      tz.timezone,
    );

    const staffId = Number(r.staff_id);
    const deptId = r.primary_department_id ? Number(r.primary_department_id) : null;
    const staffAssigns = assignsByStaff.get(staffId) ?? [];

    const conflicts: LeaveEntryDto["conflictingAssignments"] = [];
    if (r.status === "Active") {
      for (const a of staffAssigns) {
        const dDate = String(a.duty_date ?? "").slice(0, 10);
        if (dDate < fromDate || dDate > toDate) continue;
        let overlaps = true;
        if (a.entry_type === "SHIFT" && a.start_at_utc && a.end_at_utc) {
          const sMs = new Date(String(a.start_at_utc)).getTime();
          const eMs = new Date(String(a.end_at_utc)).getTime();
          overlaps = intervalsOverlap(sMs, eMs, lvWin.startMs, lvWin.endMs);
        }
        if (overlaps) {
          conflicts.push({
            assignmentId: Number(a.id),
            dutyDate: dDate,
            departmentName: a.department_id
              ? deptById.get(Number(a.department_id)) ?? "Unassigned"
              : "Weekly Off",
            shiftCode: a.snapshot_shift_code ? String(a.snapshot_shift_code) : null,
            shiftName: a.snapshot_shift_name ? String(a.snapshot_shift_name) : null,
            rosterStatus: String(a.roster_status ?? "Draft"),
            replacedByStaffName: a.replaced_by_staff_name
              ? String(a.replaced_by_staff_name)
              : null,
          });
        }
      }
    }

    let replacementStatus: LeaveEntryDto["replacementStatus"] = "None";
    if (conflicts.length > 0) {
      const allReplaced = conflicts.every((c) => Boolean(c.replacedByStaffName));
      replacementStatus = allReplaced ? "Resolved" : "Pending Replacement";
    }

    return {
      id: Number(r.id),
      staffId,
      staffCode: String(r.staff_code ?? ""),
      staffName: String(r.staff_name ?? ""),
      categoryName: String(r.category_name ?? ""),
      departmentId: deptId,
      departmentName: deptId ? deptById.get(deptId) ?? "Unassigned" : "Unassigned",
      leaveTypeId: Number(r.leave_type_id),
      leaveTypeName: String(r.leave_type_name ?? ""),
      fromDate,
      toDate,
      isPartial,
      startTime: r.start_time ? String(r.start_time).slice(0, 5) : null,
      endTime: r.end_time ? String(r.end_time).slice(0, 5) : null,
      durationDays: Number(r.duration_days ?? 1),
      reason: r.reason ? String(r.reason) : null,
      status: r.status === "Cancelled" ? "Cancelled" : "Active",
      recordedBy: r.recorded_by ? String(r.recorded_by) : null,
      createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : "",
      conflictingAssignments: conflicts,
      replacementStatus,
    };
  });
}

export async function createLeaveEntry(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
) {
  const parsed = leaveCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid leave data.");
  }
  const input = parsed.data;
  if (input.toDate < input.fromDate) {
    throw new ValidationError("To Date cannot precede From Date.");
  }
  if (input.isPartial) {
    if (input.fromDate !== input.toDate) {
      throw new ValidationError("Partial-day leave must start and end on the same date.");
    }
    if (!input.startTime || !input.endTime) {
      throw new ValidationError("Start time and end time are required for partial-day leave.");
    }
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const result = await withTransaction(pool, async (client) => {
    const [staffRes, ltRes, existingLeavesRes] = await Promise.all([
      client.query<{ id: number; staff_name: string }>(
        `SELECT id, staff_name FROM staff_master WHERE id = $1 LIMIT 1`,
        [input.staffId],
      ),
      client.query<{ id: number; name: string }>(
        `SELECT id, name FROM resource_leave_types WHERE id = $1 LIMIT 1`,
        [input.leaveTypeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT * FROM resource_leave_entries
         WHERE staff_id = $1 AND status = 'Active'
           AND to_date >= $2::date AND from_date <= $3::date
         FOR UPDATE`,
        [input.staffId, input.fromDate, input.toDate],
      ),
    ]);

    if (staffRes.rowCount === 0) throw new NotFoundError("Staff member not found.");
    if (ltRes.rowCount === 0) throw new NotFoundError("Leave type not found.");
    const leaveTypeName = String(ltRes.rows[0].name);

    const newWin = computeLeaveUtcWindow(
      input.fromDate,
      input.toDate,
      input.isPartial,
      input.startTime ?? null,
      input.endTime ?? null,
      tz.timezone,
    );

    for (const ex of existingLeavesRes.rows) {
      const exWin = computeLeaveUtcWindow(
        String(ex.from_date).slice(0, 10),
        String(ex.to_date).slice(0, 10),
        Boolean(ex.is_partial),
        ex.start_time ? String(ex.start_time) : null,
        ex.end_time ? String(ex.end_time) : null,
        tz.timezone,
      );
      if (intervalsOverlap(newWin.startMs, newWin.endMs, exWin.startMs, exWin.endMs)) {
        throw new ConflictError(
          `Overlaps with an existing ${String(ex.leave_type_name)} leave entry (${String(ex.from_date).slice(0, 10)} to ${String(ex.to_date).slice(0, 10)}).`,
        );
      }
    }

    let durationDays = 1;
    if (input.isPartial && input.startTime && input.endTime) {
      const mins = computeShiftDurationMinutes(input.startTime, input.endTime, 0);
      durationDays = Math.max(0.1, Math.round((mins / (8 * 60)) * 100) / 100);
    } else {
      const fromMs = new Date(`${input.fromDate}T00:00:00Z`).getTime();
      const toMs = new Date(`${input.toDate}T00:00:00Z`).getTime();
      durationDays = Math.max(1, Math.round((toMs - fromMs) / 86_400_000) + 1);
    }

    const inserted = await client.query<{ id: number }>(
      `INSERT INTO resource_leave_entries (
         staff_id, leave_type_id, leave_type_name, from_date, to_date,
         is_partial, start_time, end_time, duration_days, reason, status, recorded_by
       )
       VALUES ($1, $2, $3, $4::date, $5::date, $6, $7::time, $8::time, $9, $10, 'Active', $11)
       RETURNING id`,
      [
        input.staffId,
        input.leaveTypeId,
        leaveTypeName,
        input.fromDate,
        input.toDate,
        input.isPartial,
        input.isPartial ? input.startTime?.slice(0, 5) ?? null : null,
        input.isPartial ? input.endTime?.slice(0, 5) ?? null : null,
        durationDays,
        input.reason?.trim() || null,
        actorUsername ?? null,
      ],
    );

    const leaveId = Number(inserted.rows[0].id);

    // Flag overlapping duties as conflicted WITHOUT silently deleting them
    const dutiesRes = await client.query<Record<string, unknown>>(
      `SELECT * FROM resource_duty_assignments
       WHERE staff_id = $1 AND duty_date >= $2::date AND duty_date <= $3::date
         AND roster_status <> 'Cancelled'
       FOR UPDATE`,
      [input.staffId, input.fromDate, input.toDate],
    );

    let conflictedCount = 0;
    for (const d of dutiesRes.rows) {
      let overlaps = true;
      if (d.entry_type === "SHIFT" && d.start_at_utc && d.end_at_utc) {
        const sMs = new Date(String(d.start_at_utc)).getTime();
        const eMs = new Date(String(d.end_at_utc)).getTime();
        overlaps = intervalsOverlap(sMs, eMs, newWin.startMs, newWin.endMs);
      }
      if (overlaps) {
        await client.query(
          `UPDATE resource_duty_assignments
           SET conflict_flag = TRUE,
               conflict_reason = $1,
               version = version + 1,
               updated_by = $2,
               updated_at = NOW()
           WHERE id = $3`,
          [
            `On ${leaveTypeName} (${input.fromDate}${input.toDate !== input.fromDate ? ` to ${input.toDate}` : ""})`,
            actorUsername ?? null,
            d.id,
          ],
        );
        conflictedCount += 1;
      }
    }

    await recordResourceAudit(client, {
      entityType: "leave_entry",
      entityId: String(leaveId),
      action: "create",
      dutyDate: input.fromDate,
      staffId: input.staffId,
      newData: { ...input, leaveTypeName, durationDays, conflictedDuties: conflictedCount },
      reason: input.reason ?? null,
      changedBy: actorUsername,
    });

    return { id: leaveId, conflictedCount };
  });

  publishTenantEvent(hname, ["resources", "appointments"]);
  return result;
}

export async function cancelLeaveEntry(
  hname: string,
  leaveId: number,
  actorUsername?: string,
): Promise<void> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  await withTransaction(pool, async (client) => {
    const prev = await client.query<Record<string, unknown>>(
      `SELECT * FROM resource_leave_entries WHERE id = $1 FOR UPDATE`,
      [leaveId],
    );
    if (prev.rowCount === 0) throw new NotFoundError("Leave entry not found.");
    const lv = prev.rows[0];
    if (lv.status === "Cancelled") return;

    await client.query(
      `UPDATE resource_leave_entries
       SET status = 'Cancelled', cancelled_by = $1, cancelled_at = NOW(), updated_at = NOW()
       WHERE id = $2`,
      [actorUsername ?? null, leaveId],
    );

    // Clear conflict flag on affected duties that have no other active leave
    await client.query(
      `UPDATE resource_duty_assignments a
       SET conflict_flag = FALSE, conflict_reason = NULL, version = version + 1, updated_at = NOW()
       WHERE a.staff_id = $1
         AND a.duty_date >= $2::date AND a.duty_date <= $3::date
         AND a.conflict_flag = TRUE
         AND NOT EXISTS (
           SELECT 1 FROM resource_leave_entries l
           WHERE l.staff_id = a.staff_id
             AND l.status = 'Active'
             AND l.from_date <= a.duty_date AND l.to_date >= a.duty_date
         )`,
      [lv.staff_id, String(lv.from_date).slice(0, 10), String(lv.to_date).slice(0, 10)],
    );

    await recordResourceAudit(client, {
      entityType: "leave_entry",
      entityId: String(leaveId),
      action: "cancel",
      dutyDate: String(lv.from_date).slice(0, 10),
      staffId: Number(lv.staff_id),
      previousData: lv,
      changedBy: actorUsername,
    });
  });

  publishTenantEvent(hname, ["resources", "appointments"]);
}

export async function getEligibleReplacements(
  hname: string,
  assignmentId: number,
): Promise<StaffResourceDto[]> {
  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  const assignRes = await pool.query<Record<string, unknown>>(
    `SELECT a.*, s.category_id
     FROM resource_duty_assignments a
     JOIN staff_master s ON s.id = a.staff_id
     WHERE a.id = $1 LIMIT 1`,
    [assignmentId],
  );
  if (assignRes.rowCount === 0) throw new NotFoundError("Duty assignment not found.");
  const target = assignRes.rows[0];
  const dutyDate = String(target.duty_date).slice(0, 10);
  const targetDeptId = target.department_id ? Number(target.department_id) : null;
  const targetCatId = Number(target.category_id);
  const targetStartMs = target.start_at_utc ? new Date(String(target.start_at_utc)).getTime() : NaN;
  const targetEndMs = target.end_at_utc ? new Date(String(target.end_at_utc)).getTime() : NaN;

  const prevDate = addDaysToIsoDate(dutyDate, -1);
  const nextDate = addDaysToIsoDate(dutyDate, 1);
  const weekDays = getWeekCalendarDays(dutyDate);
  const rangeStart = (weekDays[0] ?? prevDate) < prevDate ? (weekDays[0] ?? prevDate) : prevDate;
  const rangeEnd = (weekDays[6] ?? nextDate) > nextDate ? (weekDays[6] ?? nextDate) : nextDate;

  const [boot, policy, allAssigns, allLeaves] = await Promise.all([
    listStaffMasterData(hname, { syncDoctors: false }),
    fetchPolicySettings(pool),
    pool.query<Record<string, unknown>>(
      `SELECT * FROM resource_duty_assignments
       WHERE duty_date >= $1::date AND duty_date <= $2::date
         AND roster_status <> 'Cancelled'`,
      [rangeStart, rangeEnd],
    ),
    pool.query<Record<string, unknown>>(
      `SELECT * FROM resource_leave_entries
       WHERE status = 'Active' AND to_date >= $1::date AND from_date <= $1::date`,
      [dutyDate],
    ),
  ]);

  return boot.staff.filter((s) => {
    if (!s.isActive) return false;
    if (s.id === Number(target.staff_id)) return false;
    if (s.categoryId !== targetCatId) return false;
    if (targetDeptId && !s.eligibleDepartmentIds.includes(targetDeptId)) return false;

    // Check leave
    const onLeave = allLeaves.rows.some((lv) => {
      if (Number(lv.staff_id) !== s.id) return false;
      const lvWin = computeLeaveUtcWindow(
        String(lv.from_date).slice(0, 10),
        String(lv.to_date).slice(0, 10),
        Boolean(lv.is_partial),
        lv.start_time ? String(lv.start_time) : null,
        lv.end_time ? String(lv.end_time) : null,
        tz.timezone,
      );
      if (Number.isFinite(targetStartMs) && Number.isFinite(targetEndMs)) {
        return intervalsOverlap(targetStartMs, targetEndMs, lvWin.startMs, lvWin.endMs);
      }
      return true;
    });
    if (onLeave) return false;

    // Check shifts/off/rest period
    const sAssigns = allAssigns.rows.filter((a) => Number(a.staff_id) === s.id);
    const sameDay = sAssigns.some((a) => String(a.duty_date).slice(0, 10) === dutyDate);
    if (sameDay && !policy.allowMultipleShiftsPerDay) return false;

    if (Number.isFinite(targetStartMs) && Number.isFinite(targetEndMs)) {
      const windows: Array<{ startMs: number; endMs: number }> = [];
      for (const a of sAssigns) {
        if (a.entry_type === "WEEKLY_OFF" && String(a.duty_date).slice(0, 10) === dutyDate) {
          return false;
        }
        if (a.entry_type === "SHIFT" && a.start_at_utc && a.end_at_utc) {
          const sMs = new Date(String(a.start_at_utc)).getTime();
          const eMs = new Date(String(a.end_at_utc)).getTime();
          if (intervalsOverlap(sMs, eMs, targetStartMs, targetEndMs)) return false;
          windows.push({ startMs: sMs, endMs: eMs });
        }
      }
      if (policy.minRestHours > 0) {
        const gap = minRestHoursAroundCandidate(windows, {
          startMs: targetStartMs,
          endMs: targetEndMs,
        });
        if (gap !== null && gap < policy.minRestHours) return false;
      }
    }

    return true;
  });
}

export async function assignReplacementStaff(
  hname: string,
  rawInput: unknown,
  actorUsername?: string,
): Promise<{ replacementAssignmentId: number }> {
  const parsed = leaveReplacementSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid replacement request.");
  }
  const input = parsed.data;

  // Verify eligibility first
  const eligible = await getEligibleReplacements(hname, input.assignmentId);
  if (!eligible.some((s) => s.id === input.replacementStaffId)) {
    throw new ConflictError(
      "Selected staff member is not eligible or has a conflicting leave/duty/rest period.",
    );
  }

  const pool = await getTenantDB(hname);
  const replacementAssignmentId = await withTransaction(pool, async (client) => {
    const origRes = await client.query<Record<string, unknown>>(
      `SELECT * FROM resource_duty_assignments WHERE id = $1 FOR UPDATE`,
      [input.assignmentId],
    );
    if (origRes.rowCount === 0) throw new NotFoundError("Original duty assignment not found.");
    const orig = origRes.rows[0];

    const inserted = await client.query<{ id: number }>(
      `INSERT INTO resource_duty_assignments (
         staff_id, department_id, shift_id, duty_date, entry_type, roster_status,
         conflict_flag, conflict_reason, replaced_from_staff_id, ward_name, remarks,
         snapshot_shift_code, snapshot_shift_name, snapshot_start_time, snapshot_end_time,
         snapshot_is_overnight, snapshot_duration_minutes, snapshot_break_minutes, snapshot_color,
         start_at_utc, end_at_utc, created_by, updated_by
       )
       VALUES ($1, $2, $3, $4::date, $5, $6, FALSE, NULL, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::timestamptz, $19::timestamptz, $20, $20)
       RETURNING id`,
      [
        input.replacementStaffId,
        orig.department_id,
        orig.shift_id,
        String(orig.duty_date).slice(0, 10),
        orig.entry_type,
        orig.roster_status === "Published" ? "Published" : "Draft",
        orig.staff_id,
        orig.ward_name,
        input.remarks?.trim() || `Replacement for staff #${orig.staff_id}`,
        orig.snapshot_shift_code,
        orig.snapshot_shift_name,
        orig.snapshot_start_time,
        orig.snapshot_end_time,
        orig.snapshot_is_overnight,
        orig.snapshot_duration_minutes,
        orig.snapshot_break_minutes,
        orig.snapshot_color,
        orig.start_at_utc ? new Date(String(orig.start_at_utc)).toISOString() : null,
        orig.end_at_utc ? new Date(String(orig.end_at_utc)).toISOString() : null,
        actorUsername ?? null,
      ],
    );

    const repId = Number(inserted.rows[0].id);

    await recordResourceAudit(client, {
      entityType: "leave_replacement",
      entityId: `${input.assignmentId}->${repId}`,
      action: "assign_replacement",
      dutyDate: String(orig.duty_date).slice(0, 10),
      staffId: input.replacementStaffId,
      departmentId: orig.department_id ? Number(orig.department_id) : null,
      previousData: { originalAssignmentId: input.assignmentId, originalStaffId: orig.staff_id },
      newData: { replacementAssignmentId: repId, replacementStaffId: input.replacementStaffId },
      reason: input.remarks ?? "Replacement assigned for leave conflict",
      changedBy: actorUsername,
    });

    return repId;
  });

  publishTenantEvent(hname, ["resources", "appointments"]);
  return { replacementAssignmentId };
}

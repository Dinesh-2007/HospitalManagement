import { getTenantDB } from "@/lib/db";
import { tableExists } from "@/lib/db/helpers";
import { ensureTenantSchema } from "@/lib/db/schema";
import { TABLE_NAMES } from "@/lib/infrastructure";
import { quoteIdentifier } from "@/lib/master-form-table";
import { getHospitalTimezone, getTodayInTimezone } from "@/lib/timezone";
import { ValidationError } from "@/lib/api/response";

export async function handleInfrastructureGet(
  hname: string,
  searchParams: URLSearchParams,
) {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const action = searchParams.get("action") ?? "hierarchy";

  if (action === "hierarchy") {
    const buildingId = searchParams.get("buildingId") || null;
    const floorId = searchParams.get("floorId") || null;

    const BUILDING = quoteIdentifier(TABLE_NAMES.BUILDING);
    const FLOOR = quoteIdentifier(TABLE_NAMES.FLOOR);
    const FLOOR_DEPT = quoteIdentifier(TABLE_NAMES.FLOOR_DEPT);
    const WARD_INSTANCE = quoteIdentifier(TABLE_NAMES.WARD_INSTANCE);
    const WARD = quoteIdentifier(TABLE_NAMES.WARD);
    const ROOM = quoteIdentifier(TABLE_NAMES.ROOM);
    const BED = quoteIdentifier(TABLE_NAMES.BED);

    const buildHierarchySql = (includeWardMaster: boolean) => `
      WITH
        selected_building AS (
          SELECT id, building_name FROM ${BUILDING} WHERE id::text = $1 LIMIT 1
        ),
        selected_floor AS (
          SELECT id, floor_name FROM ${FLOOR} WHERE id::text = $2 LIMIT 1
        )
      SELECT json_build_object(
        'buildings', COALESCE((SELECT json_agg(b) FROM (SELECT * FROM ${BUILDING} ORDER BY id) b), '[]'::json),
        'floors', COALESCE((SELECT json_agg(f) FROM (
          SELECT * FROM ${FLOOR}
          WHERE ($1::text IS NULL OR building_id::text = $1::text)
          ORDER BY building_id, floor_number
        ) f), '[]'::json),
        'floorDepartments', COALESCE((SELECT json_agg(fd) FROM (
          SELECT * FROM ${FLOOR_DEPT}
          WHERE ($2::text IS NULL OR floor_id::text = $2::text)
          ORDER BY id
        ) fd), '[]'::json),
        'wardInstances', COALESCE((SELECT json_agg(wi) FROM (SELECT * FROM ${WARD_INSTANCE} ORDER BY id) wi), '[]'::json),
        'wardMasters', ${includeWardMaster ? `COALESCE((SELECT json_agg(wm) FROM (SELECT * FROM ${WARD} ORDER BY id) wm), '[]'::json)` : `'[]'::json`},
        'rooms', COALESCE((SELECT json_agg(rm) FROM (
          SELECT * FROM ${ROOM}
          WHERE ($1::text IS NULL OR NOT EXISTS (SELECT 1 FROM selected_building) OR LOWER(building_name) = LOWER((SELECT building_name FROM selected_building)))
            AND ($2::text IS NULL OR $1::text IS NULL OR NOT EXISTS (SELECT 1 FROM selected_building) OR NOT EXISTS (SELECT 1 FROM selected_floor) OR LOWER(floor_name) = LOWER((SELECT floor_name FROM selected_floor)))
          ORDER BY id
        ) rm), '[]'::json),
        'beds', COALESCE((SELECT json_agg(bd) FROM (SELECT * FROM ${BED} ORDER BY id) bd), '[]'::json)
      ) AS data
    `;

    type HierarchyResult = {
      buildings: unknown[];
      floors: unknown[];
      floorDepartments: unknown[];
      wardInstances: unknown[];
      wardMasters: unknown[];
      rooms: unknown[];
      beds: unknown[];
    };

    let data: HierarchyResult;
    try {
      const res = await pool.query<{ data: HierarchyResult }>(
        buildHierarchySql(true),
        [buildingId, floorId],
      );
      data = res.rows[0]?.data ?? {
        buildings: [],
        floors: [],
        floorDepartments: [],
        wardInstances: [],
        wardMasters: [],
        rooms: [],
        beds: [],
      };
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error as { code?: string }).code === "42P01"
      ) {
        const res = await pool.query<{ data: HierarchyResult }>(
          buildHierarchySql(false),
          [buildingId, floorId],
        );
        data = res.rows[0]?.data ?? {
          buildings: [],
          floors: [],
          floorDepartments: [],
          wardInstances: [],
          wardMasters: [],
          rooms: [],
          beds: [],
        };
      } else {
        throw error;
      }
    }

    return data;
  }

  if (action === "stats") {
    const BED = quoteIdentifier(TABLE_NAMES.BED);
    const [statusCounts, deptWise] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*) AS total,
          COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Occupied') AS occupied,
          COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Available') AS available,
          COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Reserved') AS reserved,
          COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Maintenance') AS maintenance,
          COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Cleaning') AS cleaning,
          COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Blocked') AS blocked
        FROM ${BED}
      `),
      pool.query(`
        SELECT
          COALESCE(department_name, 'Unassigned') AS department,
          COUNT(*) AS total,
          COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Occupied') AS occupied,
          COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Available') AS available
        FROM ${BED}
        GROUP BY department_name
        ORDER BY department_name
      `),
    ]);

    const stats = statusCounts.rows[0];
    const total = Number(stats.total) || 0;
    const occupied = Number(stats.occupied) || 0;

    return {
      totalBeds: total,
      occupied,
      available: Number(stats.available) || 0,
      reserved: Number(stats.reserved) || 0,
      maintenance: Number(stats.maintenance) || 0,
      cleaning: Number(stats.cleaning) || 0,
      blocked: Number(stats.blocked) || 0,
      occupancyPercent: total > 0 ? Math.round((occupied / total) * 100) : 0,
      departmentWise: deptWise.rows,
    };
  }

  if (action === "unallocated_inpatients") {
    if (!(await tableExists(pool, "doctor_consultation_entry"))) {
      return { rows: [] };
    }

    const unallocated = await pool.query(
      `SELECT dce.*, appt.patient_phone, appt.patient_id as appt_patient_id, appt.patient_name as appt_patient_name
       FROM doctor_consultation_entry dce
       LEFT JOIN appointments appt ON appt.id::text = dce.token_number::text
       WHERE (dce.patient_type = 'IP' OR appt.patient_type = 'IP')
         AND (dce.rno IS NULL OR dce.rno = '')
         AND (dce.status IS NULL OR dce.status NOT IN ('Completed', 'Discharged'))
         AND NOT EXISTS (
           SELECT 1
           FROM ${quoteIdentifier(TABLE_NAMES.BED_TRANSFER_HISTORY)} th
           WHERE th.event_type = 'Discharge'
             AND th.transferred_at >= COALESCE(dce.created_at, NOW() - INTERVAL '30 days')
             AND (
               (COALESCE(NULLIF(to_jsonb(dce)->>'patient_id', ''), appt.patient_id) IS NOT NULL
                AND th.patient_id = COALESCE(NULLIF(to_jsonb(dce)->>'patient_id', ''), appt.patient_id))
               OR (COALESCE(NULLIF(to_jsonb(dce)->>'patient_name', ''), NULLIF(to_jsonb(dce)->>'patient_details', ''), appt.patient_name) IS NOT NULL
                AND LOWER(TRIM(th.patient_name)) = LOWER(TRIM(COALESCE(NULLIF(to_jsonb(dce)->>'patient_name', ''), NULLIF(to_jsonb(dce)->>'patient_details', ''), appt.patient_name))))
             )
         )
       ORDER BY dce.id DESC LIMIT 100`,
    );
    return { rows: unallocated.rows };
  }

  if (action === "allocations") {
    const status = searchParams.get("status") || "Active";
    const allocations = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
       WHERE status = $1
       ORDER BY allocated_at DESC LIMIT 200`,
      [status],
    );
    return { rows: allocations.rows };
  }

  if (action === "transfers") {
    const patientId = searchParams.get("patientId");
    const transfers = patientId
      ? await pool.query(
          `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED_TRANSFER_HISTORY)}
           WHERE patient_id = $1
           ORDER BY transferred_at DESC LIMIT 200`,
          [patientId],
        )
      : await pool.query(
          `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED_TRANSFER_HISTORY)}
           ORDER BY transferred_at DESC LIMIT 200`,
        );
    return { rows: transfers.rows };
  }

  if (action === "housekeeping") {
    const ward = searchParams.get("ward");
    const status = searchParams.get("status");
    let query = `SELECT * FROM housekeeping_task WHERE 1=1`;
    const qParams: unknown[] = [];
    if (ward) {
      qParams.push(ward);
      query += ` AND ward_name = $${qParams.length}`;
    }
    if (status && status !== "all") {
      qParams.push(status);
      query += ` AND status = $${qParams.length}`;
    } else if (!status) {
      query += ` AND status IN ('Pending','InProgress')`;
    }
    query += ` ORDER BY vacated_at DESC LIMIT 200`;
    const rows = await pool.query(query, qParams);
    return { rows: rows.rows };
  }

  if (action === "reservations") {
    const rows = await pool.query(
      `SELECT a.*, b.description AS bed_desc, b.room_name, b.ward_name, b.floor_name, b.building_name, b.charge
       FROM ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)} a
       LEFT JOIN ${quoteIdentifier(TABLE_NAMES.BED)} b ON b.id = a.bed_id
       WHERE a.status = 'Reserved'
       ORDER BY a.allocated_at DESC LIMIT 200`,
    );
    return { rows: rows.rows };
  }

  if (action === "billingLines") {
    const patientId = searchParams.get("patientId");
    if (!patientId) throw new ValidationError("patientId required");
    const rows = await pool.query(
      `SELECT * FROM bed_billing_line WHERE patient_id = $1 ORDER BY start_at DESC`,
      [patientId],
    );
    return { rows: rows.rows };
  }

  if (action === "reports") {
    const reportType = searchParams.get("reportType") || "bed-occupancy";
    if (!(await tableExists(pool, TABLE_NAMES.BED))) {
      return { rows: [] };
    }

    if (reportType === "bed-occupancy" || reportType === "bed-utilization") {
      const rows = await pool.query(
        `SELECT code, description AS bed_name, bed_type, status, charge, ward_name, room_name,
                floor_name, building_name, department_name, patient_id, patient_name
         FROM ${quoteIdentifier(TABLE_NAMES.BED)}
         ORDER BY building_name, floor_name, department_name, ward_name, room_name, code`,
      );
      return { rows: rows.rows };
    }

    if (reportType === "ward-occupancy") {
      const rows = await pool.query(
        `SELECT ward_name AS ward, department_name AS department,
                COUNT(*) AS total_beds,
                COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Occupied') AS occupied,
                COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Available') AS available
         FROM ${quoteIdentifier(TABLE_NAMES.BED)}
         GROUP BY ward_name, department_name
         ORDER BY ward_name`,
      );
      return { rows: rows.rows };
    }

    if (reportType === "floor-occupancy") {
      const rows = await pool.query(
        `SELECT floor_name AS floor, building_name AS building,
                COUNT(*) AS total_beds,
                COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Occupied') AS occupied,
                COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Available') AS available
         FROM ${quoteIdentifier(TABLE_NAMES.BED)}
         GROUP BY floor_name, building_name
         ORDER BY building_name, floor_name`,
      );
      return { rows: rows.rows };
    }

    if (reportType === "building-occupancy") {
      const rows = await pool.query(
        `SELECT building_name AS building,
                COUNT(*) AS total_beds,
                COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Occupied') AS occupied,
                COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Available') AS available
         FROM ${quoteIdentifier(TABLE_NAMES.BED)}
         GROUP BY building_name
         ORDER BY building_name`,
      );
      return { rows: rows.rows };
    }

    if (reportType === "admission") {
      const rows = await pool.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
         ORDER BY allocated_at DESC LIMIT 500`,
      );
      return { rows: rows.rows };
    }

    if (reportType === "transfer") {
      const rows = await pool.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED_TRANSFER_HISTORY)}
         ORDER BY transferred_at DESC LIMIT 500`,
      );
      return { rows: rows.rows };
    }

    return { rows: [] };
  }

  if (action === "care_plans") {
    const tz = await getHospitalTimezone(hname);
    const queryDate =
      searchParams.get("date") || getTodayInTimezone(tz.timezone);

    if (!(await tableExists(pool, "doctor_consultation_entry"))) {
      return { consultations: [], executions: [] };
    }

    const consultations = await pool.query(
      `SELECT dce.id AS consultation_id, dce.token_number AS patient_id,
              dce.patient_details AS patient_name, dce.care_plans, dce.rno,
              ba.bed_name, ba.ward_name, ba.room_name, ba.floor_name, ba.building_name
       FROM doctor_consultation_entry dce
       LEFT JOIN bed_allocation ba ON ba.patient_id = dce.token_number AND ba.status = 'Active'
       WHERE dce.patient_type = 'IP'
         AND dce.care_plans IS NOT NULL
         AND dce.care_plans::text <> '[]'
         AND dce.care_plans::text <> ''
         AND dce.care_plans::text <> 'null'
       ORDER BY dce.id DESC`,
    );

    const executions = await pool.query(
      `SELECT * FROM patient_care_plan_execution
       WHERE executed_at::date = $1::date
       ORDER BY executed_at DESC`,
      [queryDate],
    );

    return {
      consultations: consultations.rows,
      executions: executions.rows,
    };
  }

  throw new ValidationError("Unknown action");
}

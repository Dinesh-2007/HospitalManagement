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
    const buildingId = searchParams.get("buildingId");
    const floorId = searchParams.get("floorId");

    const buildings = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BUILDING)} ORDER BY id`,
    );

    const floors = buildingId
      ? await pool.query(
          `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.FLOOR)} WHERE building_id = $1 ORDER BY floor_number`,
          [buildingId],
        )
      : await pool.query(
          `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.FLOOR)} ORDER BY building_id, floor_number`,
        );

    const floorDeptFilter = floorId ? `WHERE floor_id = $1` : "";
    const floorDeptParams = floorId ? [floorId] : [];
    const floorDepts = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)} ${floorDeptFilter} ORDER BY id`,
      floorDeptParams,
    );

    const wardInstances = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)} ORDER BY id`,
    );

    let roomFilter = "";
    const roomParams: string[] = [];
    if (buildingId) {
      const buildingRow = buildings.rows.find(
        (b: Record<string, unknown>) => String(b.id) === buildingId,
      );
      if (buildingRow) {
        roomFilter = "WHERE LOWER(building_name) = LOWER($1)";
        roomParams.push(String(buildingRow.building_name ?? ""));
        if (floorId) {
          const floorRow = floors.rows.find(
            (f: Record<string, unknown>) => String(f.id) === floorId,
          );
          if (floorRow) {
            roomFilter += " AND LOWER(floor_name) = LOWER($2)";
            roomParams.push(String(floorRow.floor_name ?? ""));
          }
        }
      }
    }

    const rooms = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} ${roomFilter} ORDER BY id`,
      roomParams,
    );

    const wardMasters = await pool
      .query(`SELECT * FROM ${quoteIdentifier(TABLE_NAMES.WARD)} ORDER BY id`)
      .catch(() => ({ rows: [] }));

    const bedMasters = await pool
      .query(`SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED)} ORDER BY id`)
      .catch(() => ({ rows: [] }));

    return {
      buildings: buildings.rows,
      floors: floors.rows,
      floorDepartments: floorDepts.rows,
      wardInstances: wardInstances.rows,
      wardMasters: wardMasters.rows,
      rooms: rooms.rows,
      beds: bedMasters.rows,
    };
  }

  if (action === "stats") {
    const bedTableExists = await tableExists(pool, TABLE_NAMES.BED);
    if (!bedTableExists) {
      return {
        totalBeds: 0,
        occupied: 0,
        available: 0,
        reserved: 0,
        maintenance: 0,
        cleaning: 0,
        blocked: 0,
        occupancyPercent: 0,
        departmentWise: [],
        wardWise: [],
      };
    }

    const statusCounts = await pool.query(`
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Occupied') AS occupied,
        COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Available') AS available,
        COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Reserved') AS reserved,
        COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Maintenance') AS maintenance,
        COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Cleaning') AS cleaning,
        COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Blocked') AS blocked
      FROM ${quoteIdentifier(TABLE_NAMES.BED)}
    `);

    const stats = statusCounts.rows[0];
    const total = Number(stats.total) || 0;
    const occupied = Number(stats.occupied) || 0;

    const deptWise = await pool.query(`
      SELECT
        COALESCE(department_name, 'Unassigned') AS department,
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Occupied') AS occupied,
        COUNT(*) FILTER (WHERE COALESCE(status, 'Available') = 'Available') AS available
      FROM ${quoteIdentifier(TABLE_NAMES.BED)}
      GROUP BY department_name
      ORDER BY department_name
    `);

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
         AND (dce.status IS NULL OR dce.status <> 'Completed')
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

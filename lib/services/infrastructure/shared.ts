import type { Pool, PoolClient } from "pg";
import {
  generateFloorName,
  generateRoomName,
  TABLE_NAMES,
} from "@/lib/infrastructure";
import { quoteIdentifier } from "@/lib/master-form-table";
import { ConflictError, NotFoundError } from "@/lib/api/response";

export type DbClient = Pool | PoolClient;

export function generateStructuredBedId(
  buildingName: string,
  floorName: string,
  roomName: string,
  bedIndexInRoom: number,
): string {
  const buildCode =
    (buildingName || "X").replace(/[^a-zA-Z]/g, "").charAt(0).toUpperCase() ||
    "X";
  const floorLower = (floorName || "").toLowerCase();
  let floorPart: string;
  if (
    floorLower.includes("ground") ||
    floorLower === "g" ||
    floorLower === "gf" ||
    floorLower === "0"
  ) {
    floorPart = "G";
  } else {
    const floorDigits = (floorName || "").replace(/[^0-9]/g, "");
    floorPart = floorDigits || "0";
  }
  const roomDigits = (roomName || "").replace(/[^0-9]/g, "");
  const roomPart = roomDigits || "1";
  return `${buildCode}${floorPart}R${roomPart}B${bedIndexInRoom}`;
}

export async function createBuilding(
  pool: DbClient,
  data: {
    code?: string;
    buildingName: string;
    description?: string;
    status?: string;
  },
) {
  const code =
    data.code ||
    data.buildingName
      .replace(/[^a-zA-Z0-9]/g, "")
      .substring(0, 10)
      .toUpperCase();
  const result = await pool.query(
    `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BUILDING)}
       (code, building_name, description, status)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [code, data.buildingName, data.description || "", data.status || "Active"],
  );
  return result.rows[0];
}

export async function createFloor(
  pool: DbClient,
  data: {
    buildingId: number;
    buildingName: string;
    floorNumber: number;
    floorName?: string;
  },
) {
  const name = data.floorName || generateFloorName(data.floorNumber);
  const code = `F${data.floorNumber}`;
  const result = await pool.query(
    `INSERT INTO ${quoteIdentifier(TABLE_NAMES.FLOOR)}
       (code, floor_name, floor_number, building, building_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [code, name, data.floorNumber, data.buildingName, data.buildingId],
  );
  return result.rows[0];
}

export async function createFloorDeptAssignment(
  pool: DbClient,
  data: {
    floorId: number;
    floorName: string;
    buildingId: number;
    buildingName: string;
    departmentId: number;
    departmentName: string;
  },
) {
  const result = await pool.query(
    `INSERT INTO ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)}
       (floor_id, floor_name, building_id, building_name, department_id, department_name)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      data.floorId,
      data.floorName,
      data.buildingId,
      data.buildingName,
      data.departmentId,
      data.departmentName,
    ],
  );
  return result.rows[0];
}

export async function createWardInstance(
  pool: DbClient,
  data: {
    wardType: string;
    floorDeptAssignmentId: number;
    buildingName: string;
    floorName: string;
    departmentName: string;
  },
) {
  const result = await pool.query(
    `INSERT INTO ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)}
       (ward_type, floor_dept_assignment_id, building_name, floor_name, department_name)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      data.wardType,
      data.floorDeptAssignmentId,
      data.buildingName,
      data.floorName,
      data.departmentName,
    ],
  );
  return result.rows[0];
}

export async function createRoom(
  pool: DbClient,
  data: {
    wardInstanceId?: number | null;
    floorNumber: number;
    roomIndex: number;
    roomType?: string;
    roomPurpose?: string;
    capacity?: number;
    rate?: number;
    buildingName: string;
    floorName: string;
    departmentName: string;
    wardName?: string;
    description?: string;
  },
) {
  const roomName =
    data.description || generateRoomName(data.floorNumber, data.roomIndex);
  const code = roomName.replace(/\s+/g, "");
  const result = await pool.query(
    `INSERT INTO ${quoteIdentifier(TABLE_NAMES.ROOM)}
       (code, description, room_type, room_purpose, rate, capacity, status, location,
        ward_instance_id, building_name, floor_name, department_name, ward_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING *`,
    [
      code,
      roomName,
      data.roomType || "",
      data.roomPurpose || "Patient Room",
      data.rate || 0,
      data.capacity || 1,
      "Available",
      "",
      data.wardInstanceId ?? null,
      data.buildingName,
      data.floorName,
      data.departmentName,
      data.wardName ?? null,
    ],
  );
  return result.rows[0];
}

export async function createBed(
  pool: DbClient,
  data: {
    roomId: number;
    bedIndex: number;
    bedType?: string;
    charge?: number;
    buildingName: string;
    floorName: string;
    departmentName: string;
    wardName?: string;
    roomName: string;
    ward?: string;
    description?: string;
  },
) {
  const countRes = await pool.query<{ count: string }>(
    `SELECT COUNT(*) as count FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE room_id = $1`,
    [data.roomId],
  );
  const bedIndexInRoom = parseInt(countRes.rows[0].count, 10) + 1;

  const bedId = generateStructuredBedId(
    data.buildingName,
    data.floorName,
    data.roomName,
    bedIndexInRoom,
  );

  const result = await pool.query(
    `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BED)}
       (code, description, bed_number, bed_id, bed_type, rate, charge, status, ward,
        room_id, building_name, floor_name, department_name, ward_name, room_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     RETURNING *`,
    [
      bedId,
      bedId,
      bedId,
      bedId,
      data.bedType || "Standard",
      data.charge || 0,
      data.charge || 0,
      "Available",
      data.ward || data.wardName || null,
      data.roomId,
      data.buildingName,
      data.floorName,
      data.departmentName,
      data.wardName ?? null,
      data.roomName,
    ],
  );
  return result.rows[0];
}

function checkTransition(from: string, to: string): string | null {
  const graph: Record<string, string[]> = {
    Available: ["Occupied", "Reserved", "Maintenance"],
    Occupied: ["Cleaning"],
    Reserved: ["Occupied", "Available"],
    Cleaning: ["Available"],
    Maintenance: ["Available"],
    Blocked: ["Available", "Maintenance"],
  };
  const allowed = graph[from] ?? [];
  if (!allowed.includes(to)) {
    return `Illegal bed status transition: ${from} → ${to}. Allowed from ${from}: ${allowed.join(", ") || "none"}.`;
  }
  return null;
}

export async function transitionBedStatus(
  pool: DbClient,
  bedId: number,
  newStatus: string,
  performedBy: string,
  reason?: string,
) {
  const bedRes = await pool.query(
    `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE id = $1`,
    [bedId],
  );
  const bed = bedRes.rows[0];
  if (!bed) throw new NotFoundError(`Bed ${bedId} not found.`);
  const oldStatus = String(bed.status || "Available");

  const err = checkTransition(oldStatus, newStatus);
  if (err) throw new ConflictError(err);

  await pool.query(
    `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)} SET status = $1, updated_at = NOW() WHERE id = $2`,
    [newStatus, bedId],
  );

  if (oldStatus === "Occupied" && newStatus !== "Occupied") {
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)} SET patient_id = NULL, patient_name = NULL, updated_at = NOW() WHERE id = $1`,
      [bedId],
    );
  }

  await pool.query(
    `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BED_STATUS_AUDIT)}
       (bed_id, bed_name, old_status, new_status, changed_by_name, reason)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      bedId,
      bed.description || bed.bed_number,
      oldStatus,
      newStatus,
      performedBy,
      reason || null,
    ],
  );

  return bed as Record<string, unknown>;
}

export async function vacateBed(
  pool: DbClient,
  bed: Record<string, unknown>,
  performedBy: string,
  reason?: string,
) {
  await transitionBedStatus(
    pool,
    Number(bed.id),
    "Cleaning",
    performedBy,
    reason,
  );

  await pool.query(
    `INSERT INTO housekeeping_task
       (bed_id, bed_name, room_id, room_name, ward_name, floor_name, building_name, vacated_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8)`,
    [
      bed.id,
      bed.description || bed.bed_number,
      bed.room_id,
      bed.room_name,
      bed.ward_name,
      bed.floor_name,
      bed.building_name,
      performedBy,
    ],
  );
}

export async function createBillingLine(
  pool: DbClient,
  params: {
    patientId: string;
    patientName: string;
    bed: Record<string, unknown>;
    createdBy: string;
  },
) {
  const { patientId, patientName, bed, createdBy } = params;
  await pool.query(
    `INSERT INTO bed_billing_line
       (patient_id, patient_name, bed_id, bed_name, room_id, room_name,
        ward_name, floor_name, building_name, rate_per_day, start_at, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), 'Open', $11)`,
    [
      patientId,
      patientName,
      bed.id,
      bed.description || bed.bed_number,
      bed.room_id,
      bed.room_name,
      bed.ward_name,
      bed.floor_name,
      bed.building_name,
      bed.charge || bed.rate || 0,
      createdBy,
    ],
  );
}

export async function closeBillingLine(
  pool: DbClient,
  bedId: number,
  patientId: string,
  admissionRef?: string,
): Promise<number> {
  const res = await pool.query(
    `SELECT * FROM bed_billing_line WHERE bed_id = $1 AND patient_id = $2 AND status = 'Open' LIMIT 1`,
    [bedId, patientId],
  );
  const line = res.rows[0];
  if (!line) return 0;

  const startAt = new Date(line.start_at);
  const endAt = new Date();
  const msPerDay = 1000 * 60 * 60 * 24;
  const daysCount = Math.max(
    1,
    Math.ceil((endAt.getTime() - startAt.getTime()) / msPerDay),
  );
  const totalAmount = Number(line.rate_per_day) * daysCount;

  await pool.query(
    `UPDATE bed_billing_line
     SET end_at = NOW(), days_count = $1, total_amount = $2, status = 'Closed',
         admission_ref = $3, updated_at = NOW()
     WHERE id = $4`,
    [daysCount, totalAmount, admissionRef || null, line.id],
  );
  return totalAmount;
}

export async function updateRoomStatus(pool: DbClient, roomId: number) {
  if (!roomId) return;

  const bedsResult = await pool.query<{ status: string }>(
    `SELECT status FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE room_id = $1`,
    [roomId],
  );

  const beds = bedsResult.rows;
  if (beds.length === 0) return;

  const total = beds.length;
  const occupied = beds.filter((b) => b.status === "Occupied").length;
  const maintenance = beds.filter(
    (b) => b.status === "Maintenance" || b.status === "Blocked",
  ).length;

  let roomStatus: string;
  if (maintenance === total) {
    roomStatus = "Maintenance";
  } else if (occupied === 0) {
    roomStatus = "Available";
  } else if (occupied >= total) {
    roomStatus = "Full";
  } else {
    roomStatus = "Partially Occupied";
  }

  await pool.query(
    `UPDATE ${quoteIdentifier(TABLE_NAMES.ROOM)} SET status = $2, updated_at = NOW() WHERE id = $1`,
    [roomId, roomStatus],
  );
}

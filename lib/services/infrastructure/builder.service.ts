import type { Pool } from "pg";
import { withTransaction } from "@/lib/db";
import { generateRoomName, TABLE_NAMES } from "@/lib/infrastructure";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/api/response";
import {
  createBed,
  createBuilding,
  createFloor,
  createFloorDeptAssignment,
  createRoom,
  createWardInstance,
  generateStructuredBedId,
  updateRoomStatus,
} from "@/lib/services/infrastructure/shared";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function handleBuilderAction(pool: Pool, action: string, body: any) {
  if (action === "generate") {
    const config = body.config;
    if (!config) throw new ValidationError("Generator config is required.");

    const results = {
      buildings: 0,
      floors: 0,
      departments: 0,
      wards: 0,
      rooms: 0,
      beds: 0,
    };

    const buildingCount = Number(config.buildingCount) || 1;
    const floorsPerBuilding = Number(config.floorsPerBuilding) || 1;
    const departmentsPerFloor = Number(config.departmentsPerFloor) || 1;
    const wardsPerDepartment = Number(config.wardsPerDepartment) || 1;
    const roomsPerWard = Number(config.roomsPerWard) || 1;
    const bedsPerRoom = Number(config.bedsPerRoom) || 1;
    const selectedDepartments: string[] = config.selectedDepartments ?? [];
    const selectedWardTypes: string[] = config.selectedWardTypes ?? [];
    const roomType = config.roomType ?? "";
    const roomPurpose = config.roomPurpose ?? "Patient Room";
    const bedType = config.bedType ?? "Standard";

    await withTransaction(pool, async (client) => {
      for (let b = 0; b < buildingCount; b++) {
        const building = await createBuilding(client, {
          buildingName: `Building ${String.fromCharCode(65 + b)}`,
          description: `Auto-generated Building ${String.fromCharCode(65 + b)}`,
        });
        results.buildings++;

        for (let f = 0; f < floorsPerBuilding; f++) {
          const floor = await createFloor(client, {
            buildingId: Number(building.id),
            buildingName: building.building_name,
            floorNumber: f,
          });
          results.floors++;

          const deptCount = Math.min(
            departmentsPerFloor,
            selectedDepartments.length || departmentsPerFloor,
          );

          for (let d = 0; d < deptCount; d++) {
            const deptName =
              selectedDepartments[d] || `Department ${d + 1}`;
            const assignment = await createFloorDeptAssignment(client, {
              floorId: Number(floor.id),
              floorName: floor.floor_name,
              buildingId: Number(building.id),
              buildingName: building.building_name,
              departmentId: d + 1,
              departmentName: deptName,
            });
            results.departments++;

            const wardCount = Math.min(
              wardsPerDepartment,
              selectedWardTypes.length || wardsPerDepartment,
            );

            for (let w = 0; w < wardCount; w++) {
              const wardType = selectedWardTypes[w] || `Ward ${w + 1}`;
              const wardInstance = await createWardInstance(client, {
                wardType,
                floorDeptAssignmentId: Number(assignment.id),
                buildingName: building.building_name,
                floorName: floor.floor_name,
                departmentName: deptName,
              });
              results.wards++;

              for (let r = 0; r < roomsPerWard; r++) {
                const room = await createRoom(client, {
                  wardInstanceId: Number(wardInstance.id),
                  floorNumber: f,
                  roomIndex:
                    d * wardsPerDepartment * roomsPerWard + w * roomsPerWard + r,
                  roomType,
                  roomPurpose,
                  capacity: bedsPerRoom,
                  rate: 0,
                  buildingName: building.building_name,
                  floorName: floor.floor_name,
                  departmentName: deptName,
                  wardName: wardType,
                });
                results.rooms++;

                for (let bed = 0; bed < bedsPerRoom; bed++) {
                  await createBed(client, {
                    roomId: Number(room.id),
                    bedIndex: bed,
                    bedType,
                    charge: 0,
                    buildingName: building.building_name,
                    floorName: floor.floor_name,
                    departmentName: deptName,
                    wardName: wardType,
                    roomName: room.description || generateRoomName(f, r),
                    ward: wardType,
                  });
                  results.beds++;
                }
              }
            }
          }
        }
      }
    });

    return { status: 201, data: { success: true, results } };
  }

  if (action === "wizardGenerate") {
    const buildings = body.buildings;
    if (!Array.isArray(buildings) || buildings.length === 0) {
      throw new ValidationError(
        "At least one building is required in wizard configuration.",
      );
    }

    const results = {
      buildings: 0,
      floors: 0,
      departments: 0,
      wards: 0,
      rooms: 0,
      beds: 0,
    };

    await withTransaction(pool, async (client) => {
      await client.query(`DELETE FROM ${quoteIdentifier(TABLE_NAMES.BED)}`);
      await client.query(`DELETE FROM ${quoteIdentifier(TABLE_NAMES.ROOM)}`);
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)}`,
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)}`,
      );
      await client.query(`DELETE FROM ${quoteIdentifier(TABLE_NAMES.FLOOR)}`);
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.BUILDING)}`,
      );

      for (let bIndex = 0; bIndex < buildings.length; bIndex++) {
        const bConfig = buildings[bIndex];
        const bName = String(
          bConfig.name || `Building ${String.fromCharCode(65 + bIndex)}`,
        ).trim();
        const bCode = String(
          bConfig.code || `BLD-${String.fromCharCode(65 + bIndex)}`,
        ).trim();
        const bDesc = String(bConfig.description || `Hospital ${bName}`).trim();

        const building = await createBuilding(client, {
          buildingName: bName,
          code: bCode,
          description: bDesc,
        });
        results.buildings++;

        const floors = Array.isArray(bConfig.floors) ? bConfig.floors : [];
        for (let fIndex = 0; fIndex < floors.length; fIndex++) {
          const fConfig = floors[fIndex];
          const fName = String(
            fConfig.floorName ||
              (fIndex === 0 ? "Ground Floor" : `Floor ${fIndex}`),
          ).trim();
          const fNum =
            typeof fConfig.floorNumber === "number"
              ? fConfig.floorNumber
              : fIndex;

          const floor = await createFloor(client, {
            buildingId: Number(building.id),
            buildingName: building.building_name,
            floorNumber: fNum,
            floorName: fName,
          });
          results.floors++;

          const departments = Array.isArray(fConfig.departments)
            ? fConfig.departments
            : [];
          for (let dIndex = 0; dIndex < departments.length; dIndex++) {
            const dConfig = departments[dIndex];
            const dName = String(
              dConfig.departmentName || `Department ${dIndex + 1}`,
            ).trim();

            const assignment = await createFloorDeptAssignment(client, {
              floorId: Number(floor.id),
              floorName: floor.floor_name,
              buildingId: Number(building.id),
              buildingName: building.building_name,
              departmentId: dIndex + 1,
              departmentName: dName,
            });
            results.departments++;

            const wardInstanceMap = new Map<string, Record<string, unknown>>();
            const rooms = Array.isArray(dConfig.rooms) ? dConfig.rooms : [];
            for (let rIndex = 0; rIndex < rooms.length; rIndex++) {
              const rConfig = rooms[rIndex];
              const rName = String(rConfig.name || `Room ${rIndex + 1}`).trim();
              const rType = String(rConfig.type || "Standard").trim();
              const rPurpose = String(
                rConfig.purpose || "Patient Room",
              ).trim();
              const capacity = Number(rConfig.capacity) || 1;
              const rate = Number(rConfig.rate) || 0;
              const bedCount = Number(rConfig.bedCount) || 0;
              const bedType = String(rConfig.bedType || "Standard").trim();
              const wardType = rConfig.wardType
                ? String(rConfig.wardType).trim()
                : undefined;

              let wardInstanceId: number | undefined;
              let wardNameStr: string | undefined;

              if (wardType) {
                if (!wardInstanceMap.has(wardType)) {
                  const newWardInst = await createWardInstance(client, {
                    wardType,
                    floorDeptAssignmentId: Number(assignment.id),
                    buildingName: building.building_name,
                    floorName: floor.floor_name,
                    departmentName: dName,
                  });
                  wardInstanceMap.set(wardType, newWardInst);
                  results.wards++;
                }
                const inst = wardInstanceMap.get(wardType);
                if (inst) {
                  wardInstanceId = Number(inst.id);
                  wardNameStr = wardType;
                }
              }

              const room = await createRoom(client, {
                wardInstanceId,
                floorNumber: fNum,
                roomIndex: rIndex,
                roomType: rType,
                roomPurpose: rPurpose,
                capacity,
                rate,
                buildingName: building.building_name,
                floorName: floor.floor_name,
                departmentName: dName,
                wardName: wardNameStr,
                description: rName,
              });
              results.rooms++;

              if (Array.isArray(rConfig.beds) && rConfig.beds.length > 0) {
                for (let bedIdx = 0; bedIdx < rConfig.beds.length; bedIdx++) {
                  const bedConf = rConfig.beds[bedIdx];
                  await createBed(client, {
                    roomId: Number(room.id),
                    bedIndex: bedIdx,
                    bedType: bedConf.bedType || bedType,
                    charge: Number(bedConf.charge) || 0,
                    buildingName: building.building_name,
                    floorName: floor.floor_name,
                    departmentName: dName,
                    wardName: wardNameStr,
                    roomName: rName,
                    ward: wardNameStr,
                    description: bedConf.bedNumber || bedConf.description,
                  });
                  results.beds++;
                }
              } else if (bedCount > 0) {
                for (let bedIdx = 0; bedIdx < bedCount; bedIdx++) {
                  await createBed(client, {
                    roomId: Number(room.id),
                    bedIndex: bedIdx,
                    bedType,
                    charge: 0,
                    buildingName: building.building_name,
                    floorName: floor.floor_name,
                    departmentName: dName,
                    wardName: wardNameStr,
                    roomName: rName,
                    ward: wardNameStr,
                  });
                  results.beds++;
                }
              }
            }
          }
        }
      }
    });

    return { status: 201, data: { success: true, results } };
  }

  if (action === "migrateBedIds") {
    const allBeds = await pool.query(
      `SELECT id, room_id, building_name, floor_name, room_name
       FROM ${quoteIdentifier(TABLE_NAMES.BED)}
       ORDER BY room_id ASC, id ASC`,
    );

    const roomGroups = new Map<
      string,
      Array<{
        id: number;
        building_name: string;
        floor_name: string;
        room_name: string;
      }>
    >();
    for (const row of allBeds.rows) {
      const key = String(row.room_id ?? "no_room");
      if (!roomGroups.has(key)) roomGroups.set(key, []);
      roomGroups.get(key)!.push({
        id: Number(row.id),
        building_name: String(row.building_name ?? ""),
        floor_name: String(row.floor_name ?? ""),
        room_name: String(row.room_name ?? ""),
      });
    }

    let updated = 0;
    for (const beds of roomGroups.values()) {
      for (let i = 0; i < beds.length; i++) {
        const b = beds[i];
        const newBedId = generateStructuredBedId(
          b.building_name,
          b.floor_name,
          b.room_name,
          i + 1,
        );
        await pool.query(
          `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)}
           SET code = $1, description = $1, bed_number = $1, bed_id = $1, updated_at = NOW()
           WHERE id = $2`,
          [newBedId, b.id],
        );
        updated++;
      }
    }

    return { status: 200, data: { success: true, updated } };
  }

  if (action === "updateBuilding") {
    const { id, buildingName, code, description, status } = body;
    if (!id) throw new ValidationError("id required");
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAMES.BUILDING)}
       SET building_name=$2, code=$3, description=$4, status=$5, updated_at=NOW()
       WHERE id=$1`,
      [id, buildingName, code, description, status],
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "deleteBuilding") {
    const { id } = body;
    if (!id) throw new ValidationError("id required");
    await withTransaction(pool, async (client) => {
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE building_name = (SELECT building_name FROM ${quoteIdentifier(TABLE_NAMES.BUILDING)} WHERE id=$1)`,
        [id],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} WHERE building_name = (SELECT building_name FROM ${quoteIdentifier(TABLE_NAMES.BUILDING)} WHERE id=$1)`,
        [id],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)} WHERE building_name = (SELECT building_name FROM ${quoteIdentifier(TABLE_NAMES.BUILDING)} WHERE id=$1)`,
        [id],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)} WHERE building_id=$1`,
        [id],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.FLOOR)} WHERE building_id=$1`,
        [id],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.BUILDING)} WHERE id=$1`,
        [id],
      );
    });
    return { status: 200, data: { success: true } };
  }

  if (action === "duplicateBuilding") {
    const { id } = body;
    if (!id) throw new ValidationError("id required");
    const orig = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BUILDING)} WHERE id=$1`,
      [id],
    );
    const b = orig.rows[0];
    if (!b) throw new NotFoundError("Building not found");
    const newName = `${b.building_name} (Copy)`;
    const newCode = `${String(b.code ?? "").substring(0, 8)}CPY`;
    const newBuilding = await createBuilding(pool, {
      buildingName: newName,
      code: newCode,
      description: String(b.description ?? ""),
      status: String(b.status ?? "Active"),
    });
    return { status: 200, data: { success: true, building: newBuilding } };
  }

  if (action === "generateFloors") {
    const { buildingId, floorCount } = body;
    if (!buildingId || !floorCount) {
      throw new ValidationError("buildingId and floorCount required");
    }
    const bRes = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BUILDING)} WHERE id=$1`,
      [buildingId],
    );
    const building = bRes.rows[0];
    if (!building) throw new NotFoundError("Building not found");
    const created = [];
    for (let i = 0; i < Number(floorCount); i++) {
      const f = await createFloor(pool, {
        buildingId: Number(buildingId),
        buildingName: String(building.building_name),
        floorNumber: i,
      });
      created.push(f);
    }
    return { status: 200, data: { success: true, floors: created } };
  }

  if (action === "updateFloor") {
    const { id, floorName, floorNumber } = body;
    if (!id) throw new ValidationError("id required");
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAMES.FLOOR)} SET floor_name=$2, floor_number=$3, updated_at=NOW() WHERE id=$1`,
      [id, floorName, floorNumber],
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "deleteFloor") {
    const { id } = body;
    if (!id) throw new ValidationError("id required");
    const fRes = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.FLOOR)} WHERE id=$1`,
      [id],
    );
    const floor = fRes.rows[0];
    if (!floor) throw new NotFoundError("Floor not found");
    const floorName = String(floor.floor_name);
    await withTransaction(pool, async (client) => {
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE floor_name=$1`,
        [floorName],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} WHERE floor_name=$1`,
        [floorName],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)} WHERE floor_name=$1`,
        [floorName],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)} WHERE floor_id=$1`,
        [id],
      );
      await client.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.FLOOR)} WHERE id=$1`,
        [id],
      );
    });
    return { status: 200, data: { success: true } };
  }

  if (action === "assignDepartment") {
    const {
      floorId,
      floorName,
      buildingId,
      buildingName,
      departmentId,
      departmentName,
    } = body;
    if (!floorId || !departmentName) {
      throw new ValidationError("floorId and departmentName required");
    }
    const existing = await pool.query(
      `SELECT id FROM ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)} WHERE floor_id=$1 AND department_name=$2`,
      [floorId, departmentName],
    );
    if (existing.rows.length > 0) {
      throw new ConflictError("Department already assigned to this floor");
    }
    const assignment = await createFloorDeptAssignment(pool, {
      floorId: Number(floorId),
      floorName,
      buildingId: Number(buildingId),
      buildingName,
      departmentId: Number(departmentId) || 0,
      departmentName,
    });
    return { status: 200, data: { success: true, assignment } };
  }

  if (action === "removeDepartment") {
    const { floorDeptId } = body;
    if (!floorDeptId) throw new ValidationError("floorDeptId required");
    const fdRes = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)} WHERE id=$1`,
      [floorDeptId],
    );
    const fd = fdRes.rows[0];
    if (fd) {
      await pool.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE floor_name=$1 AND department_name=$2`,
        [fd.floor_name, fd.department_name],
      );
      await pool.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} WHERE floor_name=$1 AND department_name=$2`,
        [fd.floor_name, fd.department_name],
      );
      await pool.query(
        `DELETE FROM ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)} WHERE floor_dept_assignment_id=$1`,
        [floorDeptId],
      );
    }
    await pool.query(
      `DELETE FROM ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)} WHERE id=$1`,
      [floorDeptId],
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "generateWards") {
    const { floorDeptId, wardTypes } = body;
    if (!floorDeptId || !Array.isArray(wardTypes) || wardTypes.length === 0) {
      throw new ValidationError("floorDeptId and wardTypes[] required");
    }
    const fdRes = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.FLOOR_DEPT)} WHERE id=$1`,
      [floorDeptId],
    );
    const fd = fdRes.rows[0];
    if (!fd) throw new NotFoundError("Floor-department assignment not found");
    const created = [];
    for (const wt of wardTypes as string[]) {
      const w = await createWardInstance(pool, {
        wardType: wt,
        floorDeptAssignmentId: Number(floorDeptId),
        buildingName: String(fd.building_name),
        floorName: String(fd.floor_name),
        departmentName: String(fd.department_name),
      });
      created.push(w);
    }
    return { status: 200, data: { success: true, wards: created } };
  }

  if (action === "updateWard") {
    const { id, wardType, status } = body;
    if (!id) throw new ValidationError("id required");
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)} SET ward_type=$2, status=$3, updated_at=NOW() WHERE id=$1`,
      [id, wardType, status],
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "removeWard") {
    const { id } = body;
    if (!id) throw new ValidationError("id required");
    await pool.query(
      `DELETE FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE room_id IN (SELECT id FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} WHERE ward_instance_id=$1)`,
      [id],
    );
    await pool.query(
      `DELETE FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} WHERE ward_instance_id=$1`,
      [id],
    );
    await pool.query(
      `DELETE FROM ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)} WHERE id=$1`,
      [id],
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "generateRooms") {
    const { wardId, roomCount, roomType, roomPurpose, capacity, rate } = body;
    if (!wardId || !roomCount) {
      throw new ValidationError("wardId and roomCount required");
    }
    const wRes = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.WARD_INSTANCE)} WHERE id=$1`,
      [wardId],
    );
    const ward = wRes.rows[0];
    if (!ward) throw new NotFoundError("Ward not found");
    const existingRooms = await pool.query(
      `SELECT COUNT(*) AS cnt FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} WHERE ward_instance_id=$1`,
      [wardId],
    );
    const startIndex = Number(existingRooms.rows[0]?.cnt ?? 0);
    const created = [];
    for (let i = 0; i < Number(roomCount); i++) {
      const r = await createRoom(pool, {
        wardInstanceId: Number(wardId),
        floorNumber: 0,
        roomIndex: startIndex + i,
        roomType: roomType || "",
        roomPurpose: roomPurpose || "Patient Room",
        capacity: Number(capacity) || 1,
        rate: Number(rate) || 0,
        buildingName: String(ward.building_name),
        floorName: String(ward.floor_name),
        departmentName: String(ward.department_name),
        wardName: String(ward.ward_type),
      });
      created.push(r);
    }
    return { status: 200, data: { success: true, rooms: created } };
  }

  if (action === "updateRoom") {
    const { id, description, roomType, roomPurpose, capacity, rate, status } =
      body;
    if (!id) throw new ValidationError("id required");
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAMES.ROOM)}
       SET description=$2, room_type=$3, room_purpose=$4, capacity=$5, rate=$6, status=$7, updated_at=NOW()
       WHERE id=$1`,
      [id, description, roomType, roomPurpose, capacity, rate, status],
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "deleteRoom") {
    const { id } = body;
    if (!id) throw new ValidationError("id required");
    await pool.query(
      `DELETE FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE room_id=$1`,
      [id],
    );
    await pool.query(
      `DELETE FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} WHERE id=$1`,
      [id],
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "generateBeds") {
    const { roomId, bedCount, bedType, charge } = body;
    if (!roomId || !bedCount) {
      throw new ValidationError("roomId and bedCount required");
    }
    const rRes = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.ROOM)} WHERE id=$1`,
      [roomId],
    );
    const room = rRes.rows[0];
    if (!room) throw new NotFoundError("Room not found");
    const existingBeds = await pool.query(
      `SELECT COUNT(*) AS cnt FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE room_id=$1`,
      [roomId],
    );
    const startIndex = Number(existingBeds.rows[0]?.cnt ?? 0);
    const created = [];
    for (let i = 0; i < Number(bedCount); i++) {
      const b = await createBed(pool, {
        roomId: Number(roomId),
        bedIndex: startIndex + i,
        bedType: bedType || "Standard",
        charge: Number(charge) || 0,
        buildingName: String(room.building_name),
        floorName: String(room.floor_name),
        departmentName: String(room.department_name),
        wardName: String(room.ward_name),
        roomName: String(room.description || room.code),
        ward: String(room.ward_name),
      });
      created.push(b);
    }
    return { status: 200, data: { success: true, beds: created } };
  }

  if (action === "updateBed") {
    const { id, bedNumber, bedType, charge, status, description } = body;
    if (!id) throw new ValidationError("id required");
    const oldBedRes = await pool.query(
      `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE id=$1`,
      [id],
    );
    const oldBed = oldBedRes.rows[0];
    if (!oldBed) throw new NotFoundError("Bed not found");
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)}
       SET bed_number=$2, bed_type=$3, charge=$4, rate=$4, status=$5, description=$6, updated_at=NOW()
       WHERE id=$1`,
      [id, bedNumber, bedType, charge, status, description],
    );
    if (oldBed.room_id) await updateRoomStatus(pool, Number(oldBed.room_id));
    return { status: 200, data: { success: true } };
  }

  if (action === "deleteBed") {
    const { id } = body;
    if (!id) throw new ValidationError("id required");
    const bedRes = await pool.query(
      `SELECT room_id FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE id=$1`,
      [id],
    );
    const bed = bedRes.rows[0];
    await pool.query(
      `DELETE FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE id=$1`,
      [id],
    );
    if (bed?.room_id) await updateRoomStatus(pool, Number(bed.room_id));
    return { status: 200, data: { success: true } };
  }

  return null;
}

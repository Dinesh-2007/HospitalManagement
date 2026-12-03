import type { Pool } from "pg";
import { withTransaction } from "@/lib/db";
import { tableExists } from "@/lib/db/helpers";
import { TABLE_NAMES } from "@/lib/infrastructure";
import { quoteIdentifier } from "@/lib/master-form-table";
import { getDateCompactInTimezone, getHospitalTimezone } from "@/lib/timezone";
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/api/response";
import {
  closeBillingLine,
  createBillingLine,
  transitionBedStatus,
  updateRoomStatus,
  vacateBed,
} from "@/lib/services/infrastructure/shared";

export async function handleOperationsAction(
  pool: Pool,
  hname: string,
  action: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any,
  performedBy: string,
) {
  if (action === "allocate") {
    const { bedId, patientId, patientName, tokenNumber, consultationId } = body;
    if (!bedId || !patientId || !patientName) {
      throw new ValidationError(
        "bedId, patientId, and patientName are required.",
      );
    }

    return withTransaction(pool, async (client) => {
      const patientCheck = await client.query<{
        patient_id: string;
        patient_name: string;
        first_name?: string | null;
        last_name?: string | null;
      }>(
        `SELECT patient_id, patient_name, first_name, last_name FROM patient_registration WHERE patient_id = $1 LIMIT 1`,
        [patientId],
      );
      if ((patientCheck.rowCount ?? 0) === 0) {
        throw new AppError(
          `Patient ID "${patientId}" not found in patient records. Please register the patient first or use the patient search to select a valid patient.`,
          422,
        );
      }
      const pRow = patientCheck.rows[0];
      const validatedName =
        String(pRow.patient_name ?? "").trim() ||
        `${pRow.first_name ?? ""} ${pRow.last_name ?? ""}`.trim() ||
        String(patientName);

      const dupCheck = await client.query(
        `SELECT id, description, room_name, ward_name, floor_name
         FROM ${quoteIdentifier(TABLE_NAMES.BED)}
         WHERE patient_id = $1 AND status IN ('Occupied', 'Reserved') LIMIT 1`,
        [patientId],
      );
      if ((dupCheck.rowCount ?? 0) > 0) {
        const dup = dupCheck.rows[0];
        throw new ConflictError(
          `Patient ${validatedName} (${patientId}) already has an active bed allocation: ${String(dup.description || "")} in ${String(dup.room_name || "")} / ${String(dup.ward_name || "")} / ${String(dup.floor_name || "")}. Use Bed Transfer instead.`,
        );
      }

      const bed = await transitionBedStatus(
        client,
        Number(bedId),
        "Occupied",
        performedBy,
        `Allocated to patient ${validatedName} (${patientId})`,
      );

      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)} SET patient_id = $2, patient_name = $3, updated_at = NOW() WHERE id = $1`,
        [bedId, patientId, validatedName],
      );

      await client.query(
        `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
           (bed_id, patient_id, patient_name, building_name, floor_name, department_name,
            ward_name, room_name, bed_name, allocated_by_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          bedId,
          patientId,
          validatedName,
          bed.building_name,
          bed.floor_name,
          bed.department_name,
          bed.ward_name,
          bed.room_name,
          bed.description || bed.bed_number,
          performedBy,
        ],
      );

      await createBillingLine(client, {
        patientId,
        patientName: validatedName,
        bed,
        createdBy: performedBy,
      });

      await updateRoomStatus(client, Number(bed.room_id));

      if (await tableExists(client, "doctor_consultation_entry")) {
        const bedRef = String(
          bed.description || bed.bed_number || `Bed ${bedId}`,
        );
        if (consultationId) {
          await client.query(
            `UPDATE doctor_consultation_entry SET rno = $1 WHERE id = $2`,
            [bedRef, consultationId],
          );
        } else if (tokenNumber) {
          await client.query(
            `UPDATE doctor_consultation_entry SET rno = $1 WHERE token_number::text = $2::text`,
            [bedRef, tokenNumber],
          );
        } else {
          await client.query(
            `UPDATE doctor_consultation_entry
             SET rno = $1
             WHERE id IN (
               SELECT dce.id
               FROM doctor_consultation_entry dce
               LEFT JOIN appointments appt ON appt.id::text = dce.token_number::text
               WHERE (appt.patient_id = $2 OR dce.token_number::text = $2::text OR dce.patient_details LIKE $3)
                 AND (dce.rno IS NULL OR dce.rno = '')
               ORDER BY dce.id DESC
               LIMIT 1
             )`,
            [bedRef, patientId, `%${validatedName}%`],
          );
        }
      }

      return { status: 200, data: { success: true, patientName: validatedName } };
    });
  }

  if (action === "transfer") {
    const { patientId, patientName, oldBedId, newBedId, reason } = body;
    if (!patientId || !oldBedId || !newBedId) {
      throw new ValidationError(
        "patientId, oldBedId, and newBedId are required.",
      );
    }

    return withTransaction(pool, async (client) => {
      const oldBedResult = await client.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE id = $1`,
        [oldBedId],
      );
      const oldBed = oldBedResult.rows[0];
      if (!oldBed) throw new NotFoundError("Old bed not found.");

      const newBedResult = await client.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE id = $1`,
        [newBedId],
      );
      const newBed = newBedResult.rows[0];
      if (!newBed) throw new NotFoundError("New bed not found.");
      if (!["Available", "Reserved"].includes(newBed.status || "Available")) {
        throw new ConflictError(
          `New bed is ${String(newBed.status)} and cannot be occupied.`,
        );
      }

      await vacateBed(
        client,
        oldBed,
        performedBy,
        `Transfer out: patient ${patientName}`,
      );
      await closeBillingLine(client, Number(oldBedId), String(patientId));

      await transitionBedStatus(
        client,
        Number(newBedId),
        "Occupied",
        performedBy,
        `Transfer in: patient ${patientName}`,
      );
      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)} SET patient_id = $2, patient_name = $3, updated_at = NOW() WHERE id = $1`,
        [newBedId, patientId, patientName],
      );

      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
         SET status = 'Transferred', discharged_at = NOW(), updated_at = NOW()
         WHERE bed_id = $1 AND patient_id = $2 AND status = 'Active'`,
        [oldBedId, patientId],
      );

      await client.query(
        `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
           (bed_id, patient_id, patient_name, building_name, floor_name, department_name,
            ward_name, room_name, bed_name, allocated_by_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          newBedId,
          patientId,
          patientName,
          newBed.building_name,
          newBed.floor_name,
          newBed.department_name,
          newBed.ward_name,
          newBed.room_name,
          newBed.description || newBed.bed_number,
          performedBy,
        ],
      );

      await client.query(
        `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BED_TRANSFER_HISTORY)}
           (patient_id, patient_name, old_bed_id, old_bed_name, old_room_name, old_ward_name,
            old_floor_name, old_building_name, new_bed_id, new_bed_name, new_room_name,
            new_ward_name, new_floor_name, new_building_name, transferred_by_name, reason, event_type)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Transfer')`,
        [
          patientId,
          patientName,
          oldBedId,
          oldBed.description || oldBed.bed_number,
          oldBed.room_name,
          oldBed.ward_name,
          oldBed.floor_name,
          oldBed.building_name,
          newBedId,
          newBed.description || newBed.bed_number,
          newBed.room_name,
          newBed.ward_name,
          newBed.floor_name,
          newBed.building_name,
          performedBy,
          reason || null,
        ],
      );

      await createBillingLine(client, {
        patientId: String(patientId),
        patientName: String(patientName),
        bed: newBed,
        createdBy: performedBy,
      });

      if (oldBed.room_id) await updateRoomStatus(client, Number(oldBed.room_id));
      if (newBed.room_id) await updateRoomStatus(client, Number(newBed.room_id));

      if (await tableExists(client, "doctor_consultation_entry")) {
        const bedRef = newBed.description || newBed.bed_number || `Bed ${newBedId}`;
        await client.query(
          `UPDATE doctor_consultation_entry
           SET rno = $1
           WHERE id IN (
             SELECT dce.id
             FROM doctor_consultation_entry dce
             LEFT JOIN appointments appt ON appt.id::text = dce.token_number::text
             WHERE (appt.patient_id = $2 OR dce.token_number::text = $2::text OR dce.patient_details LIKE $3)
               AND dce.rno = $4
             ORDER BY dce.id DESC
             LIMIT 1
           )`,
          [
            bedRef,
            patientId,
            `%${patientName}%`,
            oldBed.description || oldBed.bed_number || `Bed ${oldBedId}`,
          ],
        );
      }

      return { status: 200, data: { success: true } };
    });
  }

  if (action === "deallocate") {
    const { bedId } = body;
    if (!bedId) throw new ValidationError("bedId is required.");

    return withTransaction(pool, async (client) => {
      const bedResult = await client.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE id = $1`,
        [bedId],
      );
      const bed = bedResult.rows[0];
      if (!bed) throw new NotFoundError("Bed not found.");

      const patientId = bed.patient_id;

      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)}
         SET status = 'Available', patient_id = NULL, patient_name = NULL, updated_at = NOW()
         WHERE id = $1`,
        [bedId],
      );

      if (patientId) {
        await closeBillingLine(client, Number(bedId), String(patientId));
      }

      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
         SET status = 'Discharged', discharged_at = NOW(), updated_at = NOW()
         WHERE bed_id = $1 AND status = 'Active'`,
        [bedId],
      );

      if (
        patientId &&
        (await tableExists(client, "doctor_consultation_entry"))
      ) {
        await client.query(
          `UPDATE doctor_consultation_entry
           SET rno = NULL
           WHERE id IN (
             SELECT dce.id
             FROM doctor_consultation_entry dce
             LEFT JOIN appointments appt ON appt.id::text = dce.token_number::text
             WHERE (appt.patient_id = $1 OR dce.token_number::text = $1::text)
               AND dce.rno = $2
             ORDER BY dce.id DESC
             LIMIT 1
           )`,
          [patientId, bed.description || bed.bed_number || `Bed ${bedId}`],
        );
      }

      if (bed.room_id) await updateRoomStatus(client, Number(bed.room_id));

      return { status: 200, data: { success: true } };
    });
  }

  if (action === "resetCleaning") {
    await pool.query(
      `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)}
       SET status = 'Available', patient_id = NULL, patient_name = NULL, updated_at = NOW()
       WHERE status = 'Cleaning'
         AND (patient_id IS NULL OR patient_id = '')`,
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "updateBedStatus") {
    const { bedId, newStatus, changedByName, changedByRole, reason } = body;
    if (!bedId || !newStatus) {
      throw new ValidationError("bedId and newStatus are required.");
    }

    return withTransaction(pool, async (client) => {
      const bedResult = await client.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE id = $1`,
        [bedId],
      );
      const bed = bedResult.rows[0];
      if (!bed) throw new NotFoundError("Bed not found.");

      const oldStatus = bed.status || "Available";
      const clearPatient =
        oldStatus === "Occupied" && newStatus !== "Occupied";
      if (clearPatient) {
        await client.query(
          `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)}
           SET status = $2, patient_id = NULL, patient_name = NULL, updated_at = NOW()
           WHERE id = $1`,
          [bedId, newStatus],
        );
        await client.query(
          `UPDATE ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
           SET status = 'Discharged', discharged_at = NOW(), updated_at = NOW()
           WHERE bed_id = $1 AND status = 'Active'`,
          [bedId],
        );
      } else {
        await client.query(
          `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)} SET status = $2, updated_at = NOW() WHERE id = $1`,
          [bedId, newStatus],
        );
      }

      await client.query(
        `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BED_STATUS_AUDIT)}
           (bed_id, bed_name, old_status, new_status, changed_by_name, changed_by_role, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          bedId,
          bed.description || bed.bed_number,
          oldStatus,
          newStatus,
          changedByName || null,
          changedByRole || null,
          reason || null,
        ],
      );

      if (bed.room_id) await updateRoomStatus(client, Number(bed.room_id));
      return { status: 200, data: { success: true } };
    });
  }

  if (action === "discharge") {
    const { patientId, dischargeReason, dischargeNotes } = body;
    if (!patientId || !dischargeReason) {
      throw new ValidationError(
        "patientId and dischargeReason are required.",
      );
    }

    const tz = await getHospitalTimezone(hname);

    return withTransaction(pool, async (client) => {
      const bedRes = await client.query(
        `SELECT * FROM ${quoteIdentifier(TABLE_NAMES.BED)} WHERE patient_id = $1 AND status = 'Occupied' LIMIT 1`,
        [patientId],
      );
      const bed = bedRes.rows[0];
      if (!bed) {
        throw new NotFoundError("No occupied bed found for this patient.");
      }

      await vacateBed(
        client,
        bed,
        performedBy,
        `Discharge: ${dischargeReason}`,
      );

      const bedAmount = await closeBillingLine(
        client,
        Number(bed.id),
        String(patientId),
      );

      const closedLinesRes = await client.query<{
        id: number;
        bed_name: string | null;
        room_name: string | null;
        ward_name: string | null;
        rate_per_day: string | number;
        start_at: string;
        end_at: string | null;
        days_count: number | null;
        total_amount: string | number | null;
      }>(
        `SELECT id, bed_name, room_name, ward_name, rate_per_day, start_at, end_at, days_count, total_amount
         FROM bed_billing_line
         WHERE patient_id = $1 AND status = 'Closed' AND admission_ref IS NULL
         ORDER BY start_at ASC`,
        [patientId],
      );
      const billingLines = closedLinesRes.rows.map((line) => ({
        id: line.id,
        bedName: line.bed_name,
        roomName: line.room_name,
        wardName: line.ward_name,
        ratePerDay: Number(line.rate_per_day ?? 0),
        startAt: line.start_at,
        endAt: line.end_at,
        daysCount: Number(line.days_count ?? 1),
        totalAmount: Number(line.total_amount ?? 0),
      }));
      const grandTotal =
        Math.round(
          (billingLines.reduce((acc, l) => acc + l.totalAmount, 0) +
            Number.EPSILON) *
            100,
        ) / 100;

      // Resolve patient phone from registration or appointments for complete invoice records
      let patientPhone: string | null = null;
      if (await tableExists(client, "patient_registration")) {
        const prRes = await client.query<{ phone?: string | null; mobile?: string | null }>(
          `SELECT * FROM patient_registration WHERE patient_id = $1 LIMIT 1`,
          [patientId],
        );
        const pr = prRes.rows[0] as Record<string, unknown> | undefined;
        patientPhone =
          String(
            pr?.phone ?? pr?.phone_number ?? pr?.mobile ?? pr?.contact_number ?? "",
          ).trim() || null;
      }
      if (!patientPhone && (await tableExists(client, "appointments"))) {
        const apptRes = await client.query<{ patient_phone: string | null }>(
          `SELECT patient_phone FROM appointments
           WHERE patient_id = $1 AND patient_phone IS NOT NULL AND patient_phone <> ''
           ORDER BY created_at DESC LIMIT 1`,
          [patientId],
        );
        patientPhone = apptRes.rows[0]?.patient_phone || null;
      }

      const today = getDateCompactInTimezone(tz.timezone);
      const seqRes = await client.query<{ seq: string }>(
        `SELECT nextval('billing_invoice_seq') AS seq`,
      );
      const invSeq = Number(seqRes.rows[0]?.seq) || 1;
      const invoiceNumber = `INV-IP-${today}-${String(invSeq).padStart(4, "0")}`;

      await client.query(
        `INSERT INTO billing_invoice
           (invoice_number, patient_name, patient_phone, token_number, billing_type,
            subtotal, registration_fee, tax_amount, discount_amount, payable_amount,
            payment_status, doctor_name, details, remarks, patient_id)
         VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, 'Pending', NULL, $8, $9, $10)`,
        [
          invoiceNumber,
          bed.patient_name,
          patientPhone,
          patientId,
          "Discharge",
          grandTotal,
          grandTotal,
          JSON.stringify({
            bedAmount,
            grandTotal,
            bedName: bed.description || bed.bed_number,
            roomName: bed.room_name,
            wardName: bed.ward_name,
            dischargeReason,
            dischargedAt: new Date().toISOString(),
            billingLines,
          }),
          dischargeNotes || dischargeReason || null,
          patientId,
        ],
      );

      await client.query(
        `UPDATE bed_billing_line SET admission_ref = $1, updated_at = NOW() WHERE patient_id = $2 AND status = 'Closed' AND admission_ref IS NULL`,
        [invoiceNumber, patientId],
      );

      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
         SET status = 'Discharged', discharged_at = NOW(), updated_at = NOW()
         WHERE patient_id = $1 AND status = 'Active'`,
        [patientId],
      );

      await client.query(
        `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BED_TRANSFER_HISTORY)}
           (patient_id, patient_name, old_bed_id, old_bed_name, old_room_name, old_ward_name,
            old_floor_name, old_building_name, transferred_by_name, reason, event_type)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Discharge')`,
        [
          patientId,
          bed.patient_name,
          bed.id,
          bed.description || bed.bed_number,
          bed.room_name,
          bed.ward_name,
          bed.floor_name,
          bed.building_name,
          performedBy,
          dischargeReason,
        ],
      );

      if (await tableExists(client, "doctor_consultation_entry")) {
        const bedRef = String(
          bed.description || bed.bed_number || `Bed ${bed.id}`,
        );
        await client.query(
          `UPDATE doctor_consultation_entry
           SET status = 'Completed',
               rno = COALESCE(NULLIF(rno, ''), $2)
           WHERE id IN (
             SELECT dce.id
             FROM doctor_consultation_entry dce
             LEFT JOIN appointments appt ON appt.id::text = dce.token_number::text
             WHERE (
               to_jsonb(dce)->>'patient_id' = $1
               OR appt.patient_id = $1
               OR dce.token_number::text = $1::text
             )
               AND (
                 dce.rno = $2
                 OR dce.patient_type = 'IP'
                 OR appt.patient_type = 'IP'
               )
               AND (dce.status IS NULL OR dce.status NOT IN ('Completed', 'Discharged'))
           )`,
          [patientId, bedRef],
        );
      }

      if (bed.room_id) await updateRoomStatus(client, Number(bed.room_id));

      return {
        status: 200,
        data: { success: true, invoiceNumber, grandTotal },
      };
    });
  }

  if (action === "hkClaim") {
    const { taskId } = body;
    if (!taskId) throw new ValidationError("taskId required.");
    await pool.query(
      `UPDATE housekeeping_task SET status='InProgress', assigned_to=$1, started_at=NOW(), updated_at=NOW() WHERE id=$2`,
      [performedBy, taskId],
    );
    return { status: 200, data: { success: true } };
  }

  if (action === "hkComplete") {
    const { taskId } = body;
    if (!taskId) throw new ValidationError("taskId required.");

    return withTransaction(pool, async (client) => {
      const taskRes = await client.query(
        `SELECT * FROM housekeeping_task WHERE id = $1`,
        [taskId],
      );
      const task = taskRes.rows[0];
      if (!task) throw new NotFoundError("Task not found.");

      await client.query(
        `UPDATE housekeeping_task SET status='Complete', completed_by=$1, completed_at=NOW(), updated_at=NOW() WHERE id=$2`,
        [performedBy, taskId],
      );

      await transitionBedStatus(
        client,
        Number(task.bed_id),
        "Available",
        performedBy,
        "Housekeeping complete",
      );
      if (task.room_id) await updateRoomStatus(client, Number(task.room_id));

      return { status: 200, data: { success: true } };
    });
  }

  if (action === "reserve") {
    const { bedId, patientId, patientName, reservedFrom } = body;
    if (!bedId || !patientId) {
      throw new ValidationError("bedId and patientId required.");
    }

    return withTransaction(pool, async (client) => {
      const patientCheck = await client.query<{
        patient_id: string;
        patient_name: string;
      }>(
        `SELECT patient_id, patient_name FROM patient_registration WHERE patient_id = $1 LIMIT 1`,
        [patientId],
      );
      if ((patientCheck.rowCount ?? 0) === 0) {
        throw new AppError(
          `Patient ID "${patientId}" not found in patient records.`,
          422,
        );
      }
      const validatedName =
        (patientCheck.rows[0].patient_name as string) || patientName;

      const bed = await transitionBedStatus(
        client,
        Number(bedId),
        "Reserved",
        performedBy,
        `Reserved for ${validatedName}`,
      );
      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED)} SET patient_id=$2, patient_name=$3, updated_at=NOW() WHERE id=$1`,
        [bedId, patientId, validatedName],
      );

      await client.query(
        `INSERT INTO ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)}
           (bed_id, patient_id, patient_name, building_name, floor_name, department_name,
            ward_name, room_name, bed_name, allocated_by_name, allocated_at, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Reserved')`,
        [
          bedId,
          patientId,
          validatedName,
          bed.building_name,
          bed.floor_name,
          bed.department_name,
          bed.ward_name,
          bed.room_name,
          bed.description || bed.bed_number,
          performedBy,
          reservedFrom ? new Date(String(reservedFrom)) : new Date(),
        ],
      );

      if (bed.room_id) await updateRoomStatus(client, Number(bed.room_id));
      return { status: 200, data: { success: true } };
    });
  }

  if (action === "convertReservation") {
    const { bedId, patientId, patientName } = body;
    if (!bedId || !patientId) {
      throw new ValidationError("bedId and patientId required.");
    }

    return withTransaction(pool, async (client) => {
      const bed = await transitionBedStatus(
        client,
        Number(bedId),
        "Occupied",
        performedBy,
        `Reservation converted to admission for patient ${patientId}`,
      );

      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)} SET status='Active', updated_at=NOW() WHERE bed_id=$1 AND patient_id=$2 AND status='Reserved'`,
        [bedId, patientId],
      );

      await createBillingLine(client, {
        patientId: String(patientId),
        patientName: String(patientName || bed.patient_name),
        bed,
        createdBy: performedBy,
      });

      if (bed.room_id) await updateRoomStatus(client, Number(bed.room_id));
      return { status: 200, data: { success: true } };
    });
  }

  if (action === "releaseReservation") {
    const { bedId, patientId } = body;
    if (!bedId || !patientId) {
      throw new ValidationError("bedId and patientId required.");
    }

    return withTransaction(pool, async (client) => {
      const bed = await transitionBedStatus(
        client,
        Number(bedId),
        "Available",
        performedBy,
        `Reservation released for patient ${patientId}`,
      );

      await client.query(
        `UPDATE ${quoteIdentifier(TABLE_NAMES.BED_ALLOCATION)} SET status='Cancelled', discharged_at=NOW(), updated_at=NOW() WHERE bed_id=$1 AND patient_id=$2 AND status='Reserved'`,
        [bedId, patientId],
      );

      if (bed.room_id) await updateRoomStatus(client, Number(bed.room_id));
      return { status: 200, data: { success: true } };
    });
  }

  if (action === "execute_care_plan") {
    const {
      patientId,
      patientName,
      consultationId,
      carePlanId,
      executedBy,
      remarks,
      heightCm,
      weightKg,
      temperature,
      pulseRate,
      respiratoryRate,
      systolicBp,
      diastolicBp,
      spo2,
      bloodSugar,
      bmi,
    } = body;

    if (!patientId || !carePlanId) {
      throw new ValidationError("patientId and carePlanId are required");
    }

    return withTransaction(pool, async (client) => {
      const executionResult = await client.query(
        `INSERT INTO patient_care_plan_execution (
          patient_id, patient_name, consultation_id, care_plan_id,
          executed_by, remarks, height_cm, weight_kg, temperature,
          pulse_rate, respiratory_rate, systolic_bp, diastolic_bp,
          spo2, blood_sugar, bmi
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        RETURNING *`,
        [
          patientId,
          patientName || null,
          consultationId ? Number(consultationId) : null,
          carePlanId,
          executedBy || null,
          remarks || null,
          heightCm ? Number(heightCm) : null,
          weightKg ? Number(weightKg) : null,
          temperature ? Number(temperature) : null,
          pulseRate ? Math.trunc(Number(pulseRate)) : null,
          respiratoryRate ? Math.trunc(Number(respiratoryRate)) : null,
          systolicBp ? Math.trunc(Number(systolicBp)) : null,
          diastolicBp ? Math.trunc(Number(diastolicBp)) : null,
          spo2 ? Math.trunc(Number(spo2)) : null,
          bloodSugar ? Number(bloodSugar) : null,
          bmi ? Number(bmi) : null,
        ],
      );

      const hasVitals =
        heightCm ||
        weightKg ||
        temperature ||
        pulseRate ||
        respiratoryRate ||
        systolicBp ||
        diastolicBp ||
        spo2 ||
        bloodSugar ||
        bmi;

      if (hasVitals && (await tableExists(client, "vitals"))) {
        let dob = null;
        let age = null;
        let gender = null;

        if (await tableExists(client, "patient_registration")) {
          const patientRes = await client.query<{
            dob: string | null;
            gender: string | null;
          }>(
            "SELECT dob, gender FROM patient_registration WHERE patient_id = $1 OR id::text = $1::text LIMIT 1",
            [patientId],
          );
          const patientInfo = patientRes.rows[0];
          if (patientInfo) {
            dob = patientInfo.dob;
            gender = patientInfo.gender;
            if (dob) {
              const birthYear = new Date(dob).getFullYear();
              const currentYear = new Date().getFullYear();
              if (!Number.isNaN(birthYear)) {
                age = String(currentYear - birthYear);
              }
            }
          }
        }

        await client.query(
          `INSERT INTO vitals (
            patient_id, patient_name, dob, age, gender,
            height_cm, weight_kg, temperature, pulse_rate,
            respiratory_rate, systolic_bp, diastolic_bp, spo2,
            blood_sugar, bmi, remarks, status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            patientId,
            patientName || null,
            dob,
            age,
            gender || null,
            heightCm ? Number(heightCm) : null,
            weightKg ? Number(weightKg) : null,
            temperature ? Number(temperature) : null,
            pulseRate ? Math.trunc(Number(pulseRate)) : null,
            respiratoryRate ? Math.trunc(Number(respiratoryRate)) : null,
            systolicBp ? Math.trunc(Number(systolicBp)) : null,
            diastolicBp ? Math.trunc(Number(diastolicBp)) : null,
            spo2 ? Math.trunc(Number(spo2)) : null,
            bloodSugar ? Number(bloodSugar) : null,
            bmi ? Number(bmi) : null,
            remarks ? `Care Plan Execution: ${remarks}` : "Care Plan Execution",
            "Completed",
          ],
        );
      }

      return {
        status: 200,
        data: { success: true, row: executionResult.rows[0] },
      };
    });
  }

  return null;
}

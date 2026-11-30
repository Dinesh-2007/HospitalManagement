import type { Pool } from "pg";
import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { isColumnGenerated } from "@/lib/db/helpers";
import { quoteIdentifier } from "@/lib/master-form-table";
import {
  getDateCompactInTimezone,
  getHospitalTimezone,
} from "@/lib/timezone";
import { splitPhoneNumber } from "@/lib/phone";
import { publishTenantEvent } from "@/lib/realtime/event-bus";
import { ValidationError } from "@/lib/api/response";

const DISPENSING_TABLE = "pharmacy_dispensing";
const PATIENT_TABLE = "patient_registration";

function normalizePhone(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").trim();
}

function normalizeText(value: unknown): string {
  return String(value ?? "").trim();
}

async function generatePharmacyToken(
  pool: Pool,
  timezone: string,
): Promise<string> {
  const dateCompact = getDateCompactInTimezone(timezone);
  const seqRes = await pool.query<{ seq: string }>(
    `SELECT nextval('pharmacy_token_seq') AS seq`,
  );
  const seq = Number(seqRes.rows[0]?.seq) || 1;
  return `PH-${dateCompact}-${String(seq).padStart(4, "0")}`;
}

export async function lookupDispensePatient(hname: string, rawPhoneInput: string) {
  const rawPhone = rawPhoneInput.trim();
  const phone = normalizePhone(rawPhone);

  if (!rawPhone) {
    throw new ValidationError("Phone number is required.");
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const parsed = splitPhoneNumber(rawPhone);
  const patientResult = await pool.query(
    `SELECT *, COALESCE(mobile_country_code, '') || COALESCE(mobile, '') AS mobile
     FROM ${quoteIdentifier(PATIENT_TABLE)}
     WHERE (mobile = $1 AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = ''))
        OR mobile = $3
        OR mobile = $4
     LIMIT 1`,
    [parsed.phoneNumber, parsed.countryCode, phone, rawPhone],
  );

  const exists = (patientResult.rowCount ?? 0) > 0;
  const patientRow = patientResult.rows[0] ?? null;

  if (!exists) {
    return { exists: false, patient: null, dispensingHistory: [] };
  }

  const patientName = normalizeText(patientRow.patient_name);
  const historyResult = await pool.query(
    `SELECT * FROM ${quoteIdentifier(DISPENSING_TABLE)}
     WHERE patient_phone = $1
        OR LOWER(COALESCE(patient_name, '')) = LOWER($2)
     ORDER BY created_at DESC
     LIMIT 50`,
    [phone, patientName],
  );

  return {
    exists: true,
    patient: patientRow,
    dispensingHistory: historyResult.rows,
  };
}

export type CreateDispenseInput = {
  patientName?: string;
  patientPhone?: string;
  patientDob?: string;
  paymentStatus?: string;
  billingAmount?: string | number;
  medicineLines?: string;
  sourceDispensingId?: number | null;
};

export async function createDispenseRecord(
  hname: string,
  body: CreateDispenseInput,
) {
  const patientName = normalizeText(body.patientName);
  const patientPhone = normalizePhone(body.patientPhone);
  const patientDob = normalizeText(body.patientDob);
  const paymentStatus = normalizeText(body.paymentStatus) || "Pending";
  const billingAmount =
    body.billingAmount != null ? Number(body.billingAmount) : null;
  const medicineLines = normalizeText(body.medicineLines);

  if (!patientName) {
    throw new ValidationError("Patient name is required.");
  }

  const pool = await getTenantDB(hname);
  const tz = await getHospitalTimezone(hname);
  await ensureTenantSchema(pool, hname);

  if (patientPhone) {
    const parsed = splitPhoneNumber(patientPhone);
    const existing = await pool.query(
      `SELECT id FROM ${quoteIdentifier(PATIENT_TABLE)}
       WHERE (mobile = $1 AND (mobile_country_code = $2 OR mobile_country_code IS NULL OR mobile_country_code = ''))
          OR mobile = $3
       LIMIT 1`,
      [parsed.phoneNumber, parsed.countryCode, patientPhone],
    );

    if ((existing.rowCount ?? 0) === 0) {
      const patientNameIsGenerated = await isColumnGenerated(
        pool,
        PATIENT_TABLE,
        "patient_name",
      );
      if (patientNameIsGenerated) {
        await pool.query(
          `INSERT INTO ${quoteIdentifier(PATIENT_TABLE)}
             (first_name, dob, mobile, mobile_country_code, patient_type)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (mobile) DO NOTHING`,
          [
            patientName,
            patientDob || null,
            parsed.phoneNumber,
            parsed.countryCode,
            "Pharmacy Only",
          ],
        );
      } else {
        await pool.query(
          `INSERT INTO ${quoteIdentifier(PATIENT_TABLE)}
             (patient_name, dob, mobile, mobile_country_code, patient_type)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (mobile) DO NOTHING`,
          [
            patientName,
            patientDob || null,
            parsed.phoneNumber,
            parsed.countryCode,
            "Pharmacy Only",
          ],
        );
      }
    }
  }

  const tokenNumber = await generatePharmacyToken(pool, tz.timezone);

  const insertResult = await pool.query(
    `INSERT INTO ${quoteIdentifier(DISPENSING_TABLE)} (
       token_number,
       patient_name,
       patient_phone,
       patient_dob,
       payment_status,
       billing_amount,
       medicine_lines,
       pharmacy_only
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      tokenNumber,
      patientName,
      patientPhone || null,
      patientDob || null,
      paymentStatus,
      Number.isFinite(billingAmount) ? billingAmount : null,
      medicineLines || null,
      "Yes",
    ],
  );

  publishTenantEvent(hname, ["pharmacy", "billing"]);
  return insertResult.rows[0];
}

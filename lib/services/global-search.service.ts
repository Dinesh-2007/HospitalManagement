import { getTenantDB } from "@/lib/db";
import { tableExists } from "@/lib/db/helpers";
import { ensureTenantSchema } from "@/lib/db/schema";
import { searchPatients } from "./patients.service";

export type GlobalSearchPatientHit = {
  id: string;
  patientId: string;
  name: string;
  mobile: string;
  href: string;
};

export type GlobalSearchDoctorHit = {
  id: string;
  code: string;
  name: string;
  department: string;
  href: string;
};

export type GlobalSearchMedicineHit = {
  id: string;
  code: string;
  name: string;
  genericName: string;
  href: string;
};

export type GlobalSearchInvoiceHit = {
  id: string;
  invoiceNumber: string;
  patientName: string;
  billingType: string;
  amount: number;
  status: string;
  href: string;
};

export type GlobalSearchStaffHit = {
  id: string;
  staffCode: string;
  name: string;
  category: string;
  department: string;
  href: string;
};

export type GlobalSearchResponse = {
  patients: GlobalSearchPatientHit[];
  doctors: GlobalSearchDoctorHit[];
  medicines: GlobalSearchMedicineHit[];
  invoices: GlobalSearchInvoiceHit[];
  staff: GlobalSearchStaffHit[];
};

export type GlobalSearchAccess = {
  isAdmin: boolean;
  canAccess: (pageKey: string) => boolean;
};

function canAccessAny(access: GlobalSearchAccess, keys: string[]): boolean {
  if (access.isAdmin) return true;
  return keys.some((key) => access.canAccess(key));
}

export async function searchGlobalRecords(
  hname: string,
  rawQuery: string,
  access: GlobalSearchAccess,
): Promise<GlobalSearchResponse> {
  const q = rawQuery.trim();
  if (q.length < 2) {
    return { patients: [], doctors: [], medicines: [], invoices: [], staff: [] };
  }

  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);
  const likePattern = `%${q.toLowerCase()}%`;

  const canSearchPatients = canAccessAny(access, [
    "/patient-registration",
    "/checkin",
    "/records",
    "/doctor-consultation",
    "/patient-vitals",
    "/bed-management/allocation",
  ]);
  const canSearchDoctors = canAccessAny(access, [
    "/masters/consultant-doctor-management/consultant-doctor",
    "/doctor-schedule",
    "/doctor-consultation",
    "/checkin",
  ]);
  const canSearchMedicines = canAccessAny(access, [
    "/pharmacy-inventory",
    "/pharmacy-dispensing",
    "/pricing",
    "/masters/pharmacy-inventory-masters/item-master",
  ]);
  const canSearchInvoices = canAccessAny(access, [
    "/billing/consultation-billing",
    "/billing/pharmacy-billing",
    "/billing/discharge-billing",
    "/records",
  ]);
  const canSearchStaff = canAccessAny(access, [
    "/resource-management/dashboard",
    "/resource-management/duty-roster",
    "/resource-management/leave-management",
    "/resource-management/reports",
    "/masters/administrative-general-masters/staff-master",
  ]);
  const staffHref = canAccessAny(access, ["/resource-management/duty-roster"])
    ? "/resource-management/duty-roster"
    : canAccessAny(access, ["/masters/administrative-general-masters/staff-master"])
      ? "/masters/administrative-general-masters/staff-master"
      : "/resource-management/dashboard";

  const patientHref = canAccessAny(access, ["/records"])
    ? "/records"
    : "/checkin";
  const doctorHref = canAccessAny(access, [
    "/masters/consultant-doctor-management/consultant-doctor",
  ])
    ? "/masters/consultant-doctor-management/consultant-doctor"
    : "/doctor-schedule";
  const medicineHref = canAccessAny(access, ["/pharmacy-inventory"])
    ? "/pharmacy-inventory"
    : "/masters/pharmacy-inventory-masters/item-master";

  const [patients, doctors, medicines, invoices, staff] = await Promise.all([
    canSearchPatients
      ? searchPatients(hname, q)
          .then((rows) =>
            rows.slice(0, 5).map((row) => {
              const r = row as Record<string, unknown>;
              const pid = String(r.patient_id ?? "").trim();
              const fullName =
                String(r.patient_name ?? "").trim() ||
                `${String(r.first_name ?? "")} ${String(r.last_name ?? "")}`.trim() ||
                "Unnamed Patient";
              const mobile = String(r.mobile ?? "").trim();
              return {
                id: pid || mobile || fullName,
                patientId: pid,
                name: fullName,
                mobile,
                href: patientHref,
              };
            }),
          )
          .catch(() => [] as GlobalSearchPatientHit[])
      : Promise.resolve([] as GlobalSearchPatientHit[]),

    canSearchDoctors
      ? (async (): Promise<GlobalSearchDoctorHit[]> => {
          if (!(await tableExists(pool, "consultant_doctor_master"))) return [];
          const res = await pool.query<Record<string, unknown>>(
            `SELECT * FROM consultant_doctor_master
             WHERE LOWER(COALESCE(doctor_consultant_name, '')) LIKE $1
                OR LOWER(COALESCE(code, '')) LIKE $1
             ORDER BY id DESC
             LIMIT 5`,
            [likePattern],
          );
          return res.rows.map((r) => ({
            id: String(r.id ?? r.code ?? ""),
            code: String(r.code ?? "").trim(),
            name: String(r.doctor_consultant_name ?? r.username ?? "Doctor").trim(),
            department: String(r.department ?? r.specialization ?? "").trim(),
            href: doctorHref,
          }));
        })().catch(() => [] as GlobalSearchDoctorHit[])
      : Promise.resolve([] as GlobalSearchDoctorHit[]),

    canSearchMedicines
      ? (async (): Promise<GlobalSearchMedicineHit[]> => {
          if (!(await tableExists(pool, "item_master_medicine"))) return [];
          const res = await pool.query<Record<string, unknown>>(
            `SELECT * FROM item_master_medicine
             WHERE LOWER(COALESCE(item_name, '')) LIKE $1
                OR LOWER(COALESCE(item_code, '')) LIKE $1
                OR LOWER(COALESCE(generic_name, '')) LIKE $1
             ORDER BY id DESC
             LIMIT 5`,
            [likePattern],
          );
          return res.rows.map((r) => ({
            id: String(r.id ?? r.item_code ?? ""),
            code: String(r.item_code ?? "").trim(),
            name: String(r.item_name ?? "Medicine").trim(),
            genericName: String(r.generic_name ?? "").trim(),
            href: medicineHref,
          }));
        })().catch(() => [] as GlobalSearchMedicineHit[])
      : Promise.resolve([] as GlobalSearchMedicineHit[]),

    canSearchInvoices
      ? (async (): Promise<GlobalSearchInvoiceHit[]> => {
          if (!(await tableExists(pool, "billing_invoice"))) return [];
          const res = await pool.query<Record<string, unknown>>(
            `SELECT id, invoice_number, patient_name, billing_type, payable_amount, payment_status
             FROM billing_invoice
             WHERE LOWER(COALESCE(invoice_number, '')) LIKE $1
                OR LOWER(COALESCE(patient_name, '')) LIKE $1
                OR LOWER(COALESCE(token_number, '')) LIKE $1
             ORDER BY created_at DESC
             LIMIT 5`,
            [likePattern],
          );
          return res.rows.map((r) => {
            const bType = String(r.billing_type ?? "").trim();
            const lowerType = bType.toLowerCase();
            const href = lowerType.includes("pharmacy")
              ? "/billing/pharmacy-billing"
              : lowerType.includes("discharge") || lowerType.includes("bed")
                ? "/billing/discharge-billing"
                : "/billing/consultation-billing";
            return {
              id: String(r.id ?? r.invoice_number ?? ""),
              invoiceNumber: String(r.invoice_number ?? "").trim(),
              patientName: String(r.patient_name ?? "").trim(),
              billingType: bType,
              amount: Number(r.payable_amount ?? 0),
              status: String(r.payment_status ?? "").trim(),
              href,
            };
          });
        })().catch(() => [] as GlobalSearchInvoiceHit[])
      : Promise.resolve([] as GlobalSearchInvoiceHit[]),

    canSearchStaff
      ? (async (): Promise<GlobalSearchStaffHit[]> => {
          if (!(await tableExists(pool, "staff_master"))) return [];
          const res = await pool.query<Record<string, unknown>>(
            `SELECT s.id, s.staff_code, s.staff_name, c.name AS category_name,
                    COALESCE(d.department_type, 'Unassigned') AS department_name
             FROM staff_master s
             JOIN staff_category_master c ON c.id = s.category_id
             LEFT JOIN department_master d ON d.id = s.primary_department_id
             WHERE s.is_active = TRUE
               AND (
                 LOWER(s.staff_name) LIKE $1
                 OR LOWER(s.staff_code) LIKE $1
                 OR LOWER(c.name) LIKE $1
               )
             ORDER BY s.staff_name ASC
             LIMIT 5`,
            [likePattern],
          );
          return res.rows.map((r) => ({
            id: String(r.id ?? ""),
            staffCode: String(r.staff_code ?? ""),
            name: String(r.staff_name ?? "Staff"),
            category: String(r.category_name ?? ""),
            department: String(r.department_name ?? ""),
            href: staffHref,
          }));
        })().catch(() => [] as GlobalSearchStaffHit[])
      : Promise.resolve([] as GlobalSearchStaffHit[]),
  ]);

  return { patients, doctors, medicines, invoices, staff };
}

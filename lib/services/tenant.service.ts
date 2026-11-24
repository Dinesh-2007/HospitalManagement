import bcrypt from "bcrypt";
import pool, { createTenantDbIfNotExists, getTenantDB } from "@/lib/db";
import { ensureMainSchema, ensureTenantSchema } from "@/lib/db/schema";
import { ValidationError } from "@/lib/api/response";

export type CreateTenantInput = {
  hospitalName: string;
  adminMail: string;
  password: string;
  creatorName: string;
  siteName: string;
  phoneNumber: string;
  country: string;
  timezone: string;
  currencyCode: string;
  currencyName: string;
  currencySymbol: string;
};

export async function createHospitalTenant(
  input: CreateTenantInput,
): Promise<{ siteName: string }> {
  const hospitalName = input.hospitalName.trim();
  const adminMail = input.adminMail.trim();
  const password = input.password.trim();
  const creatorName = input.creatorName.trim();
  const siteName = input.siteName.trim();
  const phoneNumber = input.phoneNumber.trim();
  const country = input.country.trim();
  const timezone = input.timezone.trim() || "Asia/Kolkata";
  const currencyCode = input.currencyCode.trim() || "INR";
  const currencyName = input.currencyName.trim() || "Indian Rupee";
  const currencySymbol = input.currencySymbol.trim() || "₹";

  if (!hospitalName || !siteName) {
    throw new ValidationError("Hospital name and site name are required.");
  }
  if (!adminMail || !password) {
    throw new ValidationError("Admin email and password are required.");
  }

  await ensureMainSchema(pool);

  await pool.query(
    `
      INSERT INTO hospitals (
        hospital_name, admin_mail, creator_name, site_name, phone_number,
        country, timezone, currency_code, currency_name, currency_symbol
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (site_name) DO NOTHING
    `,
    [
      hospitalName,
      adminMail,
      creatorName,
      siteName,
      phoneNumber,
      country || null,
      timezone,
      currencyCode,
      currencyName,
      currencySymbol,
    ],
  );

  await createTenantDbIfNotExists(siteName);
  const tenantPool = await getTenantDB(siteName);
  await ensureTenantSchema(tenantPool, siteName);

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(password, salt);

  await tenantPool.query(
    `
      INSERT INTO users (username, password, role)
      VALUES ($1, $2, 'admin')
      ON CONFLICT (username) DO NOTHING
    `,
    [adminMail, hashedPassword],
  );

  return { siteName };
}

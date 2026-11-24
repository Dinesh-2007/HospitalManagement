"use server";

import { redirect } from "next/navigation";
import { createHospitalTenant } from "@/lib/services/tenant.service";

export async function createAccountAction(formData: FormData) {
  const { siteName } = await createHospitalTenant({
    hospitalName: String(formData.get("hospitalName") ?? ""),
    adminMail: String(formData.get("adminMail") ?? ""),
    password: String(formData.get("password") ?? ""),
    creatorName: String(formData.get("creatorName") ?? ""),
    siteName: String(formData.get("siteName") ?? ""),
    phoneNumber: String(formData.get("phoneNumber") ?? ""),
    country: String(formData.get("country") ?? ""),
    timezone: String(formData.get("timezone") ?? "Asia/Kolkata"),
    currencyCode: String(formData.get("currency_code") ?? "INR"),
    currencyName: String(formData.get("currency_name") ?? "Indian Rupee"),
    currencySymbol: String(formData.get("currency_symbol") ?? "₹"),
  });

  redirect(`/${encodeURIComponent(siteName)}`);
}

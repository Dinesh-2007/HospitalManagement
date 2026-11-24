import { NextResponse } from "next/server";
import { getIcdAccessToken } from "@/lib/services/icd.service";
import { handleApiError } from "@/lib/api/response";

export async function GET() {
  try {
    const token = await getIcdAccessToken();
    return NextResponse.json({ token });
  } catch (error) {
    return handleApiError(error, "icd-token GET", "ICD token fetch failed.");
  }
}

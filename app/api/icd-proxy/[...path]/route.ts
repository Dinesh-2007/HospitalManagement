import { NextRequest, NextResponse } from "next/server";
import { proxyIcdRequest } from "@/lib/services/icd.service";
import { handleApiError } from "@/lib/api/response";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  try {
    const { path } = await context.params;
    const upstream = await proxyIcdRequest(path, request.nextUrl.search);
    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.contentType,
      },
    });
  } catch (error) {
    return handleApiError(error, "icd-proxy GET", "ICD proxy request failed.");
  }
}

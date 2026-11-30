import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  deactivatePricingRule,
  getActivePrices,
  getPricingCatalog,
  savePricingRules,
} from "@/lib/services/pricing.service";
import { parseBody } from "@/lib/validation/parse";
import {
  pricingDeactivateSchema,
  pricingSaveSchema,
} from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/pricing",
      "/pharmacy-dispensing",
      "/doctor-consultation",
      "/billing/pharmacy-billing",
      "/pharmacy-inventory",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode") ?? "catalog";

    if (mode === "active") {
      const active = await getActivePrices(hname);
      return NextResponse.json(active);
    }

    const catalog = await getPricingCatalog(hname);
    return NextResponse.json(catalog);
  } catch (error) {
    return handleApiError(error, "pricing GET", "Failed to load pricing.");
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, ["/pricing"]);
    if ("response" in auth) return auth.response;

    const body = parseBody(pricingSaveSchema, await request.json());
    const saved = await savePricingRules(hname, body.rules);
    return NextResponse.json({ rules: saved }, { status: 201 });
  } catch (error) {
    return handleApiError(error, "pricing POST", "Failed to save pricing rules.");
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, ["/pricing"]);
    if ("response" in auth) return auth.response;

    const body = parseBody(pricingDeactivateSchema, await request.json());
    const rule = await deactivatePricingRule(hname, body.id);
    return NextResponse.json({ rule });
  } catch (error) {
    return handleApiError(error, "pricing PATCH", "Failed to deactivate pricing rule.");
  }
}

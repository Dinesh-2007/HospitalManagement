import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  checkConsultationFollowUp,
  createInvoice,
  getBillingHistory,
  getPendingBillings,
  listInvoices,
  updateInvoicePayment,
} from "@/lib/services/billing.service";
import { parseBody, parsePagination } from "@/lib/validation/parse";
import {
  billingCreateSchema,
  billingUpdatePaymentSchema,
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
      "/billing",
      "/pharmacy-dispensing",
      "/bed-management/discharge",
      "/records",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const action = searchParams.get("action");
    const search = searchParams.get("search");
    const { limit, offset } = parsePagination(searchParams, {
      defaultLimit: 100,
      maxLimit: 500,
    });
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");

    if (action === "history") {
      const invoices = await getBillingHistory(hname, {
        search,
        patientName: searchParams.get("patientName"),
        patientPhone: searchParams.get("patientPhone"),
        limit,
        offset,
        fromDate,
        toDate,
      });
      return NextResponse.json({ invoices });
    }

    if (action === "check-followup") {
      const data = await checkConsultationFollowUp(
        hname,
        searchParams.get("patientName"),
        searchParams.get("doctor"),
        searchParams.get("diagnosis"),
      );
      return NextResponse.json(data);
    }

    if (action === "pending") {
      const data = await getPendingBillings(hname);
      return NextResponse.json(data);
    }

    const invoices = await listInvoices(hname, {
      search,
      limit,
      offset,
      fromDate,
      toDate,
    });
    return NextResponse.json({ invoices });
  } catch (error) {
    return handleApiError(error, "billing GET", "Failed to fetch invoices.");
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/billing",
      "/pharmacy-dispensing",
      "/bed-management/discharge",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(billingCreateSchema, await request.json());
    const invoice = await createInvoice(hname, body);
    return NextResponse.json({ invoice }, { status: 201 });
  } catch (error) {
    return handleApiError(error, "billing POST", "Failed to create invoice.");
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [
      "/billing",
      "/pharmacy-dispensing",
      "/bed-management/discharge",
    ]);
    if ("response" in auth) return auth.response;

    const body = parseBody(billingUpdatePaymentSchema, await request.json());
    const invoice = await updateInvoicePayment(hname, body);
    return NextResponse.json({ invoice });
  } catch (error) {
    return handleApiError(error, "billing PUT", "Failed to process payment.");
  }
}

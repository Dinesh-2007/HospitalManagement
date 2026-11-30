import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError, ValidationError } from "@/lib/api/response";
import {
  adjustStockBatch,
  getFefoStockSnapshot,
  getInventoryOverview,
  listStockLedger,
  receiveStockGRN,
} from "@/lib/services/inventory.service";
import { parseBody } from "@/lib/validation/parse";
import {
  inventoryAdjustSchema,
  inventoryGrnSchema,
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
      "/pharmacy-inventory",
      "/pharmacy-dispensing",
      "/pricing",
      "/doctor-consultation",
      "/billing/pharmacy-billing",
    ]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const view = searchParams.get("view") ?? "overview";

    if (view === "fefo") {
      const snapshot = await getFefoStockSnapshot(hname);
      return NextResponse.json(snapshot);
    }

    if (view === "ledger") {
      const limitRaw = Number(searchParams.get("limit") ?? 150);
      const ledger = await listStockLedger(hname, {
        itemCode: searchParams.get("itemCode"),
        movementType: searchParams.get("movementType"),
        limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 150,
      });
      return NextResponse.json({ ledger });
    }

    const overview = await getInventoryOverview(hname, {
      warehouseName: searchParams.get("warehouse"),
    });
    return NextResponse.json(overview);
  } catch (error) {
    return handleApiError(error, "inventory GET", "Failed to load inventory.");
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, ["/pharmacy-inventory"]);
    if ("response" in auth) return auth.response;

    const raw = (await request.json()) as Record<string, unknown>;
    const action = String(raw?.action ?? "grn");

    if (action === "adjust") {
      const body = parseBody(inventoryAdjustSchema, raw);
      const batch = await adjustStockBatch(hname, body, auth.session.username);
      return NextResponse.json({ batch });
    }

    if (action === "grn") {
      const body = parseBody(inventoryGrnSchema, raw);
      const batches = await receiveStockGRN(hname, body, auth.session.username);
      return NextResponse.json({ batches }, { status: 201 });
    }

    throw new ValidationError("Unsupported inventory action.");
  } catch (error) {
    return handleApiError(error, "inventory POST", "Failed to update inventory.");
  }
}

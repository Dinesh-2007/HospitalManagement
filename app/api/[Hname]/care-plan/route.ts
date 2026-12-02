import { NextResponse } from "next/server";
import { requireStaffModuleAccess } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import { parseBody } from "@/lib/validation/parse";
import {
  mealPlanSaveSchema,
  mealPlanStatusPatchSchema,
  mealPlanTemplateSaveSchema,
} from "@/lib/validation/schemas";
import {
  checkInpatientEligibility,
  getMealPlanInitData,
  saveHospitalMealScheduleTemplate,
  saveInpatientMealPlan,
  updateMealPlanStatus,
} from "@/lib/services/meal-plan.service";

export const runtime = "nodejs";

const CARE_PLAN_MODULES = ["/bed-management/care-plan", "/bed-management"] as const;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [...CARE_PLAN_MODULES]);
    if ("response" in auth) return auth.response;

    const { searchParams } = new URL(request.url);
    const action = searchParams.get("action") ?? "init";

    if (action === "check-inpatient") {
      const query = searchParams.get("query") ?? "";
      const result = await checkInpatientEligibility(hname, query);
      return NextResponse.json(result);
    }

    const data = await getMealPlanInitData(hname, {
      search: searchParams.get("search") ?? undefined,
      status: searchParams.get("status") ?? undefined,
      dietType: searchParams.get("dietType") ?? undefined,
    });
    return NextResponse.json(data);
  } catch (error) {
    return handleApiError(error, "care-plan GET", "Failed to load meal care plan data.", 400);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [...CARE_PLAN_MODULES]);
    if ("response" in auth) return auth.response;

    const raw = (await request.json()) as Record<string, unknown>;
    if (raw?.action === "save_template") {
      const parsed = parseBody(mealPlanTemplateSaveSchema, raw);
      const res = await saveHospitalMealScheduleTemplate(
        hname,
        parsed.slots,
        auth.session.username,
      );
      return NextResponse.json(res);
    }

    const body = parseBody(mealPlanSaveSchema, raw);
    const result = await saveInpatientMealPlan(hname, body, auth.session.username);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error, "care-plan POST", "Failed to save inpatient meal plan.", 400);
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [...CARE_PLAN_MODULES]);
    if ("response" in auth) return auth.response;

    const body = parseBody(mealPlanSaveSchema, await request.json());
    if (!body.id) {
      return NextResponse.json({ error: "Meal plan ID is required." }, { status: 400 });
    }
    const result = await saveInpatientMealPlan(hname, body, auth.session.username);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error, "care-plan PUT", "Failed to update inpatient meal plan.", 400);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffModuleAccess(hname, [...CARE_PLAN_MODULES]);
    if ("response" in auth) return auth.response;

    const body = parseBody(mealPlanStatusPatchSchema, await request.json());
    const result = await updateMealPlanStatus(hname, body.id, body.status);
    return NextResponse.json({ row: result });
  } catch (error) {
    return handleApiError(error, "care-plan PATCH", "Failed to update meal plan status.", 400);
  }
}

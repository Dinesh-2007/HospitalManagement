import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import {
  createPatientSessionToken,
  getPatientAuthCookieName,
  getSessionCookieOptions,
  requireStaffOrPatientAuth,
  requireTenantEnabled,
} from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  addFamilyMember,
  assertPatientCanAccessRecord,
  deletePatientById,
  listFamilyMembers,
  signInPatient,
  signUpPatient,
  updatePatientProfile,
} from "@/lib/services/patients.service";
import { parseBody } from "@/lib/validation/parse";
import {
  patientAuthDeleteSchema,
  patientAuthPostSchema,
  patientAuthPutSchema,
} from "@/lib/validation/schemas";

export const runtime = "nodejs";

function attachPatientCookie(
  response: NextResponse,
  hname: string,
  token: string,
) {
  response.cookies.set(
    getPatientAuthCookieName(hname),
    token,
    getSessionCookieOptions(),
  );
  return response;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const suspended = await requireTenantEnabled(hname);
    if (suspended) return suspended;

    const body = parseBody(patientAuthPostSchema, await request.json());
    const rate = checkRateLimit(
      `patient:${getClientIp(request)}:${hname.toLowerCase()}:${String(body.phone ?? "")}`,
      { limit: 20, windowMs: 15 * 60 * 1000 },
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
      );
    }

    if (body.action === "add_family_member") {
      const auth = await requireStaffOrPatientAuth(hname);
      if ("response" in auth) return auth.response;
      const parentPhone = String(body.parentPhone ?? body.phone ?? "");
      if (auth.session.kind === "patient") {
        await assertPatientCanAccessRecord(hname, auth.session, {
          phone: parentPhone,
        });
      }
      const result = await addFamilyMember(hname, {
        parentPhone,
        parentName: body.parentName ? String(body.parentName) : undefined,
        parentPatientId: body.parentPatientId
          ? String(body.parentPatientId)
          : undefined,
        memberName: String(body.memberName ?? body.name ?? ""),
        relation: String(body.relation ?? ""),
        dob: String(body.dob ?? ""),
        gender: body.gender ? String(body.gender) : undefined,
      });
      return NextResponse.json(result, { status: 201 });
    }

    if (body.action === "signin") {
      const result = await signInPatient(hname, body);
      const response = NextResponse.json(result);
      if (result.exists && result.row) {
        const row = result.row as Record<string, unknown>;
        const token = await createPatientSessionToken({
          patientId: String(row.patient_id ?? row.id ?? ""),
          phone: String(row.mobile ?? body.phone ?? ""),
          name: String(
            row.patient_name ??
              `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim(),
          ),
          hname,
        });
        attachPatientCookie(response, hname, token);
      }
      return response;
    }

    const result = await signUpPatient(hname, body);
    const response = NextResponse.json(result, { status: 201 });
    if (result.row) {
      const row = result.row as Record<string, unknown>;
      const token = await createPatientSessionToken({
        patientId: String(row.patient_id ?? row.id ?? ""),
        phone: String(row.mobile ?? body.phone ?? ""),
        name: String(
          row.patient_name ??
            `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim(),
        ),
        hname,
      });
      attachPatientCookie(response, hname, token);
    }
    return response;
  } catch (error) {
    return handleApiError(
      error,
      "patient-auth POST",
      "Failed to process patient.",
      400,
    );
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffOrPatientAuth(hname);
    if ("response" in auth) return auth.response;

    const url = new URL(request.url);
    const rows = await listFamilyMembers(
      hname,
      auth.session.kind === "patient"
        ? auth.session.phone
        : url.searchParams.get("parentPhone"),
      auth.session.kind === "patient"
        ? null
        : url.searchParams.get("parentName"),
      auth.session.kind === "patient"
        ? auth.session.patientId
        : url.searchParams.get("parentPatientId"),
    );
    return NextResponse.json({ rows });
  } catch (error) {
    return handleApiError(
      error,
      "patient-auth GET",
      "Failed to load family members.",
      400,
    );
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffOrPatientAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(patientAuthPutSchema, await request.json());
    if (auth.session.kind === "patient") {
      await assertPatientCanAccessRecord(hname, auth.session, {
        id: body.id,
        phone: body.phone,
        name: body.name,
      });
    }
    const result = await updatePatientProfile(hname, body);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "patient-auth PUT",
      "Failed to process patient.",
      400,
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffOrPatientAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(patientAuthDeleteSchema, await request.json());
    if (auth.session.kind === "patient") {
      await assertPatientCanAccessRecord(hname, auth.session, { id: body.id });
    }
    await deletePatientById(hname, body.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(
      error,
      "patient-auth DELETE",
      "Failed to delete patient.",
      400,
    );
  }
}

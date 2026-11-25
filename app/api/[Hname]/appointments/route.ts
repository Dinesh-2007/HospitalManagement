import { NextResponse } from "next/server";
import {
  requireStaffAuth,
  requireStaffOrPatientAuth,
  requireTenantEnabled,
} from "@/lib/auth/session";
import { handleApiError } from "@/lib/api/response";
import {
  assertPatientOwnsAppointment,
  cancelAppointments,
  createAppointment,
  queryAppointments,
  transferAppointment,
  updateOrRescheduleAppointment,
} from "@/lib/services/appointments.service";
import { parseBody } from "@/lib/validation/parse";
import {
  appointmentCancelSchema,
  appointmentCreateSchema,
  appointmentTransferSchema,
  appointmentUpdateSchema,
} from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const suspended = await requireTenantEnabled(hname);
    if (suspended) return suspended;

    const { searchParams } = new URL(request.url);
    const result = await queryAppointments(hname, searchParams);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "appointments GET",
      "Failed to load appointments.",
      400,
    );
  }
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

    const body = parseBody(appointmentCreateSchema, await request.json());
    const row = await createAppointment(hname, body);
    return NextResponse.json({ row }, { status: 201 });
  } catch (error) {
    return handleApiError(
      error,
      "appointments POST",
      "Failed to save appointment.",
      400,
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  try {
    const { Hname } = await params;
    const hname = decodeURIComponent(Hname);
    const auth = await requireStaffAuth(hname);
    if ("response" in auth) return auth.response;

    const body = parseBody(appointmentTransferSchema, await request.json());
    const result = await transferAppointment(hname, body);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "appointments PATCH",
      "Failed to transfer appointment.",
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

    const body = parseBody(appointmentUpdateSchema, await request.json());
    if (auth.session.kind === "patient") {
      if (body.status && !body.appointmentDate) {
        return NextResponse.json(
          { error: "Only staff can update appointment status." },
          { status: 403 },
        );
      }
      await assertPatientOwnsAppointment(
        hname,
        auth.session,
        Number(body.appointmentId ?? body.id ?? 0),
      );
    }
    const row = await updateOrRescheduleAppointment(hname, body);
    return NextResponse.json({ row });
  } catch (error) {
    return handleApiError(
      error,
      "appointments PUT",
      "Failed to reschedule appointment.",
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

    const body = parseBody(
      appointmentCancelSchema,
      await request.json().catch(() => ({})),
    );
    if (auth.session.kind === "patient") {
      if (body.cancelAllDate || !body.appointmentId) {
        return NextResponse.json(
          { error: "Patients can only cancel a single appointment they own." },
          { status: 403 },
        );
      }
      await assertPatientOwnsAppointment(
        hname,
        auth.session,
        Number(body.appointmentId),
      );
    }
    const result = await cancelAppointments(hname, body);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(
      error,
      "appointments DELETE",
      "Failed to cancel appointment.",
      400,
    );
  }
}

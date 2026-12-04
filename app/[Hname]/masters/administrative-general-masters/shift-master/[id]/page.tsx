import { ShiftMasterFormPage } from "@/components/shift-master-form-page";

export default async function EditShiftMasterRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ShiftMasterFormPage shiftId={Number(id)} />;
}

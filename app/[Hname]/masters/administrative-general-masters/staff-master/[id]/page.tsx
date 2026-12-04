import { StaffMasterFormPage } from "@/components/staff-master-form-page";

export default async function EditStaffMasterRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <StaffMasterFormPage staffId={Number(id)} />;
}

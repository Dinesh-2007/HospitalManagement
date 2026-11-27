import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const departmentMasterFields: MastersFormField[] = [
  {
    id: "code",
    label: "Code",
    type: "text",
    pattern: "[a-zA-Z0-9]*",
    placeholder: "Enter code",
    note: "",
  },
  {
    id: "departmentType",
    label: "Name",
    type: "text",
    placeholder: "Enter department name",
    maxLength: 100,
    note: "Free Text",
  },
];

export default function DepartmentMasterPage() {
  return (
    <MastersFormPage
      title="Masters - Pharmacy Inventory Masters - Department Master"
      cardTitle="Department Master"
      description=""
      fields={departmentMasterFields}
    />
  );
}

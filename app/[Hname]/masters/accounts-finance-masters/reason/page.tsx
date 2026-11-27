import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const reasonFields: MastersFormField[] = [
  {
    id: "code",
    label: "Code",
    type: "text",
    pattern: "[a-zA-Z0-9]*",
    placeholder: "Enter code",
    note: "",
  },
  {
    id: "description",
    label: "Description",
    type: "text",
    pattern: "[a-zA-Z\\s]*",
    placeholder: "Enter description",
    maxLength: 120,
    note: "",
  },
];

export default function ReasonPage() {
  return (
    <MastersFormPage
      title="Masters - Accounts Finance Masters - Reason"
      cardTitle="Reason Master"
      description="Maintain finance-related reason definitions and their effective lifecycle dates."
      fields={reasonFields}
    />
  );
}

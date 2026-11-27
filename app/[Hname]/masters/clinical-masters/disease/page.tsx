import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const diseaseFields: MastersFormField[] = [
  { id: "code", label: "Code", type: "text", maxLength: 50, pattern: "[a-zA-Z0-9]*", size: "small" },
  {
    id: "description",
    label: "Description",
    type: "textarea",
    maxLength: 500,
    fullWidth: true,
  },
];

export default function DiseasePage() {
  return (
    <MastersFormPage
      title="Masters - Clinical Masters - Disease"
      cardTitle="Disease Master"
      description=""
      fields={diseaseFields}
    />
  );
}

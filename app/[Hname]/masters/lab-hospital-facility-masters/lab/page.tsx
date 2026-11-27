import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const labFields: MastersFormField[] = [
  { id: "labCode", label: "Lab Code", type: "text", pattern: "[a-zA-Z0-9]*" },
  {
    id: "labName",
    label: "Lab Name",
    type: "text",
    maxLength: 500,
    pattern: "[a-zA-Z\\s]*",
  },
];

export default function LabPage() {
  return (
    <MastersFormPage
      title="Masters - Clinical Masters - Lab"
      cardTitle="Lab Master"
      description=""
      fields={labFields}
    />
  );
}

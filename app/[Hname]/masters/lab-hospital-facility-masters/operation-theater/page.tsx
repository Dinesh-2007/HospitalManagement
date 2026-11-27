import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const operationTheaterFields: MastersFormField[] = [
  { id: "code", label: "Code", type: "text", pattern: "[a-zA-Z0-9]*" },
  { id: "description", label: "Description", type: "text", maxLength: 500, pattern: "[a-zA-Z\\s]*" },
  { id: "location", label: "Location", type: "text", maxLength: 255 },
  { id: "ratePerDay", label: "Rate Per Day", type: "number" },
];

export default function OperationTheaterPage() {
  return (
    <MastersFormPage
      title="Masters - Lab Hospital Facility Masters - Operation Theater"
      cardTitle="Operation Theater Master"
      description=""
      fields={operationTheaterFields}
    />
  );
}

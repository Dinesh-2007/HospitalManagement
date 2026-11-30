import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const genericFields: MastersFormField[] = [
  {
    id: "genericCode",
    label: "Generic Code",
    type: "text",
    placeholder: "e.g. GEN001",
    maxLength: 50,
    pattern: "[a-zA-Z0-9]*",
  },
  {
    id: "genericName",
    label: "Generic / Molecule Name",
    type: "text",
    placeholder: "e.g. Paracetamol",
    maxLength: 255,
  },
  {
    id: "composition",
    label: "Standard Composition / Salt",
    type: "text",
    placeholder: "e.g. Paracetamol IP",
    maxLength: 500,
  },
  {
    id: "therapeuticCategory",
    label: "Therapeutic Category",
    type: "text",
    placeholder: "e.g. Analgesic / Antipyretic",
    maxLength: 200,
  },
  {
    id: "description",
    label: "Clinical Notes",
    type: "textarea",
    placeholder: "Optional notes or storage instructions",
  },
];

export default function GenericMasterPage() {
  return (
    <MastersFormPage
      title="Masters - Pharmacy Inventory Masters - Generic Master"
      cardTitle="Generic Master"
      description="Define standard generic molecules so multiple brand SKUs can share the same generic for easy doctor prescribing and pharmacist substitution."
      fields={genericFields}
    />
  );
}

import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const medicalCertificateFields: MastersFormField[] = [
  {
    id: "code",
    label: "Code",
    type: "number",
    placeholder: "Enter code",
    note: "Number",
  },
  {
    id: "description",
    label: "Description",
    type: "text",
    placeholder: "Enter description",
    maxLength: 120,
    note: "Free Text",
  },
  {
    id: "defaultMessage",
    label: "Default Message",
    type: "textarea",
    placeholder: "Enter default message",
    maxLength: 250,
    note: "Free Text",
    fullWidth: true,
  },
];

export default function MedicalCertificatePage() {
  return (
    <MastersFormPage
      title="Masters - Pharmacy Inventory Masters - Medical Certificate"
      cardTitle="Medical Certificate Master"
      description="Define medical certificate templates, default messages, and validity periods."
      fields={medicalCertificateFields}
    />
  );
}

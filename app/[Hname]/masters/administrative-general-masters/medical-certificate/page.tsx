import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const medicalCertificateFields: MastersFormField[] = [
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

export default function AdministrativeMedicalCertificatePage() {
  return (
    <MastersFormPage
      title="Masters - Administrative General Masters - Medical Certificate"
      cardTitle="Medical Certificate Master"
      description=""
      fields={medicalCertificateFields}
    />
  );
}

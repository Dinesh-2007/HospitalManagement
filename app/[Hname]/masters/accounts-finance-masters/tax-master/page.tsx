import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const taxFields: MastersFormField[] = [
  {
    id: "taxCode",
    label: "Tax Code",
    type: "text",
    placeholder: "e.g. GST5, GST12",
    maxLength: 50,
    pattern: "[a-zA-Z0-9]*",
  },
  {
    id: "taxName",
    label: "Tax Slab Name",
    type: "text",
    placeholder: "e.g. GST 5%, Essential Medicines 0%",
    maxLength: 150,
  },
  {
    id: "taxRate",
    label: "Tax / GST Rate % (Reference)",
    type: "number",
    placeholder: "e.g. 5",
    min: 0,
    max: 100,
    step: "0.01",
  },
  {
    id: "description",
    label: "Description",
    type: "text",
    placeholder: "Applicable category or HSN notes",
    maxLength: 255,
  },
  {
    id: "status",
    label: "Status",
    type: "select",
    options: ["Active", "Inactive"],
    defaultValue: "Active",
  },
];

export default function TaxMasterPage() {
  return (
    <MastersFormPage
      title="Masters - Accounts Finance Masters - Tax Master"
      cardTitle="Tax Master"
      description="Define standard reference GST / tax slabs. Actual tax calculations are performed in Pricing and Billing."
      fields={taxFields}
    />
  );
}

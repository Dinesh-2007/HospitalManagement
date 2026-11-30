import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const vendorFields: MastersFormField[] = [
  {
    id: "vendorCode",
    label: "Vendor Code",
    type: "text",
    placeholder: "e.g. VND001",
    maxLength: 50,
    pattern: "[a-zA-Z0-9]*",
  },
  {
    id: "vendorName",
    label: "Vendor / Supplier Name",
    type: "text",
    placeholder: "e.g. Apollo Medico Distributors",
    maxLength: 255,
  },
  {
    id: "contactPerson",
    label: "Contact Person",
    type: "text",
    placeholder: "Primary contact name",
    maxLength: 150,
  },
  {
    id: "phone",
    label: "Phone",
    type: "phone",
    placeholder: "Supplier phone number",
  },
  {
    id: "email",
    label: "Email",
    type: "text",
    placeholder: "billing@supplier.com",
    maxLength: 200,
  },
  {
    id: "gstNumber",
    label: "GST / Tax ID",
    type: "text",
    placeholder: "GSTIN or Tax Registration Number",
    maxLength: 50,
  },
  {
    id: "address",
    label: "Address",
    type: "textarea",
    placeholder: "Supplier address",
  },
  {
    id: "paymentTerms",
    label: "Payment Terms",
    type: "text",
    placeholder: "e.g. Net 30 Days, Cash on Delivery",
    maxLength: 100,
  },
  {
    id: "status",
    label: "Status",
    type: "select",
    options: ["Active", "Inactive"],
    defaultValue: "Active",
  },
];

export default function VendorMasterPage() {
  return (
    <MastersFormPage
      title="Masters - Pharmacy Inventory Masters - Vendor Master"
      cardTitle="Vendor Master"
      description="Manage medicine suppliers and wholesalers used during Stock-In (GRN) receipts."
      fields={vendorFields}
    />
  );
}

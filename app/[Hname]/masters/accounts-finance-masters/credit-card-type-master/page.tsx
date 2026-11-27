import {
  MastersFormPage,
  type MastersFormField,
} from "../../../../../components/masters-form-page";

const creditCardTypeFields: MastersFormField[] = [
  {
    id: "code",
    label: "Code",
    type: "text",
    pattern: "[a-zA-Z0-9]*",
    placeholder: "Enter code",
    note: "",
  },
  {
    id: "cardType",
    label: "Card Type",
    type: "text",
    pattern: "[a-zA-Z\\s]*",
    placeholder: "Enter card type",
    maxLength: 100,
    note: "",
  },
  {
    id: "serviceChargePercentage",
    label: "Service Charge %",
    type: "number",
    placeholder: "Enter service charge percentage",
    step: "0.01",
    note: "Number",
  },
];

export default function CreditCardTypeMasterPage() {
  return (
    <MastersFormPage
      title="Masters - Pharmacy Inventory Masters - Credit Card Type Master"
      cardTitle="Credit Card Type Master"
      description=""
      fields={creditCardTypeFields}
    />
  );
}

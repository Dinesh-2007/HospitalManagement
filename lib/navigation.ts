export type NavigationSection = {
  title: string;
  href?: string;
  items?: NavigationSection[];
  isAdminOnly?: boolean;
};

export const mastersData: NavigationSection[] = [
  {
    title: "Clinical Masters",
    href: "/masters/clinical-masters/symptoms",
    items: [
      { title: "Symptoms", href: "/masters/clinical-masters/symptoms" },
      { title: "Allergy", href: "/masters/clinical-masters/allergy" },
      { title: "Disease", href: "/masters/clinical-masters/disease" },
      { title: "Medicine Usage", href: "/masters/clinical-masters/medicine-usage" },
      { title: "Patient Type", href: "/masters/clinical-masters/patient-type" },
    ],
  },
  {
    title: "Consultant Doctor Management",
    href: "/masters/consultant-doctor-management/consultant-doctor",
    items: [
      { title: "Consultant Doctor", href: "/masters/consultant-doctor-management/consultant-doctor" },
      { title: "Consultant Doctor Schedule", href: "/masters/consultant-doctor-management/consultant-doctor-schedule" },
      { title: "Department Master", href: "/masters/consultant-doctor-management/department-master" },
      { title: "Consultation Fee Management", href: "/masters/consultant-doctor-management/consultation-fee-management" },
    ],
  },
  {
    title: "Lab Hospital Facility Masters",
    href: "/masters/lab-hospital-facility-masters/lab",
    items: [
      { title: "Lab", href: "/masters/lab-hospital-facility-masters/lab" },
      { title: "Building Master", href: "/masters/lab-hospital-facility-masters/building-master" },
      { title: "Floor Master", href: "/masters/lab-hospital-facility-masters/floor-master" },
      { title: "Ward", href: "/masters/lab-hospital-facility-masters/ward" },
      { title: "Room Type", href: "/masters/lab-hospital-facility-masters/room-type" },
      { title: "Room Purpose", href: "/masters/lab-hospital-facility-masters/room-purpose" },
      { title: "Room Master", href: "/masters/lab-hospital-facility-masters/room-master" },
      { title: "Bed Type", href: "/masters/lab-hospital-facility-masters/bed-type" },
      { title: "Operation Theater", href: "/masters/lab-hospital-facility-masters/operation-theater" },
      { title: "Equipment Master", href: "/masters/lab-hospital-facility-masters/equipment-master" },
      { title: "Assets", href: "/masters/pharmacy-inventory-masters/assets" },
    ],
  },
  {
    title: "Pharmacy Inventory Masters",
    href: "/masters/pharmacy-inventory-masters/generic-master",
    items: [
      { title: "Generic Master", href: "/masters/pharmacy-inventory-masters/generic-master" },
      { title: "Item Category", href: "/masters/pharmacy-inventory-masters/item-category" },
      { title: "Item UOM", href: "/masters/pharmacy-inventory-masters/item-uom" },
      { title: "Manufacturer", href: "/masters/pharmacy-inventory-masters/manufacturer" },
      { title: "Vendor Master", href: "/masters/pharmacy-inventory-masters/vendor-master" },
      { title: "Item Master", href: "/masters/pharmacy-inventory-masters/item-master" },
      { title: "Warehouse Master", href: "/masters/pharmacy-inventory-masters/warehouse-master" },
      { title: "Medicine Usage", href: "/masters/pharmacy-inventory-masters/medicine-usage" },
    ],
  },
  {
    title: "Accounts Finance Masters",
    href: "/masters/accounts-finance-masters/reason",
    items: [
      { title: "Ledger Type", href: "/masters/accounts-finance-masters/ledger-type" },
      { title: "Account Type", href: "/masters/accounts-finance-masters/account-type" },
      { title: "Ledger Master", href: "/masters/accounts-finance-masters/ledger-master" },
      { title: "Sub Ledger Master", href: "/masters/accounts-finance-masters/sub-ledger-master" },
      { title: "Credit Card Type Master", href: "/masters/accounts-finance-masters/credit-card-type-master" },
      { title: "Bank Master", href: "/masters/accounts-finance-masters/bank-master" },
      { title: "Currency", href: "/masters/accounts-finance-masters/currency" },
      { title: "Pay Mode", href: "/masters/accounts-finance-masters/pay-mode" },
      { title: "Payment Terms", href: "/masters/accounts-finance-masters/payment-terms" },
      { title: "Tax Master", href: "/masters/accounts-finance-masters/tax-master" },
      { title: "Service", href: "/masters/pharmacy-inventory-masters/service" },
    ],
  },
  {
    title: "Administrative General Masters",
    href: "/masters/administrative-general-masters/holiday-master",
    items: [
      { title: "Holiday Master", href: "/masters/administrative-general-masters/holiday-master" },
      { title: "Holiday Type", href: "/masters/administrative-general-masters/holiday-type" },
      { title: "Medical Certificate", href: "/masters/administrative-general-masters/medical-certificate" },
      { title: "Reason", href: "/masters/administrative-general-masters/reason" },
      { title: "Relationship", href: "/masters/administrative-general-masters/relationship" },
      { title: "Staff Master", href: "/masters/administrative-general-masters/staff-master" },
      { title: "Shift Master", href: "/masters/administrative-general-masters/shift-master" },
    ],
  },
];

export const navigation: NavigationSection[] = [
  {
    title: "Dashboard",
    href: "/dashboard",
    isAdminOnly: true,
  },
  {
    title: "Patients",
    items: [
      { title: "Patient Registration", href: "/patient-registration" },
      { title: "Patient Login", href: "/patient-login" },
      { title: "Check in", href: "/checkin" },
      { title: "Records", href: "/records" },
    ],
  },
  {
    title: "Appointments & Queue",
    items: [
      { title: "Schedule", href: "/doctor-schedule" },
      {
        title: "Queue Management",
        items: [
          { title: "Out Patient", href: "/queue-management/out-patient" },
          { title: "In Patient", href: "/queue-management/in-patient" },
        ],
      },
    ],
  },
  {
    title: "Clinical Management",
    items: [
      { title: "Patient Vitals", href: "/patient-vitals" },
      { title: "Doctor Consultation", href: "/doctor-consultation" },
      { title: "Care Plans", href: "/bed-management/care-plan" },
    ],
  },
  {
    title: "Pharmacy",
    items: [
      { title: "Inventory & Stock", href: "/pharmacy-inventory" },
      { title: "Pricing", href: "/pricing" },
      { title: "Pharmacy Dispensing", href: "/pharmacy-dispensing" },
      { title: "Discount Schema", href: "/discount-schema" },
    ],
  },
  {
    title: "Billing",
    items: [
      { title: "Consultation Billing", href: "/billing/consultation-billing" },
      { title: "Pharmacy Billing", href: "/billing/pharmacy-billing" },
      { title: "Discharge Billing", href: "/billing/discharge-billing" },
    ],
  },
  {
    title: "Bed & Facility Management",
    items: [
      { title: "Infrastructure Setup", href: "/bed-management/infrastructure" },
      { title: "Bed Allocation", href: "/bed-management/allocation" },
      { title: "Care Plan", href: "/bed-management/care-plan" },
      { title: "Clinical Discharge", href: "/bed-management/discharge" },
      { title: "Housekeeping", href: "/housekeeping" },
    ],
  },
  {
    title: "Resource Management",
    items: [
      { title: "Resource Dashboard", href: "/resource-management/dashboard" },
      { title: "Duty Roster", href: "/resource-management/duty-roster" },
      { title: "Leave Management", href: "/resource-management/leave-management" },
      { title: "Resource Reports", href: "/resource-management/reports" },
    ],
  },
  {
    title: "Reports",
    href: "/bed-management/reports",
  },
  {
    title: "Masters",
    href: "/masters",
  },
  {
    title: "Settings",
    href: "/settings",
    isAdminOnly: true,
  },
];

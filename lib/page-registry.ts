/**
 * Flat canonical list of navigable tenant pages for RBAC & SuperAdmin feature gates.
 * Keys are normalized paths (without the `/{Hname}` prefix) matching `lib/navigation.ts`.
 */

export type PageEntry = {
  key: string;
  label: string;
  group: string;
  subgroup?: string;
  isAdminOnly?: boolean;
};

export const PAGE_REGISTRY: PageEntry[] = [
  // Masters - Clinical Masters
  { key: "/masters/clinical-masters/symptoms", label: "Symptoms", group: "Masters", subgroup: "Clinical Masters" },
  { key: "/masters/clinical-masters/allergy", label: "Allergy", group: "Masters", subgroup: "Clinical Masters" },
  { key: "/masters/clinical-masters/disease", label: "Disease", group: "Masters", subgroup: "Clinical Masters" },
  { key: "/masters/clinical-masters/medicine-usage", label: "Medicine Usage (Clinical)", group: "Masters", subgroup: "Clinical Masters" },
  { key: "/masters/clinical-masters/patient-details", label: "Patient Details", group: "Masters", subgroup: "Clinical Masters" },
  { key: "/masters/clinical-masters/patient-type", label: "Patient Type", group: "Masters", subgroup: "Clinical Masters" },

  // Masters - Consultant Doctor Management
  { key: "/masters/consultant-doctor-management/consultant-doctor", label: "Consultant Doctor", group: "Masters", subgroup: "Consultant Doctor Management" },
  { key: "/masters/consultant-doctor-management/consultant-doctor-schedule", label: "Consultant Doctor Schedule", group: "Masters", subgroup: "Consultant Doctor Management" },
  { key: "/masters/consultant-doctor-management/department-master", label: "Department Master", group: "Masters", subgroup: "Consultant Doctor Management" },
  { key: "/masters/consultant-doctor-management/consultation-fee-management", label: "Consultation Fee Management", group: "Masters", subgroup: "Consultant Doctor Management" },

  // Masters - Lab Hospital Facility Masters
  { key: "/masters/lab-hospital-facility-masters/lab", label: "Lab", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/building-master", label: "Building Master", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/floor-master", label: "Floor Master", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/ward", label: "Ward", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/room-type", label: "Room Type", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/room-purpose", label: "Room Purpose", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/room-master", label: "Room Master", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/bed", label: "Bed", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/bed-type", label: "Bed Type", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/medicine-usage", label: "Medicine Usage (Facility)", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/operation-theater", label: "Operation Theater", group: "Masters", subgroup: "Lab Hospital Facility Masters" },
  { key: "/masters/lab-hospital-facility-masters/equipment-master", label: "Equipment Master", group: "Masters", subgroup: "Lab Hospital Facility Masters" },

  // Masters - Pharmacy Inventory Masters
  { key: "/masters/pharmacy-inventory-masters/hospital-master", label: "Hospital Master", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/generic-master", label: "Generic Master", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/item-category", label: "Item Category", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/item-uom", label: "Item UOM", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/manufacturer", label: "Manufacturer", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/vendor-master", label: "Vendor Master", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/item-master", label: "Item Master", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/medical-certificate", label: "Medical Certificate (Pharmacy)", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/medicine-usage", label: "Medicine Usage", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/service", label: "Service", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/warehouse-master", label: "Warehouse Master", group: "Masters", subgroup: "Pharmacy Inventory Masters" },
  { key: "/masters/pharmacy-inventory-masters/assets", label: "Assets", group: "Masters", subgroup: "Pharmacy Inventory Masters" },

  // Masters - Accounts Finance Masters
  { key: "/masters/accounts-finance-masters/ledger-type", label: "Ledger Type", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/account-type", label: "Account Type", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/ledger-master", label: "Ledger Master", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/sub-ledger-master", label: "Sub Ledger Master", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/credit-card-type-master", label: "Credit Card Type Master", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/bank-master", label: "Bank Master", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/currency", label: "Currency", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/pay-mode", label: "Pay Mode", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/payment-terms", label: "Payment Terms", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/tax-master", label: "Tax Master", group: "Masters", subgroup: "Accounts Finance Masters" },
  { key: "/masters/accounts-finance-masters/reason", label: "Reason (Accounts)", group: "Masters", subgroup: "Accounts Finance Masters" },

  // Masters - Administrative General Masters
  { key: "/masters/administrative-general-masters/holiday-master", label: "Holiday Master", group: "Masters", subgroup: "Administrative General Masters" },
  { key: "/masters/administrative-general-masters/holiday-type", label: "Holiday Type", group: "Masters", subgroup: "Administrative General Masters" },
  { key: "/masters/administrative-general-masters/medical-certificate", label: "Medical Certificate", group: "Masters", subgroup: "Administrative General Masters" },
  { key: "/masters/administrative-general-masters/reason", label: "Reason", group: "Masters", subgroup: "Administrative General Masters" },
  { key: "/masters/administrative-general-masters/relationship", label: "Relationship", group: "Masters", subgroup: "Administrative General Masters" },
  { key: "/masters/administrative-general-masters/staff-master", label: "Staff Master", group: "Masters", subgroup: "Administrative General Masters" },
  { key: "/masters/administrative-general-masters/shift-master", label: "Shift Master", group: "Masters", subgroup: "Administrative General Masters" },

  // Patient Flow
  { key: "/patient-login", label: "Patient Login", group: "Patient Flow" },
  { key: "/checkin", label: "Check In", group: "Patient Flow" },
  { key: "/patient-vitals", label: "Patient Vitals", group: "Patient Flow" },
  { key: "/patient-registration", label: "Patient Registration", group: "Patient Flow" },

  // Doctor
  { key: "/doctor-consultation", label: "Doctor Consultation", group: "Doctor" },
  { key: "/doctor-schedule", label: "Doctor Schedule", group: "Doctor" },

  // Pharmacy
  { key: "/pharmacy-inventory", label: "Inventory & Stock", group: "Pharmacy" },
  { key: "/pharmacy-dispensing", label: "Pharmacy Dispensing", group: "Pharmacy" },
  { key: "/pricing", label: "Pricing", group: "Pharmacy" },
  { key: "/discount-schema", label: "Discount Schema", group: "Pharmacy" },

  // Billing
  { key: "/billing/consultation-billing", label: "Consultation Billing", group: "Billing" },
  { key: "/billing/pharmacy-billing", label: "Pharmacy Billing", group: "Billing" },
  { key: "/billing/discharge-billing", label: "Discharge Billing", group: "Billing" },

  // Bed Management
  { key: "/bed-management/infrastructure", label: "Infrastructure Setup", group: "Bed Management" },
  { key: "/bed-management/allocation", label: "Bed Allocation", group: "Bed Management" },
  { key: "/bed-management/discharge", label: "Clinical Discharge", group: "Bed Management" },
  { key: "/bed-management/care-plan", label: "Care Plans", group: "Bed Management" },
  { key: "/housekeeping", label: "Housekeeping", group: "Bed Management" },
  { key: "/bed-management/reports", label: "Reports", group: "Bed Management" },

  // Queue Management
  { key: "/queue-management/out-patient", label: "Out Patient", group: "Queue Management" },
  { key: "/queue-management/in-patient", label: "In Patient", group: "Queue Management" },

  // Resource Management - Pages
  { key: "/resource-management/dashboard", label: "View Resource Dashboard", group: "Resource Management", subgroup: "Pages" },
  { key: "/resource-management/duty-roster", label: "View Duty Roster", group: "Resource Management", subgroup: "Pages" },
  { key: "/resource-management/leave-management", label: "View Leave Management", group: "Resource Management", subgroup: "Pages" },
  { key: "/resource-management/reports", label: "View Resource Reports", group: "Resource Management", subgroup: "Pages" },

  // Resource Management - Granular Action Permissions
  { key: "/resource-management/actions/create-duty", label: "Create Duty Assignments", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/modify-duty", label: "Modify Duty Assignments", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/bulk-assign", label: "Bulk Assign Duties", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/publish-roster", label: "Publish Roster", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/staffing-requirements", label: "Configure Staffing Requirements", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/manage-shifts", label: "Manage Shift Master", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/record-leave", label: "Record Leave", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/manage-leave", label: "Modify or Cancel Leave", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/assign-replacement", label: "Assign Replacement Staff", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/export-reports", label: "Export Resource Reports", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/staff-create", label: "Create Staff (Staff Master)", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/staff-edit", label: "Edit Staff (Staff Master)", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/staff-deactivate", label: "Deactivate Staff (Staff Master)", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/staff-categories", label: "Manage Staff Categories", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/staff-sync-doctors", label: "Synchronize Doctors", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/shift-create", label: "Create Shift (Shift Master)", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/shift-edit", label: "Edit Shift (Shift Master)", group: "Resource Management", subgroup: "Action Permissions" },
  { key: "/resource-management/actions/shift-deactivate", label: "Deactivate Shift (Shift Master)", group: "Resource Management", subgroup: "Action Permissions" },

  // Records
  { key: "/records", label: "Records", group: "Records" },
  { key: "/patient-history", label: "Patient History", group: "Records" },

  // Administration (Admin Only)
  { key: "/dashboard", label: "Admin Dashboard", group: "Administration", isAdminOnly: true },
  { key: "/manage-users", label: "Manage Users", group: "Administration", isAdminOnly: true },
  { key: "/settings", label: "Settings", group: "Administration", isAdminOnly: true },
];

export const PAGE_REGISTRY_MAP: Map<string, PageEntry> = new Map(
  PAGE_REGISTRY.map((p) => [p.key, p]),
);

export const VALID_ASSIGNABLE_PAGE_KEYS: ReadonlySet<string> = new Set(
  PAGE_REGISTRY.filter((p) => !p.isAdminOnly).map((p) => p.key),
);

export function sanitizeAssignablePageKeys(keys: string[]): string[] {
  const seen = new Set<string>();
  const sanitized: string[] = [];
  for (const raw of keys) {
    const clean = raw.trim();
    if (!clean || !VALID_ASSIGNABLE_PAGE_KEYS.has(clean) || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    sanitized.push(clean);
  }
  return sanitized;
}

export const PAGE_GROUPS: string[] = [
  "Masters",
  "Patient Flow",
  "Doctor",
  "Pharmacy",
  "Billing",
  "Bed Management",
  "Resource Management",
  "Queue Management",
  "Records",
  "Administration",
];

export function getAssignablePages(): Record<string, Record<string, PageEntry[]>> {
  const result: Record<string, Record<string, PageEntry[]>> = {};

  for (const page of PAGE_REGISTRY) {
    if (page.isAdminOnly) continue;
    const group = page.group;
    const subgroup = page.subgroup ?? "__root__";
    if (!result[group]) result[group] = {};
    if (!result[group][subgroup]) result[group][subgroup] = [];
    result[group][subgroup].push(page);
  }

  return result;
}

export function findPageByPath(pathname: string): PageEntry | undefined {
  if (PAGE_REGISTRY_MAP.has(pathname)) {
    return PAGE_REGISTRY_MAP.get(pathname);
  }

  let best: PageEntry | undefined;
  for (const entry of PAGE_REGISTRY) {
    if (pathname === entry.key || pathname.startsWith(`${entry.key}/`)) {
      if (!best || entry.key.length > best.key.length) {
        best = entry;
      }
    }
  }
  return best;
}

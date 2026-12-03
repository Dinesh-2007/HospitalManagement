import { z } from "zod";

const nonEmptyString = (label: string) =>
  z.string().trim().min(1, `${label} is required.`);

const optionalString = z.string().optional();
const optionalNullableString = z.string().nullable().optional();
const optionalId = z.union([z.number(), z.string()]).optional();
const positiveInt = z.coerce.number().int().positive("A valid positive id is required.");
const nullablePositiveInt = z.preprocess(
  (val) => (val === "" ? null : val),
  z.coerce.number().int().positive().nullable().optional(),
);
const numericInput = z.union([z.number(), z.string()]).optional();

export const manageUsersCreateSchema = z
  .object({
    username: nonEmptyString("Username"),
    password: nonEmptyString("Password"),
    role: z.string().trim().min(1).default("User"),
    role_id: nullablePositiveInt,
  })
  .loose();

export const manageUsersUpdateSchema = z
  .object({
    id: positiveInt,
    password: z.string().optional(),
    role: z.string().trim().min(1).optional(),
    role_id: nullablePositiveInt,
  })
  .loose();

export const manageUsersDeleteSchema = z
  .object({
    id: positiveInt,
  })
  .loose();

export const patientAuthPostSchema = z
  .object({
    action: z.enum(["signin", "signup", "add_family_member"]).optional(),
    phone: optionalString,
    name: optionalString,
    patient: z.record(z.string(), z.unknown()).optional(),
  })
  .loose();

export const patientAuthPutSchema = z
  .object({
    id: z.coerce.number().int().positive().optional(),
    phone: optionalString,
    name: optionalString,
    patient: z.record(z.string(), z.unknown()).optional(),
  })
  .loose();

export const patientAuthDeleteSchema = z
  .object({
    id: positiveInt,
  })
  .loose();

export const billingCreateSchema = z
  .object({
    patientName: optionalString,
    patientPhone: optionalNullableString,
    tokenNumber: optionalString,
    billingType: optionalString,
    subtotal: z.coerce.number().min(0, "Subtotal cannot be negative.").optional(),
    registrationFee: z.coerce
      .number()
      .min(0, "Additional / registration fee cannot be negative.")
      .optional(),
    taxAmount: z.coerce
      .number()
      .min(0, "Tax amount cannot be negative.")
      .optional(),
    discountAmount: z.coerce
      .number()
      .min(0, "Discount amount cannot be negative.")
      .optional(),
    payableAmount: z.coerce
      .number()
      .min(0, "Payable amount cannot be negative.")
      .optional(),
    paymentStatus: z.enum(["Paid", "Pending", "Cancelled"]).optional(),
    paymentMethod: optionalNullableString,
    transactionId: optionalNullableString,
    doctorName: optionalNullableString,
    consultationType: optionalNullableString,
    consultationFee: z.coerce.number().min(0).optional(),
    feeMasterId: nullablePositiveInt,
    consultationDate: optionalNullableString,
    details: z.unknown().optional(),
    remarks: optionalNullableString,
    patientId: optionalNullableString,
  })
  .loose();

export const billingUpdatePaymentSchema = z
  .object({
    id: positiveInt,
    paymentStatus: z.enum(["Paid", "Pending", "Cancelled"]),
    paymentMethod: optionalNullableString,
    transactionId: optionalNullableString,
  })
  .loose();

export const checkInSchema = z
  .object({
    patientName: optionalString,
    patientPhone: optionalString,
    department: optionalString,
    doctor: optionalString,
    patientId: optionalString,
    consultationType: optionalString,
    isWalkIn: z.boolean().optional(),
    appointmentId: optionalId,
    appointmentDate: optionalString,
    appointmentTime: optionalString,
    hasAttendant: z.boolean().optional(),
    attendantName: optionalString,
    attendantPhone: optionalString,
    attendantGender: optionalString,
    attendantRelation: optionalString,
  })
  .loose();

export const dispenseItemSchema = z
  .object({
    itemCode: optionalString,
    medicineName: nonEmptyString("Medicine name"),
    genericName: optionalString,
    manufacturer: optionalString,
    strength: optionalString,
    saleUom: optionalString,
    batchId: z.coerce.number().int().positive().nullable().optional(),
    batchNo: optionalString,
    expiryDate: optionalString,
    prescribedQty: z.coerce.number().min(0).optional().default(0),
    receivedQty: z.coerce.number().min(0).optional().default(0),
    perUnitPrice: z.coerce.number().min(0).optional().default(0),
    taxPercent: z.coerce.number().min(0).max(100).optional().default(0),
    taxAmount: z.coerce.number().min(0).optional().default(0),
    taxInclusive: z.boolean().optional().default(false),
    lineSubtotal: z.coerce.number().min(0).optional().default(0),
    medicineAmount: z.coerce.number().min(0).optional().default(0),
    substitutedFrom: optionalString,
  })
  .loose();

export const dispenseCreateSchema = z
  .object({
    mode: z.enum(["consultation", "pharmacy_only"]).optional(),
    tokenNumber: optionalString,
    warehouseName: optionalString,
    patientName: nonEmptyString("Patient name"),
    patientPhone: optionalString,
    patientDob: optionalString,
    paymentStatus: optionalString,
    billingAmount: numericInput,
    medicineLines: optionalString,
    items: z.array(dispenseItemSchema).optional(),
    sourceDispensingId: z.coerce.number().int().positive().nullable().optional(),
  })
  .loose();

export const dispenseReturnItemSchema = z
  .object({
    itemCode: optionalString,
    medicineName: nonEmptyString("Medicine name"),
    batchId: z.coerce.number().int().positive().nullable().optional(),
    batchNo: optionalString,
    returnQty: z.coerce.number().positive("Return quantity must be greater than zero."),
    perUnitPrice: z.coerce.number().min(0).optional().default(0),
    taxPercent: z.coerce.number().min(0).max(100).optional().default(0),
    taxAmount: z.coerce.number().min(0).optional().default(0),
    refundAmount: z.coerce.number().min(0).optional().default(0),
  })
  .loose();

export const dispenseReturnSchema = z
  .object({
    dispensingId: positiveInt,
    invoiceNumber: optionalString,
    reason: optionalString,
    items: z.array(dispenseReturnItemSchema).min(1, "Select at least one medicine to return."),
  })
  .loose();

export const inventoryGrnLineSchema = z
  .object({
    itemCode: nonEmptyString("Item code"),
    itemName: nonEmptyString("Item name"),
    genericName: optionalString,
    manufacturer: optionalString,
    purchaseUom: optionalString,
    saleUom: optionalString,
    conversionFactor: z.coerce.number().positive("Conversion factor must be positive.").default(1),
    batchNo: nonEmptyString("Batch number"),
    expiryDate: optionalNullableString,
    purchaseQty: z.coerce.number().positive("Purchase quantity must be greater than zero."),
    purchaseCost: z.coerce.number().min(0, "Purchase cost cannot be negative."),
    mrp: z.coerce.number().min(0, "MRP cannot be negative.").default(0),
    taxPercent: z.coerce.number().min(0).max(100).default(0),
  })
  .loose();

export const inventoryGrnSchema = z
  .object({
    warehouseName: nonEmptyString("Warehouse"),
    vendorName: nonEmptyString("Vendor"),
    invoiceNumber: optionalString,
    receivedDate: optionalString,
    notes: optionalString,
    lines: z.array(inventoryGrnLineSchema).min(1, "Add at least one medicine line."),
  })
  .loose();

export const inventoryAdjustSchema = z
  .object({
    batchId: positiveInt,
    qtyChange: z.coerce
      .number()
      .refine((v) => Number.isFinite(v) && v !== 0, "Adjustment quantity cannot be zero."),
    reason: nonEmptyString("Adjustment reason"),
  })
  .loose();

export const pricingRuleInputSchema = z
  .object({
    productCode: nonEmptyString("Product code"),
    productName: nonEmptyString("Product name"),
    productType: optionalString,
    genericName: optionalString,
    manufacturer: optionalString,
    strength: optionalString,
    saleUom: optionalString,
    pricingMode: z.enum(["cost_plus", "mrp_inclusive"]).default("cost_plus"),
    baseCost: z.coerce.number().min(0).default(0),
    mrp: z.coerce.number().min(0).default(0),
    marginType: z.enum(["percentage", "amount"]).default("percentage"),
    marginValue: z.coerce.number().min(0).default(0),
    taxPercent: z.coerce.number().min(0).max(100).default(0),
    sellingPrice: z.coerce.number().min(0).optional(),
    effectiveDate: nonEmptyString("Effective date"),
    expiresAt: optionalNullableString,
  })
  .loose();

export const pricingSaveSchema = z
  .object({
    rules: z.array(pricingRuleInputSchema).min(1, "Select at least one product row before saving pricing."),
  })
  .loose();

export const pricingDeactivateSchema = z
  .object({
    id: positiveInt,
  })
  .loose();

export const vitalsSaveSchema = z
  .object({
    patientId: optionalId,
    patientName: optionalString,
    dob: optionalString,
    age: numericInput,
    gender: optionalString,
    heightCm: numericInput,
    weightKg: numericInput,
    temperature: numericInput,
    pulseRate: numericInput,
    respiratoryRate: numericInput,
    systolicBp: numericInput,
    diastolicBp: numericInput,
    spo2: numericInput,
    bloodSugar: numericInput,
    remarks: optionalString,
    status: optionalString,
    appointmentId: optionalId,
  })
  .loose();

export const doctorProfileUpsertSchema = z
  .object({
    username: optionalNullableString,
    doctor_id: optionalNullableString,
    doctor_code: optionalNullableString,
  })
  .loose();

const formFieldSchema = z.object({
  id: nonEmptyString("Field id"),
  type: z.enum([
    "text",
    "number",
    "select",
    "multiselect",
    "checkbox",
    "display",
    "datetime-local",
    "date",
    "time",
    "textarea",
    "phone",
  ]),
});

export const formsCreateSchema = z
  .object({
    cardTitle: optionalString,
    fields: z.array(formFieldSchema).min(1, "No fields were provided for this form."),
    values: z.record(z.string(), z.unknown()),
  })
  .loose();

export const formsUpdateSchema = z
  .object({
    id: positiveInt,
    cardTitle: optionalString,
    fields: z.array(formFieldSchema).min(1, "No fields were provided for this form."),
    values: z.record(z.string(), z.unknown()),
  })
  .loose();

export const formsDeleteSchema = z
  .object({
    id: positiveInt,
  })
  .loose();

export const appointmentCreateSchema = z
  .object({
    appointmentId: optionalId,
    appointmentDate: optionalString,
    appointmentDay: optionalString,
    department: optionalString,
    doctor: optionalString,
    consultationType: optionalString,
    patientId: optionalString,
    patientName: optionalString,
    patientPhone: optionalString,
    appointmentTime: optionalString,
    timeSlotMinutes: numericInput,
    reason: optionalString,
  })
  .loose();

export const appointmentTransferSchema = z
  .object({
    appointmentId: optionalId,
    department: optionalString,
    transferToDoctor: nonEmptyString("Target doctor"),
    transferredByName: optionalString,
    transferredByUsername: optionalString,
  })
  .loose();

export const appointmentUpdateSchema = z
  .object({
    id: z.coerce.number().int().positive().optional(),
    appointmentId: optionalId,
    status: optionalString,
    appointmentDate: optionalString,
    appointmentDay: optionalString,
    department: optionalString,
    doctor: optionalString,
    consultationType: optionalString,
    patientId: optionalString,
    patientName: optionalString,
    patientPhone: optionalString,
    appointmentTime: optionalString,
    timeSlotMinutes: numericInput,
    reason: optionalString,
  })
  .loose();

export const appointmentCancelSchema = z
  .object({
    appointmentId: optionalId,
    patientId: optionalString,
    department: optionalString,
    doctor: optionalString,
    cancelledByRole: optionalString,
    cancelledByName: optionalString,
    cancelledByUsername: optionalString,
    cancellationReason: optionalString,
  })
  .loose();

export const infrastructurePostSchema = z
  .object({
    action: nonEmptyString("action"),
  })
  .loose();

export const roleCreateSchema = z
  .object({
    name: nonEmptyString("Role name"),
    description: z.string().optional().default(""),
  })
  .loose();

export const roleUpdateSchema = z
  .object({
    id: positiveInt,
    name: nonEmptyString("Role name"),
    description: z.string().optional().default(""),
  })
  .loose();

export const roleDeleteSchema = z
  .object({
    id: positiveInt,
  })
  .loose();

export const rolePermissionsUpdateSchema = z
  .object({
    pageKeys: z.array(z.string()),
  })
  .loose();

export const userOverridesUpdateSchema = z
  .object({
    userId: positiveInt,
    pageKeys: z.array(z.string()).optional(),
    allowKeys: z.array(z.string()).optional(),
    denyKeys: z.array(z.string()).optional(),
  })
  .loose();

export const superAdminAuthSchema = z
  .object({
    username: nonEmptyString("Username"),
    password: nonEmptyString("Password"),
  })
  .loose();

export const superAdminPageGroupCreateSchema = z
  .object({
    name: nonEmptyString("Group name"),
    description: z.string().optional().default(""),
    pageKeys: z.array(z.string()).optional().default([]),
  })
  .loose();

export const superAdminPageGroupUpdateSchema = z
  .object({
    id: positiveInt,
    name: nonEmptyString("Group name"),
    description: z.string().optional().default(""),
    pageKeys: z.array(z.string()).optional().default([]),
  })
  .loose();

export const superAdminPageGroupDeleteSchema = z
  .object({
    id: positiveInt,
  })
  .loose();

export const superAdminTenantCreateSchema = z
  .object({
    hospitalName: nonEmptyString("Hospital name"),
    adminMail: nonEmptyString("Admin email"),
    password: nonEmptyString("Password"),
    creatorName: optionalString,
    siteName: nonEmptyString("Site name"),
    phoneNumber: optionalString,
    country: optionalString,
    timezone: optionalString,
    currencyCode: optionalString,
    currencyName: optionalString,
    currencySymbol: optionalString,
    maxUsers: nullablePositiveInt,
    notes: optionalNullableString,
    featureKeys: z.array(z.string()).optional(),
  })
  .loose();

export const superAdminTenantFeaturesUpdateSchema = z
  .object({
    pageKeys: z.array(z.string()),
  })
  .loose();

export const superAdminTenantSettingsUpdateSchema = z
  .object({
    is_enabled: z.boolean().optional(),
    max_users: nullablePositiveInt,
    notes: optionalNullableString,
  })
  .loose();

export const superAdminTenantUpdateSchema = z
  .object({
    hospitalName: optionalString,
    adminMail: optionalString,
    phoneNumber: optionalString,
    country: optionalNullableString,
    timezone: optionalString,
    currencyCode: optionalString,
    currencyName: optionalString,
    currencySymbol: optionalString,
  })
  .loose();

export const superAdminTenantDeleteSchema = z
  .object({
    dropDatabase: z.boolean().optional(),
  })
  .loose();

export const superAdminResetPasswordSchema = z
  .object({
    newPassword: z
      .string()
      .trim()
      .min(8, "Password must be at least 8 characters."),
  })
  .loose();

export const superAdminCreateSchema = z
  .object({
    username: nonEmptyString("Username"),
    password: z
      .string()
      .trim()
      .min(8, "Password must be at least 8 characters."),
  })
  .loose();

export const superAdminChangePasswordSchema = z
  .object({
    currentPassword: nonEmptyString("Current password"),
    newPassword: z
      .string()
      .trim()
      .min(8, "New password must be at least 8 characters."),
  })
  .loose();

export const superAdminDeleteSchema = z
  .object({
    id: positiveInt,
  })
  .loose();

export const consultationFeeCreateSchema = z
  .object({
    doctorId: positiveInt,
    consultationType: nonEmptyString("Consultation type"),
    consultationFee: z.coerce
      .number()
      .positive("Consultation fee must be greater than zero."),
    activeFrom: nonEmptyString("Active From date"),
    inactiveFrom: z.string().trim().nullable().optional(),
    status: z.enum(["Active", "Inactive"]).optional(),
    remarks: optionalNullableString,
    supersedeOpenEnded: z.boolean().optional(),
  })
  .loose();

export const consultationFeeUpdateSchema = consultationFeeCreateSchema.extend({
  id: positiveInt,
});

export const consultationFeePatchSchema = z
  .object({
    id: positiveInt,
    status: z.enum(["Active", "Inactive"]),
  })
  .loose();

export const mealScheduleSlotSchema = z.object({
  id: z.string().trim().min(1),
  time: z.string().trim(),
  mealSlot: z.string().trim(),
  menuItems: z.string().trim().default(""),
  notes: z.string().trim().optional(),
  enabled: z.boolean().default(true),
});

export const mealPlanSaveSchema = z
  .object({
    id: positiveInt.optional(),
    patientId: nonEmptyString("Patient ID"),
    dietType: nonEmptyString("Diet Type"),
    startDate: nonEmptyString("Meal Plan Start Date"),
    endDate: z.string().trim().nullable().optional(),
    foodAllergies: z.array(z.string().trim()).optional(),
    specialInstructions: optionalNullableString,
    prescribedBy: nonEmptyString("Prescribed By"),
    dailySchedule: z.array(mealScheduleSlotSchema).optional(),
    status: z.enum(["Active", "Completed", "Cancelled"]).optional(),
  })
  .loose();

export const mealPlanTemplateSaveSchema = z
  .object({
    action: z.literal("save_template"),
    slots: z.array(mealScheduleSlotSchema).min(1, "At least one schedule slot is required."),
  })
  .loose();

export const mealPlanStatusPatchSchema = z
  .object({
    id: positiveInt,
    status: z.enum(["Active", "Completed", "Cancelled"]),
  })
  .loose();

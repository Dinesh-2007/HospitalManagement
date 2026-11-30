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
    action: z.enum(["signin", "signup"]).optional(),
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
    patientPhone: optionalString,
    tokenNumber: optionalString,
    billingType: optionalString,
    subtotal: z.coerce.number().optional(),
    registrationFee: z.coerce.number().optional(),
    taxAmount: z.coerce.number().optional(),
    discountAmount: z.coerce.number().optional(),
    payableAmount: z.coerce.number().optional(),
    paymentStatus: optionalString,
    paymentMethod: optionalString,
    transactionId: optionalString,
    doctorName: optionalString,
    consultationType: optionalString,
    consultationFee: z.coerce.number().optional(),
    feeMasterId: nullablePositiveInt,
    consultationDate: optionalString,
    details: z.unknown().optional(),
    remarks: optionalString,
    patientId: optionalString,
  })
  .loose();

export const billingUpdatePaymentSchema = z
  .object({
    id: positiveInt,
    paymentStatus: nonEmptyString("paymentStatus"),
    paymentMethod: optionalString,
    transactionId: optionalString,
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

export const dispenseCreateSchema = z
  .object({
    patientName: nonEmptyString("Patient name"),
    patientPhone: optionalString,
    patientDob: optionalString,
    paymentStatus: optionalString,
    billingAmount: numericInput,
    medicineLines: optionalString,
    sourceDispensingId: z.coerce.number().int().positive().nullable().optional(),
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

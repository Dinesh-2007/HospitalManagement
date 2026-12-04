import { z } from "zod";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_RE = /^\d{2}:\d{2}(:\d{2})?$/;

export const staffCategorySchema = z.object({
  id: z.number().int().positive().optional(),
  code: z.string().trim().min(1, "Category code is required").max(40),
  name: z.string().trim().min(1, "Category name is required").max(100),
  description: z.string().trim().max(300).optional().nullable(),
  displayOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
});

export const staffMasterSchema = z.object({
  id: z.number().int().positive().optional(),
  staffCode: z.string().trim().max(50).optional(),
  staffName: z.string().trim().min(1, "Staff name is required").max(150),
  categoryId: z.number().int().positive("Valid staff category is required"),
  designation: z.string().trim().max(120).optional().nullable(),
  primaryDepartmentId: z.number().int().positive().optional().nullable(),
  eligibleDepartmentIds: z.array(z.number().int().positive()).default([]),
  employmentType: z
    .enum(["Full-Time", "Part-Time", "Contract", "Visiting", "On-Call", "Not Configured"])
    .default("Full-Time"),
  phone: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email("Invalid email").or(z.literal("")).optional().nullable(),
  isActive: z.boolean().default(true),
  linkedUserId: z.number().int().positive().optional().nullable(),
  consultantDoctorId: z.number().int().positive().optional().nullable(),
  maxWeeklyHours: z.number().min(1).max(168).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const shiftMasterSchema = z.object({
  id: z.number().int().positive().optional(),
  shiftCode: z.string().trim().min(1, "Shift code is required").max(15),
  shiftName: z.string().trim().min(1, "Shift name is required").max(80),
  startTime: z.string().trim().regex(TIME_HM_RE, "Start time must be HH:MM"),
  endTime: z.string().trim().regex(TIME_HM_RE, "End time must be HH:MM"),
  breakMinutes: z.number().int().min(0).max(240).default(0),
  color: z.string().trim().min(3).max(30).default("#3B82F6"),
  displayOrder: z.number().int().min(0).max(999).default(1),
  isActive: z.boolean().default(true),
  applyToFutureAssignments: z.boolean().optional().default(false),
});

export const staffingRequirementSchema = z.object({
  id: z.number().int().positive().optional(),
  departmentId: z.number().int().positive("Department is required"),
  categoryId: z.number().int().positive("Staff category is required"),
  shiftId: z.number().int().positive("Shift is required"),
  requiredCount: z.number().int().min(0, "Required count cannot be negative").max(500),
  dayOfWeek: z.string().trim().min(1).max(120).default("ALL"),
  wardId: z.number().int().positive().optional().nullable(),
  effectiveFrom: z.string().trim().regex(ISO_DATE_RE, "Effective From must be YYYY-MM-DD"),
  effectiveTo: z
    .string()
    .trim()
    .regex(ISO_DATE_RE, "Effective To must be YYYY-MM-DD")
    .or(z.literal(""))
    .optional()
    .nullable(),
  isActive: z.boolean().default(true),
});

export const copyRequirementsSchema = z.object({
  sourceDepartmentId: z.number().int().positive(),
  targetDepartmentIds: z.array(z.number().int().positive()).min(1),
  effectiveFrom: z.string().trim().regex(ISO_DATE_RE),
  overwriteExisting: z.boolean().default(false),
});

export const dutyAssignmentUpsertSchema = z.object({
  assignmentId: z.number().int().positive().optional(),
  staffId: z.number().int().positive(),
  dutyDate: z.string().trim().regex(ISO_DATE_RE),
  entryType: z.enum(["SHIFT", "WEEKLY_OFF"]).default("SHIFT"),
  departmentId: z.number().int().positive().optional().nullable(),
  shiftId: z.number().int().positive().optional().nullable(),
  wardName: z.string().trim().max(100).optional().nullable(),
  remarks: z.string().trim().max(300).optional().nullable(),
  expectedVersion: z.number().int().positive().optional(),
  reason: z.string().trim().max(300).optional().nullable(),
});

export const bulkAssignSchema = z.object({
  staffIds: z.array(z.number().int().positive()).min(1, "Select at least one staff member"),
  dates: z.array(z.string().trim().regex(ISO_DATE_RE)).min(1, "Select at least one date"),
  action: z
    .enum(["assign_shift", "mark_off", "change_department", "remove"])
    .default("assign_shift"),
  departmentId: z.number().int().positive().optional().nullable(),
  shiftId: z.number().int().positive().optional().nullable(),
  remarks: z.string().trim().max(300).optional().nullable(),
  previewOnly: z.boolean().default(false),
  conflictResolution: z.enum(["skip_conflicts", "overwrite_existing"]).default("skip_conflicts"),
});

export const copyPreviousWeekSchema = z.object({
  sourceWeekStart: z.string().trim().regex(ISO_DATE_RE),
  targetWeekStart: z.string().trim().regex(ISO_DATE_RE),
  departmentId: z.number().int().positive().optional().nullable(),
  categoryId: z.number().int().positive().optional().nullable(),
  previewOnly: z.boolean().default(false),
  skipConflicts: z.boolean().default(true),
});

export const publishRosterSchema = z.object({
  periodType: z.enum(["week", "month"]),
  startDate: z.string().trim().regex(ISO_DATE_RE),
  endDate: z.string().trim().regex(ISO_DATE_RE),
  shortageAckReason: z.string().trim().max(400).optional().nullable(),
  previewOnly: z.boolean().default(false),
});

export const leaveCreateSchema = z.object({
  staffId: z.number().int().positive("Staff member is required"),
  leaveTypeId: z.number().int().positive("Leave type is required"),
  fromDate: z.string().trim().regex(ISO_DATE_RE),
  toDate: z.string().trim().regex(ISO_DATE_RE),
  isPartial: z.boolean().default(false),
  startTime: z.string().trim().regex(TIME_HM_RE).optional().nullable(),
  endTime: z.string().trim().regex(TIME_HM_RE).optional().nullable(),
  reason: z.string().trim().max(400).optional().nullable(),
});

export const leaveReplacementSchema = z.object({
  assignmentId: z.number().int().positive(),
  replacementStaffId: z.number().int().positive(),
  remarks: z.string().trim().max(300).optional().nullable(),
});

export const policySettingsSchema = z.object({
  maxDailyDutyHours: z.number().min(1).max(24).optional().nullable(),
  maxWeeklyDutyHours: z.number().min(1).max(168).optional().nullable(),
  minRestHours: z.number().min(0).max(48).default(8),
  maxConsecutiveDays: z.number().int().min(1).max(31).optional().nullable(),
  allowMultipleShiftsPerDay: z.boolean().default(false),
  allowPublishWithShortage: z.boolean().default(true),
});

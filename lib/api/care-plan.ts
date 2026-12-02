import { apiRequest, tenantApiUrl } from "@/lib/api/client";

export type MealScheduleSlotDto = {
  id: string;
  time: string;
  mealSlot: string;
  menuItems: string;
  notes?: string;
  enabled: boolean;
};

export type ActiveInpatientDto = {
  patientId: string;
  patientName: string;
  patientPhone: string;
  admissionNumber: string;
  bedAllocationId: number | null;
  buildingName: string;
  floorName: string;
  departmentName: string;
  wardName: string;
  roomName: string;
  bedName: string;
  wardRoomBed: string;
  doctorName: string;
  allocatedAt: string | null;
  knownAllergies: string[];
  source: "bed_allocation" | "ip_consultation";
};

export type MealPlanDoctorDto = {
  id: number;
  code: string;
  name: string;
  department: string;
};

export type InpatientMealPlanDto = {
  id: number;
  patient_id: string;
  patient_name: string;
  patient_phone: string | null;
  admission_number: string;
  bed_allocation_id: number | null;
  ward_name: string | null;
  room_name: string | null;
  bed_name: string | null;
  doctor_name: string | null;
  diet_type: string;
  start_date: string;
  end_date: string | null;
  food_allergies: string[];
  special_instructions: string | null;
  prescribed_by: string;
  daily_schedule: MealScheduleSlotDto[];
  status: string;
  computed_status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type MealPlanInitResponse = {
  todayDate: string;
  inpatients: ActiveInpatientDto[];
  doctors: MealPlanDoctorDto[];
  allergyOptions: string[];
  hospitalScheduleTemplate: MealScheduleSlotDto[];
  mealPlans: InpatientMealPlanDto[];
};

export type CheckInpatientResponse = {
  verified: boolean;
  inpatient: ActiveInpatientDto | null;
  matches: ActiveInpatientDto[];
  patientFound: boolean;
  reason: string;
};

export async function fetchMealPlanInitApi(
  hname: string,
  filters?: { search?: string; status?: string; dietType?: string },
): Promise<MealPlanInitResponse> {
  const params = new URLSearchParams({ action: "init" });
  if (filters?.search) params.set("search", filters.search);
  if (filters?.status && filters.status !== "All") {
    params.set("status", filters.status);
  }
  if (filters?.dietType && filters.dietType !== "All") {
    params.set("dietType", filters.dietType);
  }
  return apiRequest<MealPlanInitResponse>(
    tenantApiUrl(hname, `/care-plan?${params.toString()}`),
    { cache: "no-store" },
  );
}

export async function checkInpatientEligibilityApi(
  hname: string,
  query: string,
): Promise<CheckInpatientResponse> {
  const params = new URLSearchParams({
    action: "check-inpatient",
    query,
  });
  return apiRequest<CheckInpatientResponse>(
    tenantApiUrl(hname, `/care-plan?${params.toString()}`),
    { cache: "no-store" },
  );
}

export async function createMealPlanApi(
  hname: string,
  payload: {
    patientId: string;
    dietType: string;
    startDate: string;
    endDate?: string | null;
    foodAllergies?: string[];
    specialInstructions?: string | null;
    prescribedBy: string;
    dailySchedule: MealScheduleSlotDto[];
    status?: "Active" | "Completed" | "Cancelled";
  },
): Promise<{ row: InpatientMealPlanDto }> {
  return apiRequest<{ row: InpatientMealPlanDto }>(
    tenantApiUrl(hname, "/care-plan"),
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function updateMealPlanApi(
  hname: string,
  payload: {
    id: number;
    patientId: string;
    dietType: string;
    startDate: string;
    endDate?: string | null;
    foodAllergies?: string[];
    specialInstructions?: string | null;
    prescribedBy: string;
    dailySchedule: MealScheduleSlotDto[];
    status?: "Active" | "Completed" | "Cancelled";
  },
): Promise<{ row: InpatientMealPlanDto }> {
  return apiRequest<{ row: InpatientMealPlanDto }>(
    tenantApiUrl(hname, "/care-plan"),
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export async function saveMealScheduleTemplateApi(
  hname: string,
  slots: MealScheduleSlotDto[],
): Promise<{ slots: MealScheduleSlotDto[] }> {
  return apiRequest<{ slots: MealScheduleSlotDto[] }>(
    tenantApiUrl(hname, "/care-plan"),
    {
      method: "POST",
      body: JSON.stringify({ action: "save_template", slots }),
    },
  );
}

export async function updateMealPlanStatusApi(
  hname: string,
  id: number,
  status: "Active" | "Completed" | "Cancelled",
): Promise<{ row: { id: number; status: string } }> {
  return apiRequest<{ row: { id: number; status: string } }>(
    tenantApiUrl(hname, "/care-plan"),
    {
      method: "PATCH",
      body: JSON.stringify({ id, status }),
    },
  );
}

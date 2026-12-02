import type { Pool, PoolClient } from "pg";
import { quoteIdentifier } from "@/lib/master-form-table";

export const INPATIENT_MEAL_PLAN_TABLE = "inpatient_meal_plan";
export const HOSPITAL_MEAL_SCHEDULE_TEMPLATE_TABLE =
  "hospital_meal_schedule_template";

export const DEFAULT_DIET_TYPES = [
  "Normal Diet",
  "Diabetic Diet",
  "Low Salt Diet",
  "Liquid Diet",
  "Soft Diet",
  "High Protein Diet",
  "Low Fat Diet",
  "Renal Diet",
  "Cardiac Diet",
  "NPO (Nothing by Mouth)",
  "Custom Diet",
] as const;

export const DEFAULT_DAILY_FOOD_SCHEDULE = [
  {
    id: "slot-1",
    time: "07:00 AM",
    mealSlot: "Early Morning",
    menuItems: "Milk / Health drink",
    notes: "",
    enabled: true,
  },
  {
    id: "slot-2",
    time: "08:30 AM",
    mealSlot: "Breakfast",
    menuItems: "Idli, Pongal, Upma",
    notes: "",
    enabled: true,
  },
  {
    id: "slot-3",
    time: "11:00 AM",
    mealSlot: "Mid-Morning",
    menuItems: "Fruit / Juice",
    notes: "",
    enabled: true,
  },
  {
    id: "slot-4",
    time: "01:00 PM",
    mealSlot: "Lunch",
    menuItems: "Rice, Sambar, Vegetables",
    notes: "",
    enabled: true,
  },
  {
    id: "slot-5",
    time: "04:00 PM",
    mealSlot: "Evening Snacks",
    menuItems: "Sundal / Biscuits",
    notes: "",
    enabled: true,
  },
  {
    id: "slot-6",
    time: "07:30 PM",
    mealSlot: "Dinner",
    menuItems: "Chapati, Rice, Vegetables",
    notes: "",
    enabled: true,
  },
  {
    id: "slot-7",
    time: "09:00 PM",
    mealSlot: "Bedtime",
    menuItems: "Milk (if prescribed)",
    notes: "",
    enabled: true,
  },
] as const;

export async function ensureMealPlanSchema(
  pool: Pool | PoolClient,
): Promise<void> {
  const MEAL_PLAN = quoteIdentifier(INPATIENT_MEAL_PLAN_TABLE);
  const TEMPLATE = quoteIdentifier(HOSPITAL_MEAL_SCHEDULE_TEMPLATE_TABLE);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${MEAL_PLAN} (
      id BIGSERIAL PRIMARY KEY,
      patient_id TEXT NOT NULL,
      patient_name TEXT NOT NULL,
      patient_phone TEXT,
      admission_number TEXT NOT NULL,
      bed_allocation_id BIGINT,
      ward_name TEXT,
      room_name TEXT,
      bed_name TEXT,
      doctor_name TEXT,
      diet_type TEXT NOT NULL,
      start_date DATE NOT NULL,
      end_date DATE,
      food_allergies JSONB NOT NULL DEFAULT '[]'::jsonb,
      special_instructions TEXT,
      prescribed_by TEXT NOT NULL,
      daily_schedule JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'Active',
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT chk_meal_plan_dates CHECK (end_date IS NULL OR end_date >= start_date)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TEMPLATE} (
      id BIGSERIAL PRIMARY KEY,
      template_key TEXT NOT NULL UNIQUE,
      slots JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await Promise.all([
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_inpatient_meal_plan_patient
      ON ${MEAL_PLAN} (patient_id, status, start_date DESC)
    `),
    pool.query(`
      CREATE INDEX IF NOT EXISTS idx_inpatient_meal_plan_admission
      ON ${MEAL_PLAN} (admission_number)
    `),
    pool.query(`
      INSERT INTO ${TEMPLATE} (template_key, slots)
      VALUES ('default', $1::jsonb)
      ON CONFLICT (template_key) DO NOTHING
    `, [JSON.stringify(DEFAULT_DAILY_FOOD_SCHEDULE)]),
  ]);
}

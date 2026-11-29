"use client";

import type React from "react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { fetchHospitalTimezone } from "@/lib/api";
import {
  DEFAULT_HOSPITAL_TIMEZONE,
  formatDateOnly as formatDateOnlyUtil,
  formatDateTime as formatDateTimeUtil,
  splitDateTimeParts as splitDateTimePartsUtil,
} from "@/lib/date-format";

// ─── Types ────────────────────────────────────────────────────────────────────

type TimezoneContextType = {
  /** IANA timezone string, e.g. "Asia/Kolkata" */
  timezone: string;
  /**
   * Today's date as YYYY-MM-DD calculated in the hospital timezone.
   * Use this everywhere instead of `new Date().toISOString().slice(0,10)`.
   */
  /** Today's date as YYYY-MM-DD calculated in the hospital timezone. */
  todayDate: string;
  /** The hospital's registered country name, e.g. "India" or "United States" */
  country: string;
  /** Whether the timezone has been loaded from the server */
  isLoaded: boolean;
  /** Formats a timestamp in the hospital's timezone as "27 Nov 2026, 03:40 PM" */
  formatDateTime: (value: unknown) => string;
  /** Formats a date-only value as "27 Nov 2026" without timezone conversion */
  formatDateOnly: (value: unknown) => string;
  /** Splits a timestamp into `{ date, time }` in the hospital's timezone */
  splitDateTimeParts: (value: unknown) => { date: string; time: string } | null;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const DEFAULT_TIMEZONE = "Asia/Kolkata";

function computeTodayInTimezone(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    // Fallback using browser offset if Intl fails
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().split("T")[0];
  }
}

// ─── Context ──────────────────────────────────────────────────────────────────

const HospitalTimezoneContext = createContext<TimezoneContextType>({
  timezone: DEFAULT_TIMEZONE,
  todayDate: computeTodayInTimezone(DEFAULT_TIMEZONE),
  country: "India",
  isLoaded: false,
  formatDateTime: (value) => formatDateTimeUtil(value, DEFAULT_HOSPITAL_TIMEZONE),
  formatDateOnly: (value) => formatDateOnlyUtil(value),
  splitDateTimeParts: (value) => splitDateTimePartsUtil(value, DEFAULT_HOSPITAL_TIMEZONE),
});

// ─── Provider ─────────────────────────────────────────────────────────────────

type ProviderProps = {
  hname: string;
  initialData?: { timezone: string; country: string };
  children: React.ReactNode;
};

export function HospitalTimezoneProvider({ hname, initialData, children }: ProviderProps) {
  const initialTz = initialData?.timezone || DEFAULT_TIMEZONE;
  const [timezone, setTimezone] = useState(initialTz);
  const [todayDate, setTodayDate] = useState(() => computeTodayInTimezone(initialTz));
  const [country, setCountry] = useState(initialData?.country || "India");
  const [isLoaded, setIsLoaded] = useState(Boolean(initialData));

  useEffect(() => {
    if (!hname || initialData) return;

    async function loadTimezone() {
      try {
        const data = await fetchHospitalTimezone(hname);
        const tz = data.timezone || DEFAULT_TIMEZONE;
        setTimezone(tz);
        setCountry(data.country || "India");
        setTodayDate(computeTodayInTimezone(tz));
      } catch {
        // Keep default on failure — don't break the app
      } finally {
        setIsLoaded(true);
      }
    }

    void loadTimezone();
  }, [hname, initialData]);

  const contextValue = useMemo<TimezoneContextType>(
    () => ({
      timezone,
      todayDate,
      country,
      isLoaded,
      formatDateTime: (value) => formatDateTimeUtil(value, timezone),
      formatDateOnly: (value) => formatDateOnlyUtil(value),
      splitDateTimeParts: (value) => splitDateTimePartsUtil(value, timezone),
    }),
    [timezone, todayDate, country, isLoaded],
  );

  return (
    <HospitalTimezoneContext.Provider value={contextValue}>
      {children}
    </HospitalTimezoneContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Returns the hospital's timezone and today's date.
 *
 * @example
 * const {todayDate, timezone} = useHospitalTimezone();
      * // todayDate: "2026-07-09" (in hospital local time)
      */
      export function useHospitalTimezone(): TimezoneContextType {
  return useContext(HospitalTimezoneContext);
}

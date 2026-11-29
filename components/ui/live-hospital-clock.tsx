"use client";

import { useEffect, useState } from "react";

/**
 * Isolated 1-second clock display so interval ticks never re-render parent pages.
 */
export function LiveHospitalClock({
  timezone,
  className = "text-xs text-brand-600 font-bold font-mono tracking-tight",
}: {
  timezone: string;
  className?: string;
}) {
  const [currentTime, setCurrentTime] = useState("");

  useEffect(() => {
    if (!timezone) return;
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
    const updateTime = () => setCurrentTime(formatter.format(new Date()));
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, [timezone]);

  if (!currentTime) return null;
  return <span className={className}>{currentTime}</span>;
}

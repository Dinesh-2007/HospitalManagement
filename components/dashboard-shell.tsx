"use client";

import type React from "react";
import { Sidebar } from "./sidebar";
import { Header } from "./header/header";
import { Backdrop } from "./backdrop";
import { useSidebar } from "./context/SidebarContext";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { RBACProvider } from "./context/RBACContext";

function DashboardShellContent({ children }: { children: React.ReactNode }) {
  const { isExpanded, isHovered, isMobileOpen } = useSidebar();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const segments = pathname.split('/').filter(Boolean);
  const isLoginPage = segments.length === 1 && segments[0] !== 'create-account';
  const isPatientLoginPage = pathname.endsWith("/patient-login");
  const isBookAppointment = pathname.endsWith("/book-appointment");
  const isCalendarPage = pathname.endsWith("/calendar");
  const ispatientDash = pathname.endsWith("/patient-dashboard");
  const isfamily = pathname.endsWith("/manage-family");
  const isPatientAppointments = pathname.endsWith("/patient-appointments");
  const isPatientHistory = pathname.endsWith("/patient-history");
  const isPatientRegistrationEdit = pathname.endsWith("/patient-registration") && searchParams?.get("mode") === "edit";
  const isPatientProfile = pathname.endsWith("/patient-profile");
  const isPatientBookAppointment = pathname.endsWith("/patient-book-appointment");
  const isAccessDenied = pathname.endsWith("/access-denied") || pathname.endsWith("/feature-unavailable");
  const isSuperAdmin = pathname.startsWith("/SuperAdmin");

  const hideNavAndSidebar =
    pathname === "/" ||
    pathname === "/create-account" ||
    isLoginPage ||
    isPatientLoginPage ||
    isBookAppointment ||
    isPatientBookAppointment ||
    ispatientDash ||
    isfamily ||
    isCalendarPage ||
    isPatientAppointments ||
    isPatientHistory ||
    isPatientProfile ||
    isPatientRegistrationEdit ||
    isSuperAdmin;

  const mainContentMargin = isMobileOpen || hideNavAndSidebar || isAccessDenied
    ? "ml-0"
    : isExpanded || isHovered
      ? "lg:ml-[290px]"
      : "lg:ml-[90px]";

  return (
    <div className="min-h-screen w-full lg:flex">
      {!hideNavAndSidebar && !isAccessDenied && <Sidebar />}
      {!hideNavAndSidebar && !isAccessDenied && <Backdrop />}
      <div
        className={`flex min-w-0 flex-1 flex-col transition-all duration-300 ease-in-out ${mainContentMargin}`}
      >
        {!hideNavAndSidebar && !isAccessDenied && <Header />}
        <main className="min-w-0 flex-1 bg-gray-50 dark:bg-gray-800">
          {isSuperAdmin ? (
            children
          ) : (
            <div className="w-full min-w-0 p-4 sm:p-5 lg:p-6">{children}</div>
          )}
        </main>
      </div>
    </div>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <RBACProvider>
      <Suspense fallback={<div className="min-h-screen bg-gray-50 dark:bg-gray-800" />}>
        <DashboardShellContent>{children}</DashboardShellContent>
      </Suspense>
    </RBACProvider>
  );
}

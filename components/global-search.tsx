"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useRBAC } from "./context/RBACContext";
import { PAGE_REGISTRY, type PageEntry } from "../lib/page-registry";
import { mastersData, navigation, type NavigationSection } from "../lib/navigation";
import { fetchGlobalSearch, type GlobalSearchResponse } from "@/lib/api";

type SearchCategory =
  | "Pages"
  | "Masters"
  | "Reports"
  | "Quick Actions"
  | "Patients"
  | "Doctors"
  | "Staff"
  | "Medicines"
  | "Invoices";

type SearchItem = {
  id: string;
  title: string;
  breadcrumb: string;
  href: string;
  category: SearchCategory;
  pageKey: string;
  keywords?: string[];
  icon: "page" | "master" | "report" | "action" | "patient" | "doctor" | "medicine" | "invoice" | "bed";
};

const KEYWORD_ALIASES: Record<string, string[]> = {
  "/bed-management/allocation": ["bed", "allocate", "admission", "inpatient", "ward"],
  "/bed-management/infrastructure": ["bed", "building", "floor", "ward", "room", "setup", "facility"],
  "/bed-management/discharge": ["bed", "discharge", "checkout", "release"],
  "/bed-management/care-plan": ["care", "plan", "nursing", "vitals", "inpatient"],
  "/bed-management/reports": ["bed", "occupancy", "report", "transfer", "utilization", "analytics"],
  "/housekeeping": ["bed", "cleaning", "housekeeping", "vacated", "room"],
  "/masters/lab-hospital-facility-masters/bed": ["bed", "master"],
  "/masters/lab-hospital-facility-masters/bed-type": ["bed", "type", "icu", "ward"],
  "/masters/lab-hospital-facility-masters/ward": ["ward", "bed", "room"],
  "/masters/lab-hospital-facility-masters/room-master": ["room", "bed"],
  "/patient-registration": ["patient", "register", "new patient", "signup", "demographics"],
  "/checkin": ["check in", "checkin", "token", "walk in", "appointment", "queue"],
  "/patient-vitals": ["vitals", "bp", "temperature", "spo2", "bmi", "sugar"],
  "/doctor-consultation": ["doctor", "consultation", "opd", "diagnosis", "icd", "prescription", "rx"],
  "/doctor-schedule": ["doctor", "schedule", "calendar", "appointments"],
  "/pharmacy-dispensing": ["pharmacy", "dispense", "medicine", "rx", "prescription", "drug"],
  "/pharmacy-inventory": ["inventory", "stock", "medicine", "pharmacy", "batch", "expiry"],
  "/pricing": ["price", "rate", "tariff", "medicine", "service"],
  "/discount-schema": ["discount", "coupon", "offer", "concession"],
  "/billing/consultation-billing": ["billing", "invoice", "payment", "consultation", "receipt"],
  "/billing/pharmacy-billing": ["billing", "invoice", "pharmacy", "medicine", "receipt"],
  "/billing/discharge-billing": ["billing", "invoice", "discharge", "bed", "ipd"],
  "/queue-management/out-patient": ["opd", "queue", "outpatient", "token"],
  "/queue-management/in-patient": ["ipd", "queue", "inpatient", "admission"],
  "/records": ["records", "history", "patient history", "visits", "reports"],
  "/manage-users": ["users", "staff", "roles", "permissions", "rbac"],
  "/settings": ["settings", "roles", "permissions", "access", "config"],
  "/resource-management/dashboard": ["resource", "manpower", "staff", "coverage", "availability", "nurse", "attendant"],
  "/resource-management/duty-roster": ["roster", "duty", "shift", "schedule", "allocation", "staffing", "timetable"],
  "/resource-management/leave-management": ["leave", "absence", "replacement", "off", "sick", "casual"],
  "/resource-management/reports": ["resource", "roster", "duty hours", "coverage", "report", "pdf", "excel"],
  "/masters/administrative-general-masters/staff-master": ["staff", "nurse", "attendant", "employee", "category", "master"],
  "/masters/administrative-general-masters/shift-master": ["shift", "morning", "evening", "night", "duty", "timing", "master"],
};

const QUICK_ACTIONS: SearchItem[] = [
  {
    id: "action-register-patient",
    title: "Register New Patient",
    breadcrumb: "Quick Action › Patients",
    href: "/patient-registration",
    category: "Quick Actions",
    pageKey: "/patient-registration",
    keywords: ["new", "add", "create", "patient", "registration"],
    icon: "action",
  },
  {
    id: "action-checkin",
    title: "Patient Check-In",
    breadcrumb: "Quick Action › Appointments & Queue",
    href: "/checkin",
    category: "Quick Actions",
    pageKey: "/checkin",
    keywords: ["checkin", "walk-in", "token", "appointment"],
    icon: "action",
  },
  {
    id: "action-consultation",
    title: "Open Doctor Consultation",
    breadcrumb: "Quick Action › Clinical Management",
    href: "/doctor-consultation",
    category: "Quick Actions",
    pageKey: "/doctor-consultation",
    keywords: ["consult", "opd", "prescription", "diagnosis"],
    icon: "action",
  },
  {
    id: "action-allocate-bed",
    title: "Allocate Bed",
    breadcrumb: "Quick Action › Bed & Facility Management",
    href: "/bed-management/allocation",
    category: "Quick Actions",
    pageKey: "/bed-management/allocation",
    keywords: ["bed", "admit", "ward", "inpatient"],
    icon: "action",
  },
  {
    id: "action-dispense",
    title: "Dispense Medicine",
    breadcrumb: "Quick Action › Pharmacy",
    href: "/pharmacy-dispensing",
    category: "Quick Actions",
    pageKey: "/pharmacy-dispensing",
    keywords: ["medicine", "pharmacy", "rx", "dispense"],
    icon: "action",
  },
  {
    id: "action-duty-roster",
    title: "Open Duty Roster",
    breadcrumb: "Quick Action › Resource Management",
    href: "/resource-management/duty-roster",
    category: "Quick Actions",
    pageKey: "/resource-management/duty-roster",
    keywords: ["duty", "roster", "shift", "staff", "schedule"],
    icon: "action",
  },
  {
    id: "action-record-leave",
    title: "Record Staff Leave",
    breadcrumb: "Quick Action › Resource Management",
    href: "/resource-management/leave-management",
    category: "Quick Actions",
    pageKey: "/resource-management/leave-management",
    keywords: ["leave", "staff", "replacement"],
    icon: "action",
  },
];

function buildNavigationBreadcrumbMap(): Map<string, string> {
  const map = new Map<string, string>();

  function walk(nodes: NavigationSection[], trail: string[]) {
    for (const node of nodes) {
      const nextTrail = [...trail, node.title];
      if (node.href) {
        map.set(node.href, nextTrail.join(" › "));
      }
      if (node.items) {
        walk(node.items, nextTrail);
      }
    }
  }

  walk(navigation, []);
  walk(mastersData, []);
  return map;
}

function isFuzzyMatch(query: string, target: string): boolean {
  if (!query) return true;
  if (target.includes(query)) return true;

  // Allow 1-character typo tolerance on individual words of >= 4 chars
  if (query.length >= 4) {
    const words = target.split(/[\s›/-]+/);
    for (const word of words) {
      if (Math.abs(word.length - query.length) <= 1 && word.length >= 3) {
        let diffs = 0;
        const maxLen = Math.max(word.length, query.length);
        let i = 0;
        let j = 0;
        while (i < word.length && j < query.length) {
          if (word[i] === query[j]) {
            i++;
            j++;
          } else {
            diffs++;
            if (diffs > 1) break;
            if (word.length > query.length) i++;
            else if (query.length > word.length) j++;
            else {
              i++;
              j++;
            }
          }
        }
        diffs += maxLen - Math.max(i, j);
        if (diffs <= 1) return true;
      }
    }
  }

  // Subsequence match for compact abbreviations (e.g. "bocc" -> "bed occupancy")
  if (query.length >= 3) {
    let qi = 0;
    for (let ti = 0; ti < target.length && qi < query.length; ti++) {
      if (target[ti] === query[qi]) qi++;
    }
    if (qi === query.length) return true;
  }

  return false;
}

function scoreMatch(query: string, item: SearchItem): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;

  const title = item.title.toLowerCase();
  const breadcrumb = item.breadcrumb.toLowerCase();
  const keywords = (item.keywords ?? []).join(" ").toLowerCase();

  if (title === q) return 100;
  if (title.startsWith(q)) return 90;
  if (title.includes(q)) return 80;
  if (keywords.split(/\s+/).some((k) => k === q)) return 75;
  if (keywords.includes(q)) return 65;
  if (breadcrumb.includes(q)) return 55;
  if (isFuzzyMatch(q, `${title} ${keywords}`)) return 40;
  return 0;
}

function CategoryBadgeIcon({ category }: { category: SearchCategory }) {
  switch (category) {
    case "Masters":
      return (
        <svg className="h-4 w-4 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
        </svg>
      );
    case "Reports":
      return (
        <svg className="h-4 w-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      );
    case "Patients":
      return (
        <svg className="h-4 w-4 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      );
    case "Doctors":
      return (
        <svg className="h-4 w-4 text-cyan-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      );
    case "Medicines":
      return (
        <svg className="h-4 w-4 text-purple-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
        </svg>
      );
    case "Invoices":
      return (
        <svg className="h-4 w-4 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" />
        </svg>
      );
    case "Quick Actions":
      return (
        <svg className="h-4 w-4 text-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
      );
    default:
      return (
        <svg className="h-4 w-4 text-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      );
  }
}

function ItemIcon({ icon }: { icon: SearchItem["icon"] }) {
  switch (icon) {
    case "bed":
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10m0-4h18m0 4v-6a2 2 0 00-2-2H7a2 2 0 00-2 2" />
        </svg>
      );
    case "master":
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
        </svg>
      );
    case "report":
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      );
    case "patient":
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      );
    case "doctor":
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      );
    case "medicine":
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
        </svg>
      );
    case "invoice":
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" />
        </svg>
      );
    case "action":
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
      );
    default:
      return (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
        </svg>
      );
  }
}

export function GlobalSearch() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [isLoadingDb, setIsLoadingDb] = useState(false);
  const [dbResults, setDbResults] = useState<GlobalSearchResponse>({
    patients: [],
    doctors: [],
    medicines: [],
    invoices: [],
    staff: [],
  });
  const [recentKeys, setRecentKeys] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const params = useParams();
  const pathname = usePathname();
  const router = useRouter();
  const { isAdmin, canAccess } = useRBAC();

  const hname = params?.Hname ? decodeURIComponent(params.Hname as string) : "HSMS";
  const storageKey = `hsms_recent_pages_${hname.toLowerCase()}`;

  const breadcrumbMap = useMemo(() => buildNavigationBreadcrumbMap(), []);

  // Build authorized static items from PAGE_REGISTRY + Reports
  const catalog = useMemo<SearchItem[]>(() => {
    const items: SearchItem[] = [];

    const checkAccess = (entry: PageEntry) =>
      isAdmin || (!entry.isAdminOnly && canAccess(entry.key));

    for (const entry of PAGE_REGISTRY) {
      if (!checkAccess(entry)) continue;
      // Exclude granular action-level RBAC keys from navigation search
      if (entry.key.startsWith("/resource-management/actions/")) continue;
      const isMaster = entry.group === "Masters";
      const isReport =
        entry.key === "/bed-management/reports" ||
        entry.key === "/resource-management/reports";
      const category: SearchCategory = isReport
        ? "Reports"
        : isMaster
          ? "Masters"
          : "Pages";

      const title =
        entry.key === "/bed-management/reports"
          ? "Bed Occupancy Report"
          : entry.key === "/resource-management/reports"
            ? "Resource Utilization & Roster Reports"
            : isMaster && !entry.label.toLowerCase().includes("master")
              ? `${entry.label} Master`
              : entry.label;

      const breadcrumb =
        entry.key === "/bed-management/reports"
          ? "Reports › Bed Occupancy Report"
          : entry.key === "/resource-management/reports"
            ? "Resource Management › Resource Reports"
            : breadcrumbMap.get(entry.key) ||
              (entry.subgroup ? `${entry.subgroup} › ${entry.label}` : `${entry.group} › ${entry.label}`);

      const isBed =
        entry.key.includes("bed") ||
        entry.label.toLowerCase().includes("bed");

      items.push({
        id: `route-${entry.key}`,
        title,
        breadcrumb,
        href: entry.key,
        category,
        pageKey: entry.key,
        keywords: KEYWORD_ALIASES[entry.key] ?? [],
        icon: isBed ? "bed" : isReport ? "report" : isMaster ? "master" : "page",
      });
    }

    // Add Masters Index
    if (isAdmin || canAccess("/masters")) {
      items.push({
        id: "route-/masters",
        title: "All Masters",
        breadcrumb: "Masters › Directory",
        href: "/masters",
        category: "Masters",
        pageKey: "/masters",
        keywords: ["masters", "directory", "setup", "configuration"],
        icon: "master",
      });
    }

    return items;
  }, [isAdmin, canAccess, breadcrumbMap]);

  const authorizedActions = useMemo(
    () =>
      QUICK_ACTIONS.filter((action) => isAdmin || canAccess(action.pageKey)),
    [isAdmin, canAccess],
  );

  // Record current route visit to localStorage without triggering sync setState
  useEffect(() => {
    if (!pathname || !hname) return;
    const prefix = `/${encodeURIComponent(hname)}`;
    const normalized = pathname.startsWith(prefix)
      ? pathname.slice(prefix.length) || "/"
      : pathname;
    if (!normalized || normalized === "/") return;

    const matched = catalog.find((item) => item.href === normalized);
    if (!matched) return;

    try {
      const raw = window.localStorage.getItem(storageKey);
      const prev: string[] = raw ? JSON.parse(raw) : [];
      const next = [
        normalized,
        ...(Array.isArray(prev) ? prev : []).filter((k) => typeof k === "string" && k !== normalized),
      ].slice(0, 5);
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, [pathname, hname, storageKey, catalog]);

  const openSearch = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentKeys(parsed.filter((k): k is string => typeof k === "string").slice(0, 5));
        }
      }
    } catch {
      // ignore storage errors
    }
    setActiveIndex(0);
    setIsOpen(true);
  }, [storageKey]);

  const closeSearch = useCallback(() => {
    setIsOpen(false);
    setQuery("");
    setDbResults({ patients: [], doctors: [], medicines: [], invoices: [], staff: [] });
    setIsLoadingDb(false);
  }, []);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsOpen((prev) => {
          if (prev) {
            setQuery("");
            setDbResults({ patients: [], doctors: [], medicines: [], invoices: [], staff: [] });
            setIsLoadingDb(false);
            return false;
          }
          try {
            const raw = window.localStorage.getItem(storageKey);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                setRecentKeys(parsed.filter((k): k is string => typeof k === "string").slice(0, 5));
              }
            }
          } catch {
            // ignore
          }
          setActiveIndex(0);
          return true;
        });
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [storageKey]);

  // Focus input & lock body scroll when opened
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(id);
    };
  }, [isOpen]);

  // Debounced DB search
  useEffect(() => {
    const trimmed = query.trim();
    if (!isOpen || trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoadingDb(true);
      try {
        const res = await fetchGlobalSearch(hname, trimmed, controller.signal);
        setDbResults(res);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setDbResults({ patients: [], doctors: [], medicines: [], invoices: [], staff: [] });
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingDb(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, isOpen, hname]);

  // Group results
  const groupedSections = useMemo(() => {
    const trimmed = query.trim();

    if (!trimmed) {
      const recentItems = recentKeys
        .map((key) => catalog.find((item) => item.href === key))
        .filter((item): item is SearchItem => Boolean(item))
        .slice(0, 4);

      const sections: { label: string; category: SearchCategory; items: SearchItem[] }[] = [];
      if (recentItems.length > 0) {
        sections.push({
          label: "RECENTLY VISITED",
          category: "Pages",
          items: recentItems,
        });
      }
      if (authorizedActions.length > 0) {
        sections.push({
          label: "QUICK ACTIONS",
          category: "Quick Actions",
          items: authorizedActions,
        });
      }
      return sections;
    }

    const scoredStatic = catalog
      .map((item) => ({ item, score: scoreMatch(trimmed, item) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    const scoredActions = authorizedActions
      .map((item) => ({ item, score: scoreMatch(trimmed, item) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((e) => e.item);

    const pages = scoredStatic
      .filter((e) => e.item.category === "Pages")
      .slice(0, 6)
      .map((e) => e.item);
    const masters = scoredStatic
      .filter((e) => e.item.category === "Masters")
      .slice(0, 6)
      .map((e) => e.item);
    const reports = scoredStatic
      .filter((e) => e.item.category === "Reports")
      .slice(0, 4)
      .map((e) => e.item);

    const patients: SearchItem[] = dbResults.patients.map((p) => ({
      id: `db-patient-${p.id}`,
      title: p.name,
      breadcrumb: [p.patientId ? `ID: ${p.patientId}` : "", p.mobile ? `Mobile: ${p.mobile}` : ""]
        .filter(Boolean)
        .join(" · ") || "Patient Record",
      href: p.href,
      category: "Patients",
      pageKey: p.href,
      icon: "patient",
    }));

    const doctors: SearchItem[] = dbResults.doctors.map((d) => ({
      id: `db-doctor-${d.id}`,
      title: d.name,
      breadcrumb: [d.code ? `Code: ${d.code}` : "", d.department].filter(Boolean).join(" · ") || "Consultant Doctor",
      href: d.href,
      category: "Doctors",
      pageKey: d.href,
      icon: "doctor",
    }));

    const medicines: SearchItem[] = dbResults.medicines.map((m) => ({
      id: `db-med-${m.id}`,
      title: m.name,
      breadcrumb: [m.code ? `Code: ${m.code}` : "", m.genericName].filter(Boolean).join(" · ") || "Medicine Item",
      href: m.href,
      category: "Medicines",
      pageKey: m.href,
      icon: "medicine",
    }));

    const invoices: SearchItem[] = dbResults.invoices.map((inv) => ({
      id: `db-inv-${inv.id}`,
      title: inv.invoiceNumber,
      breadcrumb: `${inv.patientName || "Patient"} · ${inv.billingType} · ${inv.status}`,
      href: inv.href,
      category: "Invoices",
      pageKey: inv.href,
      icon: "invoice",
    }));

    const staffHits: SearchItem[] = (dbResults.staff ?? []).map((st) => ({
      id: `db-staff-${st.id}`,
      title: st.name,
      breadcrumb: [st.staffCode, st.category, st.department].filter(Boolean).join(" · "),
      href: st.href,
      category: "Staff",
      pageKey: st.href,
      icon: "doctor",
    }));

    const sections: { label: string; category: SearchCategory; items: SearchItem[] }[] = [];
    if (pages.length > 0) sections.push({ label: "PAGES", category: "Pages", items: pages });
    if (masters.length > 0) sections.push({ label: "MASTERS", category: "Masters", items: masters });
    if (reports.length > 0) sections.push({ label: "REPORTS", category: "Reports", items: reports });
    if (patients.length > 0) sections.push({ label: "PATIENTS", category: "Patients", items: patients });
    if (doctors.length > 0) sections.push({ label: "DOCTORS", category: "Doctors", items: doctors });
    if (staffHits.length > 0) sections.push({ label: "STAFF", category: "Staff", items: staffHits });
    if (medicines.length > 0) sections.push({ label: "MEDICINES", category: "Medicines", items: medicines });
    if (invoices.length > 0) sections.push({ label: "INVOICES", category: "Invoices", items: invoices });
    if (scoredActions.length > 0) sections.push({ label: "QUICK ACTIONS", category: "Quick Actions", items: scoredActions.slice(0, 3) });

    return sections;
  }, [query, recentKeys, catalog, authorizedActions, dbResults]);

  const flatItems = useMemo(
    () => groupedSections.flatMap((s) => s.items),
    [groupedSections],
  );

  const navigateToItem = useCallback(
    (item: SearchItem) => {
      const target =
        hname && hname !== "HSMS"
          ? `/${encodeURIComponent(hname)}${item.href}`
          : item.href;
      closeSearch();
      router.push(target);
    },
    [hname, router, closeSearch],
  );

  // Scroll highlighted item into view
  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-search-index="${activeIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (flatItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatItems.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (flatItems.length > 0) {
        setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = flatItems[activeIndex] ?? flatItems[0];
      if (target) {
        navigateToItem(target);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeSearch();
    }
  };

  let runningIndex = -1;

  return (
    <>
      {/* Header Search Trigger */}
      <button
        type="button"
        onClick={openSearch}
        aria-label="Open global search"
        className="group relative flex h-11 w-full items-center justify-between rounded-lg border border-gray-200 bg-transparent px-3.5 text-sm text-gray-400 shadow-theme-xs transition hover:border-gray-300 hover:bg-gray-50/70 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-400 dark:hover:border-gray-700 dark:hover:bg-white/[0.05] xl:w-[430px]"
      >
        <span className="flex items-center gap-2.5 truncate">
          <svg
            className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 104.5 4.5a7.5 7.5 0 0012.15 12.15z"
            />
          </svg>
          <span className="truncate">Search pages or type command...</span>
        </span>
        <span className="ml-3 hidden shrink-0 items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 sm:inline-flex">
          Ctrl K
        </span>
      </button>

      {/* Command Palette Modal (portaled to document.body so backdrop covers Sidebar & Header) */}
      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Global Search"
            onClick={closeSearch}
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-900"
            >
              {/* Search Input Header (Fixed) */}
              <div className="shrink-0 border-b border-gray-100 px-4 pt-4 pb-3 dark:border-gray-800">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-12 flex-1 items-center gap-2.5 rounded-xl border border-gray-200 bg-white px-3.5 transition focus-within:border-brand-300 focus-within:ring-3 focus-within:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-800/80">
                    <svg
                      className="h-5 w-5 shrink-0 text-gray-500 dark:text-gray-400"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 104.5 4.5a7.5 7.5 0 0012.15 12.15z"
                      />
                    </svg>
                    <input
                      ref={inputRef}
                      type="text"
                      value={query}
                      onChange={(e) => {
                        const val = e.target.value;
                        setQuery(val);
                        setActiveIndex(0);
                        if (val.trim().length < 2) {
                          setDbResults({ patients: [], doctors: [], medicines: [], invoices: [], staff: [] });
                          setIsLoadingDb(false);
                        }
                      }}
                      onKeyDown={handleInputKeyDown}
                      placeholder="Search pages, masters, patients, doctors, invoices..."
                      className="h-full min-w-0 flex-1 border-0 bg-transparent !p-0 text-sm font-medium text-gray-900 placeholder:font-normal placeholder:text-gray-400 focus:outline-hidden focus:ring-0 dark:text-white dark:placeholder:text-gray-500 sm:text-base"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          setDbResults({ patients: [], doctors: [], medicines: [], invoices: [], staff: [] });
                          setIsLoadingDb(false);
                          setActiveIndex(0);
                          inputRef.current?.focus();
                        }}
                        aria-label="Clear search"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                      >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={closeSearch}
                    className="shrink-0 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-xs font-semibold text-gray-600 transition hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                  >
                    Esc
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between px-1 text-xs text-gray-500 dark:text-gray-400">
                  <span>Search pages, masters, patients and actions</span>
                  {isLoadingDb && (
                    <span className="inline-flex items-center gap-1.5 text-brand-600 dark:text-brand-400">
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
                      Searching records...
                    </span>
                  )}
                </div>
              </div>

              {/* Results Body (Only this section scrolls) */}
              <div
                ref={listRef}
                className="min-h-0 flex-1 overflow-y-auto px-3 py-3 custom-scrollbar"
              >
                {groupedSections.length === 0 ? (
                  <div className="py-12 text-center">
                    <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                      {isLoadingDb ? "Searching..." : "No results found"}
                    </p>
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Try searching for a page name, master, patient ID, doctor, medicine, or invoice number.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {groupedSections.map((section) => (
                      <div key={section.label}>
                        <div className="mb-1.5 flex items-center justify-between px-2">
                          <div className="flex items-center gap-2">
                            <CategoryBadgeIcon category={section.category} />
                            <span className="text-xs font-semibold tracking-wider text-gray-500 uppercase dark:text-gray-400">
                              {section.label}
                            </span>
                          </div>
                          <span className="text-xs text-gray-400 dark:text-gray-500">
                            {section.items.length} {section.items.length === 1 ? "result" : "results"}
                          </span>
                        </div>

                        <div className="space-y-1">
                          {section.items.map((item) => {
                            runningIndex += 1;
                            const idx = runningIndex;
                            const isSelected = idx === activeIndex;

                            return (
                              <button
                                key={item.id}
                                type="button"
                                data-search-index={idx}
                                onMouseEnter={() => setActiveIndex(idx)}
                                onClick={() => navigateToItem(item)}
                                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                                  isSelected
                                    ? "bg-blue-50/90 text-gray-900 dark:bg-brand-500/15 dark:text-white"
                                    : "text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800/70"
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <div
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                                      isSelected
                                        ? "border-blue-200 bg-white text-brand-600 dark:border-brand-500/30 dark:bg-gray-800 dark:text-brand-400"
                                        : "border-gray-200/80 bg-gray-50 text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400"
                                    }`}
                                  >
                                    <ItemIcon icon={item.icon} />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="truncate text-sm font-semibold">
                                      {item.title}
                                    </div>
                                    <div className="truncate text-xs text-gray-500 dark:text-gray-400">
                                      {item.breadcrumb}
                                    </div>
                                  </div>
                                </div>

                                <svg
                                  className={`h-4 w-4 shrink-0 transition ${
                                    isSelected
                                      ? "text-brand-600 dark:text-brand-400"
                                      : "text-gray-400 dark:text-gray-500"
                                  }`}
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M14 5l7 7m0 0l-7 7m7-7H3"
                                  />
                                </svg>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Fixed Footer */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 border-t border-gray-100 bg-gray-50/90 px-5 py-3 text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400">
                <div className="flex items-center gap-2">
                  <kbd className="rounded border border-gray-200 bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium text-gray-600 shadow-2xs dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                    ↑
                  </kbd>
                  <kbd className="rounded border border-gray-200 bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium text-gray-600 shadow-2xs dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                    ↓
                  </kbd>
                  <span>Navigate</span>
                </div>

                <div className="flex items-center gap-2">
                  <kbd className="rounded border border-gray-200 bg-white px-2 py-0.5 font-sans text-[11px] font-medium text-gray-600 shadow-2xs dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                    Enter
                  </kbd>
                  <span>Open</span>
                </div>

                <div className="flex items-center gap-2">
                  <kbd className="rounded border border-gray-200 bg-white px-2 py-0.5 font-sans text-[11px] font-medium text-gray-600 shadow-2xs dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                    Esc
                  </kbd>
                  <span>Close</span>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

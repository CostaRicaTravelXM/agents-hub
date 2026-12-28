import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { hubToday } from "@/lib/hub/today";

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        { text: ["micro", "caption", "ui", "copy-sm", "copy", "lead", "h4", "h3", "h2", "h1", "mega", "hero"] },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "1 h 05 min", "12 min", "45 s" */
export function formatDuration(totalSeconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(totalSeconds ?? 0));
  if (s < 60) return `${s} s`;
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
}

/** "3h 20m", "45m" — for large figures. */
export function formatCompactDuration(totalSeconds: number | null | undefined): string {
  const minutes = Math.round(Math.max(0, totalSeconds ?? 0) / 60);
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Player clock: 4:05, 1:02:09 */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function formatDate(value: string | Date | null | undefined, opts?: Intl.DateTimeFormatOptions): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  const format = opts ?? { month: "short", day: "numeric", year: "numeric" };
  // A date with no time ("2026-12-21") is that calendar day everywhere. Read in a
  // time zone west of UTC it would show as the day before. A moment is shown on its
  // day in Costa Rica: the server runs on UTC, where the evening is already tomorrow.
  const dateOnly = typeof value === "string" && DATE_ONLY.test(value);
  return d.toLocaleDateString("en-US", dateOnly ? { ...format, timeZone: "UTC" } : { timeZone: "America/Costa_Rica", ...format });
}

/** "Dec 24" for a day this year, "Jan 5, 2027" for any other year. For a date column (YYYY-MM-DD). */
export function formatShortDate(value: string | null | undefined, now: Date = new Date()): string {
  if (!value) return "";
  const thisYear = hubToday(now).slice(0, 4);
  return formatDate(value, value.slice(0, 4) === thisYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

export function formatNumber(n: number | null | undefined): string {
  return new Intl.NumberFormat("en-US").format(n ?? 0);
}

export function formatBytes(bytes: number | null | undefined): string {
  const b = bytes ?? 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function firstName(fullName: string | null | undefined): string {
  return (fullName ?? "").trim().split(/\s+/)[0] || "there";
}

export function initials(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "XM";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Request header set by proxy.ts with the path and query that were asked for. */
export const REQUESTED_PATH_HEADER = "x-hub-requested-path";

/**
 * Only allow same-origin relative redirects. Browsers read "\" as "/" and drop tabs and
 * line breaks from an address, so "/\evil.com" and "/<tab>/evil.com" are "//evil.com".
 */
export function safeNext(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !/^\/(?![/\\])[^\u0000-\u001f\u007f]*$/.test(next)) return fallback;
  return next;
}

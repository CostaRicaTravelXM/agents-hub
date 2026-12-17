/**
 * The two lists of a report as Excel files: who has completed everything, and everyone
 * who finished something in the period. Unlike the email, nothing is cut short. No I/O.
 */
import type { ReportAgent, ReportData } from "@/lib/reports/build";
import { periodLabel } from "@/lib/reports/schedule";
import { buildXlsx, type Sheet } from "@/lib/reports/xlsx";

export const LISTS = ["graduates", "completions"] as const;
export type List = (typeof LISTS)[number];
export const isList = (v: unknown): v is List => LISTS.includes(v as List);

/** Where each list of one report can be downloaded. */
export type Downloads = Record<List, string>;

const COSTA_RICA_OFFSET_MS = -6 * 3600_000;
/** The calendar day in Costa Rica, as a date Excel shows as that same day. */
const day = (iso: string) => {
  const local = new Date(new Date(iso).getTime() + COSTA_RICA_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
};

const WHO = [
  { header: "Name", width: 30 },
  { header: "Email", width: 34 },
  { header: "Company", width: 30 },
  { header: "Country", width: 18 },
];
const who = (a: ReportAgent) => [a.name?.trim() || "", a.email, a.company ?? "", a.country ?? ""];
const yesNo = (v: boolean) => (v ? "Yes" : "No");

export function reportSheets(d: ReportData, list: List): Sheet[] {
  if (list === "graduates") {
    return [
      {
        name: "Completed everything",
        columns: [...WHO, { header: `Completed all ${d.courseCount} on`, width: 22 }, { header: "New this period", width: 16 }],
        rows: d.graduates.map((a) => [...who(a), a.graduatedAt ? day(a.graduatedAt) : null, yesNo(a.newGraduate)]),
      },
    ];
  }
  return [
    {
      name: "Agents",
      columns: [
        ...WHO,
        { header: "Finished this period", width: 20 },
        { header: "What they finished this period", width: 60 },
        { header: "Finished so far", width: 16 },
        { header: `Out of`, width: 10 },
        { header: "Completed everything", width: 22 },
      ],
      rows: d.agents.map((a) => [...who(a), a.inPeriod.length, a.inPeriod.map((c) => c.title).join("; "), a.total, d.courseCount, yesNo(a.graduate)]),
    },
    {
      name: "Each completion",
      columns: [...WHO, { header: "Course", width: 44 }, { header: "Finished on", width: 16 }],
      rows: d.agents.flatMap((a) => a.inPeriod.map((c) => [...who(a), c.title, day(c.completedAt)])),
    },
  ];
}

export function reportXlsx(d: ReportData, list: List): Uint8Array {
  return buildXlsx(reportSheets(d, list));
}

/** "travelxm-completed-everything-dec-1-15-2026.xlsx" */
export function reportFileName(d: ReportData, list: List): string {
  const period = periodLabel(d.period)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `travelxm-${list === "graduates" ? "completed-everything" : "completions"}-${period}.xlsx`;
}

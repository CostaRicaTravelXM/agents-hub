/**
 * A report as Excel. Unlike the email, nothing is cut short. No I/O.
 */
import { FACTS, agentFacts, crmFields, type AgentInfo } from "@/lib/hub/agent-facts";
import type { AgentRow, ReportData } from "@/lib/reports/build";
import { periodLabel } from "@/lib/reports/schedule";
import { buildXlsx, type Sheet } from "@/lib/reports/xlsx";

/**
 * The two lists behind the buttons of report emails sent before the file was attached (20 Dec 2026
 * to the deploy of this change). shortcut: remove with /api/reports/download once those links are 90 days old.
 */
export const LISTS = ["graduates", "completions"] as const;
export type List = (typeof LISTS)[number];
export const isList = (v: unknown): v is List => LISTS.includes(v as List);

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
const who = (a: AgentRow) => [a.name?.trim() || "", a.email, a.company ?? "", a.country ?? ""];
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

/** "travelxm-completed-everything-dec-1-15-2026.xlsx", or "travelxm-agents-…" for the whole report. */
export function reportFileName(d: ReportData, list?: List): string {
  const period = periodLabel(d.period)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `travelxm-${list === "graduates" ? "completed-everything" : (list ?? "agents")}-${period}.xlsx`;
}

/* ------------------------------------------------------------------ the file attached to the email */

/** Company and country come with the other facts, not twice. */
const PERSON = WHO.slice(0, 2);
const person = (a: AgentRow) => [a.name?.trim() || "", a.email];
const FACT_COLUMNS = FACTS.map((f) => ({ header: f.group === "Zoho" ? `Zoho: ${f.label.toLowerCase()}` : f.label, width: f.width }));

/**
 * The whole report in one file: the agents of the period with everything TravelXM knows
 * about them, their certificates, and everyone who completed every course. A coloured row
 * is an agent who completed every course. `info`: by agent id (lib/hub/agent-info.ts).
 */
export function workbookSheets(d: ReportData, info: Map<string, AgentInfo>): Sheet[] {
  const all = `Completed all ${d.courseCount}`;
  const facts = (a: AgentRow) => {
    const i = info.get(a.id);
    return i ? agentFacts(i).map((f) => f.value) : [];
  };
  const done = new Set(d.graduates.map((a) => a.id));
  const marked = (rows: AgentRow[]) => new Set(rows.flatMap((a, i) => (done.has(a.id) ? [i] : [])));

  const agents = d.agents.toSorted((a, b) => b.total - a.total || b.inPeriod.length - a.inPeriod.length);
  const people = [...new Map([...agents, ...d.graduates].map((a) => [a.id, a])).values()];
  const zoho = people.flatMap((a) => {
    const crm = info.get(a.id)?.crm;
    return crm ? [{ agent: a, fields: new Map(crmFields(crm.record)) }] : [];
  });
  const zohoFields = [...new Set(zoho.flatMap((z) => [...z.fields.keys()]))].sort((a, b) => a.localeCompare(b, "en"));

  return [
    {
      name: "Agents",
      columns: [...PERSON, { header: all, width: 18 }, { header: "Classes completed", width: 18 }, { header: "In this period", width: 14 }, { header: "What they completed in this period", width: 60 }, ...FACT_COLUMNS],
      rows: agents.map((a) => [...person(a), yesNo(a.graduate), `${a.total} of ${d.courseCount}`, a.inPeriod.length, a.inPeriod.map((c) => c.title).join("; "), ...facts(a)]),
      highlight: marked(agents),
    },
    {
      name: "Certificates",
      columns: [...PERSON, { header: "Certificate", width: 44 }, { header: "Received on", width: 16 }, { header: "Code", width: 22 }],
      rows: d.certificates.map((c) => [...person(c.agent), c.title, day(c.issuedAt), c.code]),
      highlight: marked(d.certificates.map((c) => c.agent)),
    },
    {
      name: all,
      columns: [...PERSON, { header: "Completed on", width: 16 }, { header: "New in this period", width: 18 }, ...FACT_COLUMNS],
      rows: d.graduates.map((a) => [...person(a), a.graduatedAt ? day(a.graduatedAt) : null, yesNo(a.newGraduate), ...facts(a)]),
      highlight: marked(d.graduates),
    },
    ...(d.newAgents.length ? [{ name: "New agents", columns: [...WHO, { header: "Registered on", width: 16 }], rows: d.newAgents.map((a) => [...who(a), day(a.createdAt)]) }] : []),
    ...(zoho.length
      ? [{ name: "Everything in Zoho", columns: [...PERSON, ...zohoFields.map((header) => ({ header, width: 24 }))], rows: zoho.map((z) => [...person(z.agent), ...zohoFields.map((f) => z.fields.get(f))]), highlight: marked(zoho.map((z) => z.agent)) }]
      : []),
  ];
}

export function workbookXlsx(d: ReportData, info: Map<string, AgentInfo>): Uint8Array {
  return buildXlsx(workbookSheets(d, info));
}

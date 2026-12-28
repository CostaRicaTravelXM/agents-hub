/**
 * Turns raw completions into the report: who finished what in the period, and who
 * has now finished every course it covers. No I/O, so it is tested on its own.
 */
import type { Period } from "@/lib/reports/schedule";

export const SECTIONS = ["graduates", "completions", "courses", "new_agents"] as const;
export type Section = (typeof SECTIONS)[number];
export const SECTION_LABEL: Record<Section, { title: string; hint: string }> = {
  graduates: { title: "Agents who completed everything", hint: "Highlights who finished every course in the report, new ones first." },
  completions: { title: "Completions in the period", hint: "Each agent and the courses they finished since the last report." },
  courses: { title: "Totals per course", hint: "How many agents finished each course, in the period and in total." },
  new_agents: { title: "New agents", hint: "Who registered since the last report." },
};

export type CourseRow = { id: string; title: string };
export type AgentRow = { id: string; name: string | null; email: string; company: string | null; country: string | null };
export type CompletionRow = { agent: AgentRow; courseId: string; completedAt: string };
export type CertificateRow = { agent: AgentRow; title: string; code: string; issuedAt: string };
export type NewAgentRow = AgentRow & { createdAt: string };

export type ReportAgent = AgentRow & {
  /** Courses finished inside the period, oldest first. */
  inPeriod: { title: string; completedAt: string }[];
  /** Courses finished up to the end of the period, out of `courseCount`. */
  total: number;
  /** Finished every course the report covers. */
  graduate: boolean;
  /** When they finished the last one. */
  graduatedAt: string | null;
  /** That last one was finished inside the period. */
  newGraduate: boolean;
};

export type ReportData = {
  period: Period;
  scope: string;
  /** "masterclasses" or "courses": how the email names what the report covers. */
  unit: string;
  courseCount: number;
  totals: { completions: number; activeAgents: number; newGraduates: number; graduates: number; newAgents: number };
  /** Everyone who finished at least one course in the period: new graduates first, then most courses. */
  agents: ReportAgent[];
  /** Everyone who has finished every course, new ones first. */
  graduates: ReportAgent[];
  courses: { title: string; inPeriod: number; total: number }[];
  newAgents: NewAgentRow[];
  /** Certificates earned in the period, newest first. */
  certificates: CertificateRow[];
};

const displayName = (a: AgentRow) => a.name?.trim() || a.email;

export function buildReport(input: { period: Period; scope: string; unit: string; courses: CourseRow[]; completions: CompletionRow[]; newAgents: NewAgentRow[]; certificates: CertificateRow[] }): ReportData {
  const { period, courses } = input;
  const start = period.start.getTime();
  const end = period.end.getTime();
  const titles = new Map(courses.map((c) => [c.id, c.title]));
  const inPeriod = (iso: string) => {
    const t = new Date(iso).getTime();
    return t > start && t <= end;
  };

  const byAgent = new Map<string, { agent: AgentRow; rows: CompletionRow[] }>();
  const perCourse = new Map(courses.map((c) => [c.id, { inPeriod: 0, total: 0 }]));
  for (const row of input.completions) {
    // Only courses the report covers, and nothing finished after the period closed.
    if (!titles.has(row.courseId) || new Date(row.completedAt).getTime() > end) continue;
    const entry = byAgent.get(row.agent.id) ?? { agent: row.agent, rows: [] };
    entry.rows.push(row);
    byAgent.set(row.agent.id, entry);
    const tally = perCourse.get(row.courseId)!;
    tally.total += 1;
    if (inPeriod(row.completedAt)) tally.inPeriod += 1;
  }

  const everyone: ReportAgent[] = [...byAgent.values()].map(({ agent, rows }) => {
    const sorted = rows.toSorted((a, b) => a.completedAt.localeCompare(b.completedAt));
    const graduate = courses.length > 0 && new Set(rows.map((r) => r.courseId)).size === courses.length;
    const graduatedAt = graduate ? sorted.at(-1)!.completedAt : null;
    return {
      ...agent,
      inPeriod: sorted.filter((r) => inPeriod(r.completedAt)).map((r) => ({ title: titles.get(r.courseId)!, completedAt: r.completedAt })),
      total: new Set(rows.map((r) => r.courseId)).size,
      graduate,
      graduatedAt,
      newGraduate: Boolean(graduatedAt && inPeriod(graduatedAt)),
    };
  });

  const byName = (a: ReportAgent, b: ReportAgent) => displayName(a).localeCompare(displayName(b), "en", { sensitivity: "base" });
  const agents = everyone
    .filter((a) => a.inPeriod.length > 0)
    .sort((a, b) => Number(b.newGraduate) - Number(a.newGraduate) || b.inPeriod.length - a.inPeriod.length || b.total - a.total || byName(a, b));
  const graduates = everyone
    .filter((a) => a.graduate)
    .sort((a, b) => Number(b.newGraduate) - Number(a.newGraduate) || (b.graduatedAt ?? "").localeCompare(a.graduatedAt ?? "") || byName(a, b));
  const newAgents = input.newAgents.filter((a) => inPeriod(a.createdAt)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    period,
    scope: input.scope,
    unit: input.unit,
    courseCount: courses.length,
    totals: {
      completions: agents.reduce((n, a) => n + a.inPeriod.length, 0),
      activeAgents: agents.length,
      newGraduates: graduates.filter((a) => a.newGraduate).length,
      graduates: graduates.length,
      newAgents: newAgents.length,
    },
    agents,
    graduates,
    courses: courses.map((c) => ({ title: c.title, ...perCourse.get(c.id)! })),
    newAgents,
    certificates: input.certificates.filter((c) => inPeriod(c.issuedAt)).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
  };
}

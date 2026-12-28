import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildReport, type CompletionRow } from "@/lib/reports/build";
import type { AgentInfo } from "@/lib/hub/agent-facts";
import { reportFileName, reportSheets, reportXlsx, workbookSheets, workbookXlsx } from "@/lib/reports/excel";
import { buildXlsx } from "@/lib/reports/xlsx";
import { renderReportHtml, renderReportText, reportSubject } from "@/lib/reports/render";
import { escapeHtml } from "@/lib/hub/email-templates";
import { choosePeriod, closeBefore, customPeriod, everythingUpTo, lastClose, nextClose, periodEndingAt, periodFromQuery, periodLabel, reportToday } from "@/lib/reports/schedule";

// 6 pm in Costa Rica is midnight UTC the next day.
const cr = (iso: string) => new Date(`${iso}-06:00`);

const twice = { frequency: "semimonthly", weekday: 0 } as const;

describe("report schedule", () => {
  it("covers the days chosen by hand exactly as the automatic report for those days would", () => {
    const now = cr("2026-12-20T10:00:00");
    expect(reportToday(now)).toBe("2026-12-20");
    expect(reportToday(cr("2026-12-20T23:30:00"))).toBe("2026-12-20");
    // Dec 1 to 15 is the semimonthly period that closes on the 15th.
    const chosen = customPeriod({ from: "2026-12-01", to: "2026-12-15" }, now)!;
    expect(chosen).toEqual(periodEndingAt(twice, cr("2026-12-15T18:00:00")));
    expect(periodLabel(chosen)).toBe("Dec 1 – 15, 2026");
    expect(choosePeriod(twice, { from: "2026-12-01", to: "2026-12-15" }, now)).toEqual(chosen);
    // One day, and a range across a year.
    expect(periodLabel(customPeriod({ from: "2026-12-10", to: "2026-12-10" }, now)!)).toBe("Dec 10, 2026");
    expect(periodLabel(customPeriod({ from: "2025-12-28", to: "2026-01-03" }, now)!)).toBe("Dec 28, 2025 – Jan 3, 2026");
    // Ending today runs up to now, evening included.
    const late = cr("2026-12-20T21:00:00");
    expect(customPeriod({ from: "2026-12-18", to: "2026-12-20" }, late)!.end).toEqual(late);
    expect(periodLabel(customPeriod({ from: "2026-12-18", to: "2026-12-20" }, late)!)).toBe("Dec 18 – 20, 2026");
  });

  it("refuses chosen days that are out of order, in the future or not real dates", () => {
    const now = cr("2026-12-20T10:00:00");
    expect(customPeriod({ from: "2026-12-15", to: "2026-12-01" }, now)).toBeNull();
    expect(customPeriod({ from: "2026-12-01", to: "2026-12-21" }, now)).toBeNull();
    expect(customPeriod({ from: "2026-02-31", to: "2026-03-05" }, now)).toBeNull();
    expect(customPeriod({ from: "yesterday", to: "2026-12-01" }, now)).toBeNull();
    expect(customPeriod({ from: "2020-01-01", to: "2026-12-01" }, now)).toBeNull();
    expect(() => choosePeriod(twice, { from: "2026-12-15", to: "2026-12-01" }, now)).toThrow(/first and a last day/);
  });

  it("closes on the 15th and the last day of the month at 6 pm Costa Rica time", () => {
    expect(lastClose(twice, cr("2026-12-11T09:00:00"))).toEqual(cr("2026-11-30T18:00:00"));
    expect(nextClose(twice, cr("2026-12-11T09:00:00"))).toEqual(cr("2026-12-15T18:00:00"));
    expect(nextClose(twice, cr("2026-12-15T18:00:01"))).toEqual(cr("2026-12-31T18:00:00"));
    // The job runs at the close itself, and that moment already counts.
    expect(lastClose(twice, cr("2026-12-15T18:00:00"))).toEqual(cr("2026-12-15T18:00:00"));
    expect(lastClose(twice, cr("2026-12-15T17:59:59"))).toEqual(cr("2026-11-30T18:00:00"));
  });

  it("knows the last day of short months and of leap years", () => {
    expect(nextClose(twice, cr("2027-02-20T12:00:00"))).toEqual(cr("2027-02-28T18:00:00"));
    expect(nextClose(twice, cr("2028-02-20T12:00:00"))).toEqual(cr("2028-02-29T18:00:00"));
    expect(closeBefore(twice, cr("2027-01-15T18:00:00"))).toEqual(cr("2026-12-31T18:00:00"));
  });

  it("covers everything since the close before, with no gap between two reports", () => {
    const a = periodEndingAt(twice, cr("2026-12-15T18:00:00"));
    const b = periodEndingAt(twice, cr("2026-12-31T18:00:00"));
    expect(a.start).toEqual(cr("2026-11-30T18:00:00"));
    expect(b.start).toEqual(a.end);
    expect(periodLabel(a)).toBe("Dec 1 – 15, 2026");
    expect(periodLabel(b)).toBe("Dec 16 – 31, 2026");
  });

  it("sends monthly reports on the last day and weekly ones on their weekday", () => {
    const monthly = { frequency: "monthly", weekday: 0 } as const;
    expect(periodLabel(periodEndingAt(monthly, lastClose(monthly, cr("2027-01-03T08:00:00"))))).toBe("Dec 1 – 31, 2026");
    const fridays = { frequency: "weekly", weekday: 5 } as const;
    // 2026-12-11 is a Friday.
    expect(lastClose(fridays, cr("2026-12-11T17:00:00"))).toEqual(cr("2026-12-04T18:00:00"));
    expect(lastClose(fridays, cr("2026-12-11T19:00:00"))).toEqual(cr("2026-12-11T18:00:00"));
    expect(nextClose(fridays, cr("2026-12-11T19:00:00"))).toEqual(cr("2026-12-18T18:00:00"));
    expect(periodLabel(periodEndingAt(fridays, cr("2026-12-11T18:00:00")))).toBe("Dec 5 – 11, 2026");
    // Across the year end.
    expect(periodLabel(periodEndingAt(fridays, cr("2027-01-01T18:00:00")))).toBe("Dec 26, 2026 – Jan 1, 2027");
  });

  it("offers the period so far and the last full one for a send by hand", () => {
    const now = cr("2026-12-11T09:00:00");
    expect(periodLabel(choosePeriod(twice, "current", now))).toBe("Dec 1 – 11, 2026");
    expect(periodLabel(choosePeriod(twice, "last", now))).toBe("Nov 16 – 30, 2026");
    // Minutes after a close the period so far is still that same evening.
    expect(periodLabel(choosePeriod(twice, "current", cr("2026-12-15T18:20:00")))).toBe("Dec 15, 2026");
  });
});

describe("buildReport", () => {
  const period = { start: cr("2026-11-30T18:00:00"), end: cr("2026-12-15T18:00:00") };
  const courses = [
    { id: "c1", title: "Selling Costa Rica" },
    { id: "c2", title: "Guanacaste" },
  ];
  const agent = (id: string, name: string) => ({ id, name, email: `${id}@agency.test`, company: "Sun Travel", country: "US" });
  const done = (a: ReturnType<typeof agent>, courseId: string, at: string): CompletionRow => ({ agent: a, courseId, completedAt: cr(at).toISOString() });
  const ana = agent("ana", "Ana Mora");
  const ben = agent("ben", "Ben Ruiz");
  const cleo = agent("cleo", "Cleo Vargas");
  const report = buildReport({
    period,
    scope: "Masterclasses",
    unit: "masterclasses",
    courses,
    completions: [
      // Ana finished the first one last month and the last one in this period: a new graduate.
      done(ana, "c1", "2026-11-10T10:00:00"),
      done(ana, "c2", "2026-12-03T10:00:00"),
      // Ben finished both before this period.
      done(ben, "c1", "2026-10-01T10:00:00"),
      done(ben, "c2", "2026-10-02T10:00:00"),
      // Cleo finished one in the period, and one after it closed (not this report's business).
      done(cleo, "c1", "2026-12-14T10:00:00"),
      done(cleo, "c2", "2026-12-20T10:00:00"),
      // A course outside the report.
      done(cleo, "other", "2026-12-05T10:00:00"),
    ],
    newAgents: [
      { ...agent("dan", "Dan Soto"), createdAt: cr("2026-12-02T09:00:00").toISOString() },
      { ...agent("old", "Old Timer"), createdAt: cr("2026-11-01T09:00:00").toISOString() },
    ],
    certificates: [
      { agent: cleo, title: "Selling Costa Rica", code: "TXM-CLEO", issuedAt: cr("2026-12-14T10:01:00").toISOString() },
      { agent: ana, title: "Guanacaste", code: "TXM-ANA", issuedAt: cr("2026-12-03T10:01:00").toISOString() },
      { agent: ben, title: "Guanacaste", code: "TXM-BEN", issuedAt: cr("2026-10-02T10:01:00").toISOString() },
    ],
  });

  it("counts only completions inside the period, of the courses it covers", () => {
    expect(report.totals).toEqual({ completions: 2, activeAgents: 2, newGraduates: 1, graduates: 2, newAgents: 1 });
    expect(report.courses).toEqual([
      { title: "Selling Costa Rica", inPeriod: 1, total: 3 },
      { title: "Guanacaste", inPeriod: 1, total: 2 },
    ]);
  });

  it("puts whoever completed everything in this period first", () => {
    expect(report.agents.map((a) => [a.name, a.total, a.graduate])).toEqual([
      ["Ana Mora", 2, true],
      ["Cleo Vargas", 1, false],
    ]);
    expect(report.graduates.map((a) => [a.name, a.newGraduate])).toEqual([
      ["Ana Mora", true],
      ["Ben Ruiz", false],
    ]);
    expect(report.newAgents.map((a) => a.name)).toEqual(["Dan Soto"]);
  });

  it("has no graduates when the report covers no courses", () => {
    const none = buildReport({ period, scope: "All courses", unit: "courses", courses: [], completions: [done(ana, "c1", "2026-12-03T10:00:00")], newAgents: [], certificates: [] });
    expect(none.graduates).toEqual([]);
    expect(none.totals.completions).toBe(0);
  });

  it("renders a branded email that escapes what agents typed", () => {
    const sneaky = buildReport({ period, scope: "Masterclasses", unit: "masterclasses", courses, completions: [done({ ...ana, name: "<script>alert(1)</script>" }, "c1", "2026-12-03T10:00:00")], newAgents: [], certificates: [] });
    const options = { name: "Masterclass completions", note: "Hello <b>team</b>", sections: ["graduates", "completions", "courses", "new_agents"] as const, appUrl: "https://hub.travelxm.com" };
    const html = renderReportHtml(sneaky, { ...options, sections: [...options.sections] });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Hello &lt;b&gt;team&lt;/b&gt;");
    expect(html).toContain("Dec 1 – 15, 2026");
    expect(reportSubject(report, { name: "Masterclass completions", test: true })).toBe("[Test] Masterclass completions: Dec 1 – 15, 2026");
    expect(escapeHtml(`"a" & 'b'`)).toBe("&quot;a&quot; &amp; &#39;b&#39;");

    const full = renderReportHtml(report, { ...options, sections: ["graduates"] });
    expect(full).toContain("New in this period: 1");
    expect(full).toContain("Completed all 2 masterclasses");
    expect(full).not.toContain("Totals per course");
    expect(renderReportText(report, { ...options, sections: ["graduates", "completions"] })).toContain("* NEW Ana Mora, Sun Travel");
  });
  it("says what the attached Excel holds, and carries no download link", () => {
    const options = { name: "Masterclass completions", sections: ["graduates", "completions"] as ("graduates" | "completions")[], appUrl: "https://hub.travelxm.com" };
    const note = "The Excel file attached to this email has the details of every agent and the 2 certificates received in this period. Agents who completed all 2 masterclasses are in yellow.";
    expect(renderReportHtml(report, options)).toContain(note);
    expect(renderReportText(report, options)).toContain(note);
    expect(renderReportHtml(report, options)).not.toContain("/api/reports/download");
  });

  it("speaks of everything so far when the report covers it all", () => {
    const all = everythingUpTo(cr("2026-12-15T18:00:00"));
    const options = { name: "Masterclass completions", sections: ["graduates", "completions", "courses"] as ("graduates" | "completions" | "courses")[], appUrl: "https://hub.travelxm.com" };
    const html = renderReportHtml({ ...report, period: all, graduates: report.graduates.filter((a) => a.newGraduate) }, options);
    expect(html).toContain("Everything up to Dec 15, 2026");
    expect(html).toContain("Completions so far");
    expect(html).not.toMatch(/this period/i);
    expect(periodFromQuery(twice, new URLSearchParams("period=all"), cr("2026-12-15T18:00:00"))).toEqual(all);
  });

  it("puts the whole report in one file: details, certificates, who completed everything in yellow, and all of Zoho", () => {
    const info = new Map<string, AgentInfo>([
      ["ana", { profile: { company: "Sun Travel", country: "US", phone: "+1 305 555 0100", job_title: null, is_independent: false }, answers: { host_affiliated: "yes", host_agency: "Cruise Brothers" }, intake: null, crm: { module: "Contacts", id: "1", record: { Mailing_City: "Miami", Partner_Type: "Travel Agent under host agency", Rating: "Gold", $locked: true } } }],
    ]);
    const [agents, certificates, everything, newAgents, zoho] = workbookSheets(report, info);
    const cellOf = (sheet: typeof agents, row: number, header: string) => sheet.rows[row][sheet.columns.findIndex((c) => c.header === header)];
    expect(agents.rows.map((r) => r.slice(0, 6))).toEqual([
      ["Ana Mora", "ana@agency.test", "Yes", "2 of 2", 1, "Guanacaste"],
      ["Cleo Vargas", "cleo@agency.test", "No", "1 of 2", 1, "Selling Costa Rica"],
    ]);
    expect(["Phone", "City", "Works as", "Company or agency", "Host agency"].map((h) => cellOf(agents, 0, h))).toEqual(["+1 305 555 0100", "Miami", "Travel Agent under host agency", "Sun Travel", "Cruise Brothers"]);
    expect([...agents.highlight!]).toEqual([0]);
    expect(certificates.rows.map((r) => [r[0], r[2], r[4]])).toEqual([["Cleo Vargas", "Selling Costa Rica", "TXM-CLEO"], ["Ana Mora", "Guanacaste", "TXM-ANA"]]);
    expect([...certificates.highlight!]).toEqual([1]);
    expect(everything.name).toBe("Completed all 2");
    expect(everything.rows.map((r) => r[0])).toEqual(["Ana Mora", "Ben Ruiz"]);
    expect(newAgents.rows.map((r) => r[0])).toEqual(["Dan Soto"]);
    expect(zoho.columns.map((c) => c.header)).toEqual(["Name", "Email", "Mailing City", "Partner Type", "Rating"]);
    expect(reportFileName(report)).toBe("travelxm-agents-dec-1-15-2026.xlsx");

    const xml = strFromU8(unzipSync(workbookXlsx(report, info))["xl/worksheets/sheet1.xml"]);
    // Ana's row is coloured all the way, empty cells too; Cleo's is not.
    expect(xml).toContain('<c r="A2" t="inlineStr" s="3">');
    expect(xml).toMatch(/<c r="[A-Z]+2" s="3"\/>/);
    expect(xml).toContain('<c r="A3" t="inlineStr"><is>');
  });

  it("lists everyone who completed everything, and everyone who finished something, for Excel", () => {
    const [everything] = reportSheets(report, "graduates");
    expect(everything.columns.map((c) => c.header)).toEqual(["Name", "Email", "Company", "Country", "Completed all 2 on", "New this period"]);
    expect(everything.rows).toEqual([
      ["Ana Mora", "ana@agency.test", "Sun Travel", "US", new Date(Date.UTC(2026, 11, 3)), "Yes"],
      ["Ben Ruiz", "ben@agency.test", "Sun Travel", "US", new Date(Date.UTC(2026, 9, 2)), "No"],
    ]);
    const [agents, each] = reportSheets(report, "completions");
    expect(agents.rows).toEqual([
      ["Ana Mora", "ana@agency.test", "Sun Travel", "US", 1, "Guanacaste", 2, 2, "Yes"],
      ["Cleo Vargas", "cleo@agency.test", "Sun Travel", "US", 1, "Selling Costa Rica", 1, 2, "No"],
    ]);
    expect(each.rows.map((r) => [r[0], r[4]])).toEqual([
      ["Ana Mora", "Guanacaste"],
      ["Cleo Vargas", "Selling Costa Rica"],
    ]);
    expect(reportFileName(report, "graduates")).toBe("travelxm-completed-everything-dec-1-15-2026.xlsx");
    expect(reportFileName(report, "completions")).toBe("travelxm-completions-dec-1-15-2026.xlsx");
  });

  it("writes a real .xlsx file, with what agents typed kept as plain text", () => {
    const files = unzipSync(reportXlsx(report, "completions"));
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
    expect(strFromU8(files["xl/workbook.xml"])).toContain(`<sheet name="Agents" sheetId="1" r:id="rId1"/><sheet name="Each completion" sheetId="2" r:id="rId2"/>`);
    const sheet = strFromU8(files["xl/worksheets/sheet2.xml"]);
    expect(sheet).toContain(`<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Name</t></is></c>`);
    // Dec 3, 2026 as an Excel date.
    expect(sheet).toContain(`<c r="F2" s="2"><v>46359</v></c>`);

    const odd = strFromU8(unzipSync(buildXlsx([{ name: "A/B", columns: [{ header: "Name", width: 10 }], rows: [["=HYPERLINK(\"x\") & <b>\u0001"], [null], [7]] }]))["xl/worksheets/sheet1.xml"]);
    expect(odd).toContain(`<c r="A2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;x&quot;) &amp; &lt;b&gt;</t></is></c>`);
    expect(odd).toContain(`<row r="3"></row><row r="4"><c r="A4"><v>7</v></c></row>`);
  });
});

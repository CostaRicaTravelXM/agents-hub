import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildReport, type CompletionRow } from "@/lib/reports/build";
import { reportFileName, reportSheets, reportXlsx } from "@/lib/reports/excel";
import { buildXlsx } from "@/lib/reports/xlsx";
import { escapeHtml, renderReportHtml, renderReportText, reportSubject } from "@/lib/reports/render";
import { choosePeriod, closeBefore, customPeriod, lastClose, nextClose, periodEndingAt, periodLabel, reportToday } from "@/lib/reports/schedule";

// 6 pm in Costa Rica is midnight UTC the next day.
const cr = (iso: string) => new Date(`${iso}-06:00`);

describe("report schedule", () => {
  const twice = { frequency: "semimonthly", weekday: 0 } as const;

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
    const none = buildReport({ period, scope: "All courses", unit: "courses", courses: [], completions: [done(ana, "c1", "2026-12-03T10:00:00")], newAgents: [] });
    expect(none.graduates).toEqual([]);
    expect(none.totals.completions).toBe(0);
  });

  it("renders a branded email that escapes what agents typed", () => {
    const sneaky = buildReport({ period, scope: "Masterclasses", unit: "masterclasses", courses, completions: [done({ ...ana, name: "<script>alert(1)</script>" }, "c1", "2026-12-03T10:00:00")], newAgents: [] });
    const options = { name: "Masterclass completions", note: "Hello <b>team</b>", sections: ["graduates", "completions", "courses", "new_agents"] as const, appUrl: "https://hub.travelxm.com" };
    const html = renderReportHtml(sneaky, { ...options, sections: [...options.sections] });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Hello &lt;b&gt;team&lt;/b&gt;");
    expect(html).toContain("Dec 1 – 15, 2026");
    expect(reportSubject(report, { name: "Masterclass completions", test: true })).toBe("[Test] Masterclass completions: Dec 1 – 15, 2026");
    expect(escapeHtml(`"a" & 'b'`)).toBe("&quot;a&quot; &amp; &#39;b&#39;");

    const full = renderReportHtml(report, { ...options, sections: ["graduates"] });
    expect(full).toContain("New this period: 1");
    expect(full).toContain("Completed all 2 masterclasses");
    expect(full).not.toContain("Totals per course");
    expect(renderReportText(report, { ...options, sections: ["graduates", "completions"] })).toContain("* NEW Ana Mora, Sun Travel");
  });
  it("puts an Excel button under each list only when the links are given", () => {
    const options = { name: "Masterclass completions", sections: ["graduates", "completions"] as ("graduates" | "completions")[], appUrl: "https://hub.travelxm.com" };
    const downloads = { graduates: "https://hub.travelxm.com/api/reports/download/abc?list=graduates", completions: "https://hub.travelxm.com/api/reports/download/abc?list=completions" };
    expect(renderReportHtml(report, options)).not.toContain("in Excel");
    const html = renderReportHtml(report, { ...options, downloads });
    expect(html).toContain(`href="${downloads.graduates}"`);
    expect(html).toContain(`href="${downloads.completions}"`);
    expect(html.match(/Download this list in Excel \(2 agents\)/g)).toHaveLength(2);
    // A section left out of the report has no button either.
    expect(renderReportHtml(report, { ...options, sections: ["graduates"], downloads })).not.toContain("list=completions");
    expect(renderReportText(report, { ...options, downloads })).toContain(`Full list in Excel: ${downloads.completions}`);
    // Nothing to download from an empty list.
    const quiet = buildReport({ period, scope: "Masterclasses", unit: "masterclasses", courses, completions: [], newAgents: [] });
    expect(renderReportHtml(quiet, { ...options, downloads })).not.toContain("in Excel");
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

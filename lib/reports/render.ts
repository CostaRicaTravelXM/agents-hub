/**
 * The report as an email: the same look as the sign-in emails (canopy banner, white
 * sheet, Be Vietnam Pro), built from tables and inline styles so Outlook, Gmail and
 * Zoho Mail all show it the same. No I/O.
 */
import type { ReportAgent, ReportData, Section } from "@/lib/reports/build";
import type { Downloads } from "@/lib/reports/excel";
import { formatDay, periodLabel } from "@/lib/reports/schedule";

const FONT = "'Be Vietnam Pro',Helvetica,Arial,sans-serif";
const C = { ink: "#1D1A18", body: "#3D3733", muted: "#6B625C", line: "#EBE9E6", sunken: "#F5F5F3", primary: "#507C13", link: "#2F7031", tint: "#EEF4E4", toucan: "#FFC300" };
/** Long lists stop here and say how many more there are, so the email stays readable. */
const MAX = { newGraduates: 60, graduates: 40, agents: 120, newAgents: 40 };

export function escapeHtml(v: string | null | undefined): string {
  return (v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const who = (a: { name: string | null; email: string }) => a.name?.trim() || a.email;
const where = (a: { company: string | null; country: string | null }) => [a.company, a.country].filter(Boolean).join(" · ");

export type RenderOptions = {
  name: string;
  note?: string | null;
  sections: Section[];
  appUrl: string;
  test?: boolean;
  /** Where the Excel file of each list is. Without it the email has no download buttons. */
  downloads?: Downloads;
};

export function reportSubject(data: ReportData, o: Pick<RenderOptions, "name" | "test">): string {
  return `${o.test ? "[Test] " : ""}${o.name}: ${periodLabel(data.period)}`;
}

const pill = (text: string, bg = C.primary, color = "#FFFFFF") =>
  `<span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${bg};color:${color};font-size:13px;line-height:1.2;font-weight:600;white-space:nowrap;">${escapeHtml(text)}</span>`;

const heading = (title: string, sub?: string) =>
  `<tr><td style="padding:36px 0 14px;font-family:${FONT};">
    <h2 style="margin:0;font-size:20px;line-height:1.25;font-weight:700;letter-spacing:-0.01em;color:${C.ink};">${escapeHtml(title)}</h2>
    ${sub ? `<p style="margin:6px 0 0;font-size:15px;line-height:1.5;color:${C.muted};">${escapeHtml(sub)}</p>` : ""}
  </td></tr>`;

const empty = (text: string) =>
  `<tr><td style="padding:18px 20px;border-radius:14px;background:${C.sunken};font-family:${FONT};font-size:15px;line-height:1.5;color:${C.muted};">${escapeHtml(text)}</td></tr>`;

const more = (hidden: number, what: string, excel?: string) =>
  hidden > 0
    ? `<tr><td style="padding:12px 0 0;font-family:${FONT};font-size:14px;line-height:1.5;color:${C.muted};">And ${hidden} more ${escapeHtml(what)}. ${excel ? "The Excel file below has the full list." : "Open Admin for the full list."}</td></tr>`
    : "";

/** The button under a list that downloads all of it as an Excel file. */
const excelButton = (url: string | undefined, count: number) =>
  url && count > 0
    ? `<tr><td style="padding:20px 0 0;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="border-radius:999px;border:2px solid ${C.primary};background:#FFFFFF;">
        <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 24px;font-family:${FONT};font-size:15px;line-height:1;font-weight:600;color:${C.link};text-decoration:none;border-radius:999px;">Download this list in Excel (${plural(count, "agent")})</a>
      </td>
    </tr></table>
  </td></tr>`
    : "";

function kpi(value: number, label: string) {
  return `<td width="50%" style="padding:6px;vertical-align:top;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="padding:16px 18px;border:1px solid ${C.line};border-radius:14px;font-family:${FONT};">
        <div style="font-size:32px;line-height:1;font-weight:700;letter-spacing:-0.02em;color:${C.ink};">${value}</div>
        <div style="margin-top:8px;font-size:14px;line-height:1.35;color:${C.muted};">${escapeHtml(label)}</div>
      </td>
    </tr></table>
  </td>`;
}

function graduatesSection(d: ReportData, excel?: string) {
  const fresh = d.graduates.filter((a) => a.newGraduate);
  const earlier = d.graduates.filter((a) => !a.newGraduate);
  const all = `all ${d.courseCount} ${d.unit}`;
  let out = heading(`Completed ${all}`, "Agents who have finished every one. New this period first.");
  if (!d.graduates.length) return out + empty(`No one has completed ${all} yet.`);

  if (fresh.length) {
    const rows = fresh
      .slice(0, MAX.newGraduates)
      .map(
        (a, i) => `<tr><td style="padding:14px 0;${i ? `border-top:1px solid #FFFFFF;` : ""}font-family:${FONT};">
          <div style="font-size:17px;line-height:1.3;font-weight:700;color:${C.ink};">${escapeHtml(who(a))}</div>
          ${where(a) ? `<div style="margin-top:2px;font-size:15px;line-height:1.45;color:${C.body};">${escapeHtml(where(a))}</div>` : ""}
          <div style="margin-top:2px;font-size:14px;line-height:1.45;color:${C.muted};">${escapeHtml(a.email)} · finished ${escapeHtml(formatDay(a.graduatedAt!))}</div>
        </td></tr>`,
      )
      .join("");
    out += `<tr><td style="padding:20px 22px 8px;border-radius:14px;background:${C.tint};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="padding:0 0 6px;font-family:${FONT};">${pill(`New this period: ${fresh.length}`)}</td></tr>
        ${rows}
      </table>
    </td></tr>${more(fresh.length - MAX.newGraduates, "new graduates", excel)}`;
  } else {
    out += empty(`No one new completed ${all} in this period.`);
  }

  if (earlier.length) {
    const rows = earlier
      .slice(0, MAX.graduates)
      .map(
        (a) => `<tr>
          <td style="padding:10px 12px 10px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:15px;line-height:1.4;color:${C.ink};font-weight:600;">${escapeHtml(who(a))}${a.company ? `<span style="font-weight:400;color:${C.muted};"> · ${escapeHtml(a.company)}</span>` : ""}</td>
          <td align="right" style="padding:10px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:14px;line-height:1.4;color:${C.muted};white-space:nowrap;">${escapeHtml(formatDay(a.graduatedAt!))}</td>
        </tr>`,
      )
      .join("");
    out += `<tr><td style="padding:22px 0 4px;font-family:${FONT};font-size:15px;line-height:1.4;font-weight:600;color:${C.ink};">Completed everything before this period (${earlier.length})</td></tr>
      <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table></td></tr>${more(earlier.length - MAX.graduates, "from earlier periods", excel)}`;
  }
  return out + excelButton(excel, d.graduates.length);
}

function agentRow(a: ReportAgent, d: ReportData) {
  const courses = a.inPeriod
    .map((c) => `<div style="margin-top:4px;font-size:15px;line-height:1.45;color:${C.body};">${escapeHtml(c.title)} <span style="color:${C.muted};white-space:nowrap;">· ${escapeHtml(formatDay(c.completedAt))}</span></div>`)
    .join("");
  return `<tr><td style="padding:16px 0;border-bottom:1px solid ${C.line};font-family:${FONT};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="vertical-align:top;font-family:${FONT};">
        <div style="font-size:16px;line-height:1.3;font-weight:700;color:${C.ink};">${escapeHtml(who(a))}</div>
        <div style="font-size:14px;line-height:1.45;color:${C.muted};">${escapeHtml([where(a), a.email].filter(Boolean).join(" · "))}</div>
      </td>
      <td align="right" style="vertical-align:top;padding-left:12px;font-family:${FONT};">${a.graduate ? pill(`All ${d.courseCount} done`) : pill(`${a.total} of ${d.courseCount}`, C.sunken, C.ink)}</td>
    </tr></table>
    ${courses}
  </td></tr>`;
}

function completionsSection(d: ReportData, excel?: string) {
  const out = heading("Completions in this period", "Each agent and what they finished, with how far they are overall.");
  if (!d.agents.length) return out + empty(`No one finished any of the ${d.unit} in this period.`);
  return (
    out +
    `<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${C.line};">${d.agents
      .slice(0, MAX.agents)
      .map((a) => agentRow(a, d))
      .join("")}</table></td></tr>${more(d.agents.length - MAX.agents, "agents", excel)}` +
    excelButton(excel, d.agents.length)
  );
}

function coursesSection(d: ReportData) {
  const out = heading("Totals per course", "Agents who finished each one.");
  if (!d.courses.length) return out + empty("There are no published courses in this report yet.");
  const th = (t: string, align = "left") =>
    `<th align="${align}" style="padding:0 0 10px;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:13px;line-height:1.3;font-weight:600;color:${C.muted};white-space:nowrap;">${t}</th>`;
  const rows = d.courses
    .map(
      (c) => `<tr>
        <td style="padding:11px 12px 11px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:15px;line-height:1.4;color:${C.ink};">${escapeHtml(c.title)}</td>
        <td align="right" style="padding:11px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:15px;line-height:1.4;font-weight:700;color:${c.inPeriod ? C.primary : C.muted};">${c.inPeriod}</td>
        <td align="right" style="padding:11px 0 11px 20px;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:15px;line-height:1.4;color:${C.body};">${c.total}</td>
      </tr>`,
    )
    .join("");
  return out + `<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${th("Course")}${th("This period", "right")}${th("&nbsp;&nbsp;All time", "right")}</tr>${rows}</table></td></tr>`;
}

function newAgentsSection(d: ReportData) {
  const out = heading("New agents", "Registered since the last report.");
  if (!d.newAgents.length) return out + empty("No new agents registered in this period.");
  const rows = d.newAgents
    .slice(0, MAX.newAgents)
    .map(
      (a) => `<tr>
        <td style="padding:10px 12px 10px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:15px;line-height:1.4;color:${C.ink};font-weight:600;">${escapeHtml(who(a))}${where(a) ? `<span style="font-weight:400;color:${C.muted};"> · ${escapeHtml(where(a))}</span>` : ""}</td>
        <td align="right" style="padding:10px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:14px;line-height:1.4;color:${C.muted};white-space:nowrap;">${escapeHtml(formatDay(a.createdAt))}</td>
      </tr>`,
    )
    .join("");
  return out + `<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${C.line};">${rows}</table></td></tr>${more(d.newAgents.length - MAX.newAgents, "new agents")}`;
}

export function renderReportHtml(d: ReportData, o: RenderOptions): string {
  const has = (s: Section) => o.sections.includes(s);
  const label = periodLabel(d.period);
  const t = d.totals;
  const kpis = [
    kpi(t.completions, `${t.completions === 1 ? "completion" : "completions"} this period`),
    kpi(t.activeAgents, `${t.activeAgents === 1 ? "agent" : "agents"} finished something`),
    kpi(t.newGraduates, `completed all ${d.courseCount} ${d.unit} this period`),
    kpi(t.graduates, `have completed all ${d.courseCount} so far`),
  ];
  const title = escapeHtml(reportSubject(d, o));
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${title}</title>
    <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&amp;display=swap" rel="stylesheet" />
  </head>
  <body style="margin:0;padding:0;background:${C.sunken};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(`${plural(t.completions, "completion")} from ${plural(t.activeAgents, "agent")}; ${t.newGraduates} completed all ${d.courseCount} ${d.unit}.`)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.sunken};">
      <tr>
        <td align="center" style="padding:24px 12px 32px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;">
            <tr>
              <td style="line-height:0;font-size:0;border-radius:14px 14px 0 0;background:${C.primary};">
                <img src="https://media.travelxm.com/email/monteverde-banner-v1.jpg" width="640" alt="" style="display:block;width:100%;max-width:640px;height:auto;border:0;border-radius:14px 14px 0 0;" />
              </td>
            </tr>
            <tr>
              <td style="background:#FFFFFF;border-radius:0 0 14px 14px;padding:28px 32px 36px;font-family:${FONT};color:${C.body};">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr><td>
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="padding:0 12px 0 0;vertical-align:middle;">
                          <img src="https://media.travelxm.com/email/travelxm-logo-v2.png" width="48" height="48" alt="TravelXM" style="display:block;border:0;" />
                        </td>
                        <td style="vertical-align:middle;font-family:${FONT};">
                          <div style="font-size:20px;line-height:1;font-weight:700;letter-spacing:-0.02em;color:${C.ink};">TravelXM</div>
                          <div style="margin-top:4px;font-size:15px;line-height:1;font-weight:500;color:${C.muted};">Agents Hub</div>
                        </td>
                      </tr>
                    </table>
                  </td></tr>
                  <tr><td style="padding:28px 0 0;font-family:${FONT};">
                    ${o.test ? `<div style="margin:0 0 14px;">${pill("Test send: only you received this", C.toucan, "#000000")}</div>` : ""}
                    <h1 style="margin:0;font-size:30px;line-height:1.15;font-weight:700;letter-spacing:-0.02em;color:${C.ink};">${escapeHtml(o.name)}</h1>
                    <p style="margin:10px 0 0;font-size:17px;line-height:1.5;color:${C.body};"><strong style="font-weight:600;color:${C.ink};">${escapeHtml(label)}</strong> · ${escapeHtml(d.scope)} (${plural(d.courseCount, "course")})</p>
                    ${o.note?.trim() ? `<p style="margin:16px 0 0;font-size:17px;line-height:1.55;color:${C.body};">${escapeHtml(o.note.trim()).replace(/\r?\n/g, "<br />")}</p>` : ""}
                  </td></tr>
                  <tr><td style="padding:22px 0 0;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>${kpis[0]}${kpis[1]}</tr>
                      <tr>${kpis[2]}${kpis[3]}</tr>
                    </table>
                  </td></tr>
                  ${has("graduates") ? graduatesSection(d, o.downloads?.graduates) : ""}
                  ${has("completions") ? completionsSection(d, o.downloads?.completions) : ""}
                  ${has("courses") ? coursesSection(d) : ""}
                  ${has("new_agents") ? newAgentsSection(d) : ""}
                  <tr><td style="padding:36px 0 0;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                      <td style="border-radius:999px;background:${C.primary};">
                        <a href="${escapeHtml(o.appUrl)}/admin" style="display:inline-block;padding:15px 30px;font-family:${FONT};font-size:16px;line-height:1;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px;">Open the Hub admin</a>
                      </td>
                    </tr></table>
                  </td></tr>
                  <tr><td style="padding:28px 0 0;">
                    <p style="margin:0;padding:20px 0 0;border-top:1px solid ${C.line};font-family:${FONT};font-size:14px;line-height:1.55;color:${C.muted};">
                      The TravelXM Agents Hub sends this report automatically. Staff accounts are not counted. To change who receives it or how often, an admin can edit it in Admin, Reports.
                    </p>
                  </td></tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:24px 0 0;font-family:${FONT};font-size:15px;line-height:1.55;color:${C.muted};">
                TravelXM, San José, Costa Rica. <em>Pura Vida</em>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** The same report for mail apps that show plain text. */
export function renderReportText(d: ReportData, o: RenderOptions): string {
  const has = (s: Section) => o.sections.includes(s);
  const t = d.totals;
  const all = `all ${d.courseCount} ${d.unit}`;
  const lines: string[] = [
    `${o.test ? "[Test] " : ""}${o.name}`,
    `${periodLabel(d.period)} · ${d.scope} (${plural(d.courseCount, "course")})`,
    "",
    ...(o.note?.trim() ? [o.note.trim(), ""] : []),
    `${plural(t.completions, "completion")} this period, from ${plural(t.activeAgents, "agent")}.`,
    `${t.newGraduates} completed ${all} this period; ${t.graduates} so far.`,
  ];
  if (has("graduates")) {
    lines.push("", `COMPLETED ${all.toUpperCase()}`);
    if (!d.graduates.length) lines.push("No one yet.");
    for (const a of d.graduates.slice(0, MAX.newGraduates)) lines.push(`${a.newGraduate ? "* NEW " : "- "}${who(a)}${a.company ? `, ${a.company}` : ""} (${formatDay(a.graduatedAt!)})`);
    if (o.downloads && d.graduates.length) lines.push(`Full list in Excel: ${o.downloads.graduates}`);
  }
  if (has("completions")) {
    lines.push("", "COMPLETIONS IN THIS PERIOD");
    if (!d.agents.length) lines.push("None.");
    for (const a of d.agents.slice(0, MAX.agents)) lines.push(`- ${who(a)}${a.company ? `, ${a.company}` : ""} (${a.total} of ${d.courseCount}): ${a.inPeriod.map((c) => c.title).join("; ")}`);
    if (o.downloads && d.agents.length) lines.push(`Full list in Excel: ${o.downloads.completions}`);
  }
  if (has("courses")) {
    lines.push("", "TOTALS PER COURSE (this period / all time)");
    for (const c of d.courses) lines.push(`- ${c.title}: ${c.inPeriod} / ${c.total}`);
  }
  if (has("new_agents")) {
    lines.push("", "NEW AGENTS");
    if (!d.newAgents.length) lines.push("None.");
    for (const a of d.newAgents.slice(0, MAX.newAgents)) lines.push(`- ${who(a)}${a.company ? `, ${a.company}` : ""} (${formatDay(a.createdAt)})`);
  }
  lines.push("", `Hub admin: ${o.appUrl}/admin`, "TravelXM, San José, Costa Rica. Pura Vida");
  return lines.join("\n");
}

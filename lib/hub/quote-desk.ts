/**
 * The quotes desk's morning email: when it leaves, what it lists and how it
 * reads. Pure (no I/O), so the job, the Admin screen and the tests share it.
 *
 * One email each working day, Monday to Friday, from a set hour in Costa Rica
 * (UTC-6 all year). Nothing on Saturday or Sunday: the lists show what is
 * open now, so Monday's email covers the weekend by itself.
 */
import type { Database } from "@/lib/database.types";
import { escapeHtml } from "@/lib/hub/email-templates";
import { usd } from "@/lib/hub/quote-after";
import { todayAnywhere } from "@/lib/hub/quote-dates";
import { hubToday } from "@/lib/hub/today";

export type DeskRow = Database["public"]["Functions"]["hub_quote_desk_lines"]["Returns"][number];

export const DIGEST_DEFAULTS = { enabled: true, hour: 8 } as const;
export type DigestSettings = { enabled: boolean; hour: number };
/** The most lines one list shows; the rest become "and 12 more". */
export const DIGEST_LIST_MAX = 25;
/** Quotes and payments are listed when their date is within this many days. */
export const DIGEST_DAYS_AHEAD = 3;

const COSTA_RICA_OFFSET_MS = 6 * 3_600_000;
const DAY_MS = 86_400_000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function readDigestSettings(row: { digest_enabled?: boolean | null; digest_hour?: number | null } | null | undefined): DigestSettings {
  const hour = Number(row?.digest_hour);
  return { enabled: row?.digest_enabled ?? DIGEST_DEFAULTS.enabled, hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : DIGEST_DEFAULTS.hour };
}

/** "8:00 am" for an hour of the day. */
export function hourLabel(hour: number): string {
  return `${hour % 12 === 0 ? 12 : hour % 12}:00 ${hour < 12 ? "am" : "pm"}`;
}

export type DigestDue = { send: boolean; day: string; reason: "due" | "off" | "weekend" | "too_early" | "already" };

/**
 * Should today's email leave now? `lastDay` is the latest Costa Rica day the
 * email was already decided for (sent, or found empty). The job may run late,
 * or twice: a late run the same day still sends; a run after midnight belongs
 * to the new day and waits for its hour, so yesterday's email is never sent.
 */
export function digestDue(now: Date, settings: DigestSettings, lastDay: string | null): DigestDue {
  const local = new Date(now.getTime() - COSTA_RICA_OFFSET_MS);
  const day = local.toISOString().slice(0, 10);
  if (!settings.enabled) return { send: false, day, reason: "off" };
  const weekday = local.getUTCDay();
  if (weekday === 0 || weekday === 6) return { send: false, day, reason: "weekend" };
  if (local.getUTCHours() < settings.hour) return { send: false, day, reason: "too_early" };
  if (lastDay && lastDay >= day) return { send: false, day, reason: "already" };
  return { send: true, day, reason: "due" };
}

/** The next moment the email may leave, as words: "today at 8:00 am", "Monday at 8:00 am". */
export function nextDigestLabel(now: Date, settings: DigestSettings, lastDay: string | null): string | null {
  if (!settings.enabled) return null;
  for (let add = 0; add < 8; add++) {
    const local = new Date(now.getTime() - COSTA_RICA_OFFSET_MS + add * DAY_MS);
    const day = local.toISOString().slice(0, 10);
    const weekday = local.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    if (add === 0 && lastDay && lastDay >= day) continue;
    const late = add === 0 && local.getUTCHours() >= settings.hour;
    return late ? "within 15 minutes" : `${add === 0 ? "today" : add === 1 ? "tomorrow" : WEEKDAYS[weekday]} at ${hourLabel(settings.hour)}`;
  }
  return null;
}

// ---------------------------------------------------------------- the lists

export type DeskSectionKey = "first_answer" | "advisor_replied" | "expiring" | "payments" | "follow_up";
export type DeskLine = { quoteId: number; title: string; ref: string; advisor: string; owner: string | null; href: string; detail: string };
export type DeskSection = { key: DeskSectionKey; title: string; lines: DeskLine[]; total: number; more: number; moreHref: string };
export type DeskCounts = Record<DeskSectionKey, number>;
export type DeskDigest = { day: string; sections: DeskSection[]; counts: DeskCounts; total: number };

const SECTIONS: { key: DeskSectionKey; title: string; moreHref: string }[] = [
  { key: "first_answer", title: "Waiting for our first answer", moreHref: "/admin/quotes?show=unanswered" },
  { key: "advisor_replied", title: "The advisor replied or asked for changes", moreHref: "/admin/quotes?show=unanswered" },
  { key: "expiring", title: "Quotes expiring in the next 3 days, or expired", moreHref: "/admin/quotes?show=expiring" },
  { key: "payments", title: "Payments due in the next 3 days, or overdue", moreHref: "/admin/quotes?show=payments" },
  { key: "follow_up", title: "Follow up today", moreHref: "/admin/quotes?show=follow_up" },
];

const dayNumber = (isoDay: string) => Date.parse(`${isoDay.slice(0, 10)}T00:00:00Z`) / DAY_MS;
const shortDay = (isoDay: string) => new Date(`${isoDay.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** How long a request has waited, by Costa Rica days: "since today", "since yesterday", "3 days, since Friday", "12 days, since Dec 10". */
export function waitedText(since: string, now: Date): string {
  const from = hubToday(new Date(since));
  const days = Math.max(0, dayNumber(hubToday(now)) - dayNumber(from));
  if (days === 0) return "since today";
  if (days === 1) return "since yesterday";
  if (days < 7) return `${days} days, since ${WEEKDAYS[new Date(`${from}T00:00:00Z`).getUTCDay()]}`;
  return `${days} days, since ${shortDay(from)}`;
}

/** A date against today: "today", "tomorrow", "in 3 days", "2 days ago". */
function dayDistance(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/**
 * Pure: sorts the rows into the five lists. Inside each list the requests
 * nobody owns come first, then the most urgent (longest wait, earliest date).
 * Each list shows at most `max` lines and says how many more there are.
 */
export function buildDeskDigest(rows: DeskRow[], now: Date = new Date(), max: number = DIGEST_LIST_MAX): DeskDigest {
  const today = hubToday(now);
  const anywhere = todayAnywhere(now);
  type Sortable = DeskLine & { rank: number };
  const lists: Record<DeskSectionKey, Sortable[]> = { first_answer: [], advisor_replied: [], expiring: [], payments: [], follow_up: [] };
  for (const r of rows) {
    const base = { quoteId: r.quote_id, title: r.title, ref: r.ref, advisor: r.advisor_name || r.advisor_email || "Deleted account", owner: r.owner_id ? r.owner_name || "Someone on the team" : null, href: `/admin/quotes/${r.quote_id}` };
    if ((r.section === "first_answer" || r.section === "advisor_replied") && r.since) {
      lists[r.section].push({ ...base, detail: `waiting ${waitedText(r.since, now)}`, rank: Date.parse(r.since) });
    } else if ((r.section === "expiring" || r.section === "expired") && r.due_on) {
      // A quote's last day is judged where the day ends last, the same rule the advisor's Accept button follows.
      const left = dayNumber(r.due_on) - dayNumber(anywhere);
      lists.expiring.push({ ...base, detail: left < 0 ? `expired ${shortDay(r.due_on)}, not renewed` : left === 0 ? "expires today" : `expires ${dayDistance(left)} (${shortDay(r.due_on)})`, rank: dayNumber(r.due_on) });
    } else if ((r.section === "deposit_due" || r.section === "balance_due") && r.due_on) {
      const left = dayNumber(r.due_on) - dayNumber(today);
      const what = `${r.section === "deposit_due" ? "Deposit" : "Balance"}${r.amount != null ? ` of ${usd(Number(r.amount))}` : ""}`;
      lists.payments.push({ ...base, detail: left < 0 ? `${what} overdue since ${shortDay(r.due_on)}` : `${what} due ${dayDistance(left)} (${shortDay(r.due_on)})`, rank: dayNumber(r.due_on) });
    } else if (r.section === "follow_up" && r.due_on) {
      const left = dayNumber(r.due_on) - dayNumber(today);
      lists.follow_up.push({ ...base, detail: left === 0 ? "follow-up date is today" : `follow-up date was ${shortDay(r.due_on)}`, rank: dayNumber(r.due_on) });
    }
  }
  const counts = {} as DeskCounts;
  const sections = SECTIONS.map((s) => {
    const all = lists[s.key].sort((a, b) => Number(Boolean(a.owner)) - Number(Boolean(b.owner)) || a.rank - b.rank || a.quoteId - b.quoteId);
    counts[s.key] = all.length;
    const lines = all.slice(0, Math.max(1, max)).map((l): DeskLine => ({ quoteId: l.quoteId, title: l.title, ref: l.ref, advisor: l.advisor, owner: l.owner, href: l.href, detail: l.detail }));
    return { key: s.key, title: s.title, lines, total: all.length, more: all.length - lines.length, moreHref: s.moreHref };
  });
  return { day: today, sections, counts, total: sections.reduce((n, s) => n + s.total, 0) };
}

/** "3 waiting for us, 1 expiring, 2 payments due, 1 to follow up": only what is there. */
export function countsText(counts: Partial<DeskCounts> | null | undefined): string {
  const c = { first_answer: 0, advisor_replied: 0, expiring: 0, payments: 0, follow_up: 0, ...(counts ?? {}) };
  const waiting = c.first_answer + c.advisor_replied;
  const parts = [
    waiting ? `${waiting} waiting for us` : "",
    c.expiring ? `${c.expiring} expiring` : "",
    c.payments ? plural(c.payments, "payment due", "payments due") : "",
    c.follow_up ? `${c.follow_up} to follow up` : "",
  ].filter(Boolean);
  return parts.join(", ");
}

export function digestSubject(digest: Pick<DeskDigest, "counts" | "total">): string {
  return digest.total ? `Quotes today: ${countsText(digest.counts)}` : "Quotes today: nothing waiting";
}

/** "Tuesday, December 22" for a YYYY-MM-DD day. */
export function longDay(isoDay: string): string {
  return new Date(`${isoDay.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

// ---------------------------------------------------------------- what is kept in the email queue

export type DeskEmail = { day: string; test: boolean; sections: DeskSection[] };

export function deskEmailPayload(digest: DeskDigest, opts: { test?: boolean } = {}) {
  return { heading: digestSubject(digest), desk_digest: { day: digest.day, test: Boolean(opts.test), sections: digest.sections.filter((s) => s.total > 0) } };
}

/** Reads a queued row's payload back. Null for every other kind of email. */
export function deskEmailOf(payload: unknown): DeskEmail | null {
  const d = (payload as { desk_digest?: unknown } | null)?.desk_digest as Partial<DeskEmail> | undefined;
  if (!d || typeof d !== "object" || typeof d.day !== "string" || !Array.isArray(d.sections)) return null;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const sections = d.sections
    .filter((s): s is DeskSection => Boolean(s) && typeof s === "object" && Array.isArray((s as DeskSection).lines))
    .map((s): DeskSection => ({
      key: s.key,
      title: text(s.title, 120),
      total: Number(s.total) || 0,
      more: Math.max(0, Number(s.more) || 0),
      moreHref: /^\/admin\/quotes(\?[\w=&-]*)?$/.test(String(s.moreHref)) ? s.moreHref : "/admin/quotes",
      lines: s.lines.slice(0, 100).map((l): DeskLine => ({
        quoteId: Number(l.quoteId) || 0,
        title: text(l.title, 200),
        ref: text(l.ref, 60),
        advisor: text(l.advisor, 160),
        owner: typeof l.owner === "string" && l.owner ? l.owner.slice(0, 80) : null,
        href: `/admin/quotes/${Number(l.quoteId) || 0}`,
        detail: text(l.detail, 160),
      })),
    }));
  return { day: d.day, test: d.test === true, sections };
}

// ---------------------------------------------------------------- the email itself

const FONT = "'Be Vietnam Pro',Helvetica,Arial,sans-serif";
const C = { ink: "#1D1A18", body: "#3D3733", muted: "#6B625C", line: "#EBE9E6", sunken: "#F5F5F3", primary: "#507C13", link: "#2F7031" };
const FOOTER = "Sent on working days to the TravelXM quotes mailbox. The links open Admin in the Agents Hub and ask you to sign in. To change the hour or switch this email off: Admin, Quotes, Daily email.";

function introText(e: DeskEmail): string {
  const total = e.sections.reduce((n, s) => n + s.total, 0);
  const lead = total ? `${plural(total, "thing")} to look at on quotes.` : "Nothing is waiting on quotes today.";
  return `${e.test ? "This is a test, sent only to you. " : ""}${lead}`;
}

/** Simple, single column, large text: it is read on a phone as often as on a desk. */
export function renderDeskDigestHtml(e: DeskEmail, appUrl: string): string {
  const base = appUrl.replace(/\/+$/, "");
  const sections = e.sections
    .filter((s) => s.lines.length)
    .map(
      (s) => `<tr><td style="padding:28px 0 0;font-family:${FONT};">
                    <h2 style="margin:0 0 4px;font-size:18px;line-height:1.3;font-weight:700;color:${C.ink};">${escapeHtml(s.title)} (${s.total})</h2>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      ${s.lines
                        .map(
                          (l) => `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.line};font-family:${FONT};">
                        <a href="${escapeHtml(base + l.href)}" style="font-size:17px;line-height:1.4;font-weight:600;color:${C.link};text-decoration:underline;">${escapeHtml(l.title)}</a>
                        <div style="margin-top:3px;font-size:16px;line-height:1.45;color:${C.body};">${escapeHtml(l.advisor)} · ${escapeHtml(l.detail)}</div>
                        <div style="margin-top:2px;font-size:15px;line-height:1.45;color:${l.owner ? C.muted : C.ink};${l.owner ? "" : "font-weight:600;"}">${l.owner ? `Owner: ${escapeHtml(l.owner)}` : "Nobody yet"} · ${escapeHtml(l.ref)}</div>
                      </td></tr>`,
                        )
                        .join("")}
                    </table>
                    ${s.more > 0 ? `<p style="margin:12px 0 0;font-size:16px;line-height:1.45;"><a href="${escapeHtml(base + s.moreHref)}" style="color:${C.link};font-weight:600;">and ${s.more} more</a></p>` : ""}
                  </td></tr>`,
    )
    .join("");
  const heading = `Quotes today, ${longDay(e.day)}`;
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(heading)}</title>
  </head>
  <body style="margin:0;padding:0;background:${C.sunken};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.sunken};">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
            <tr>
              <td style="padding:28px 24px 32px;border-radius:14px;background:#FFFFFF;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr><td style="font-family:${FONT};">
                    <p style="margin:0 0 8px;font-size:15px;line-height:1.4;font-weight:600;color:${C.muted};">TravelXM Agents Hub</p>
                    <h1 style="margin:0;font-size:24px;line-height:1.25;font-weight:700;letter-spacing:-0.02em;color:${C.ink};">${escapeHtml(heading)}</h1>
                    <p style="margin:12px 0 0;font-size:17px;line-height:1.55;color:${C.body};">${escapeHtml(introText(e))}</p>
                  </td></tr>
                  ${sections}
                  <tr><td style="padding:28px 0 0;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                      <td style="border-radius:999px;background:${C.primary};">
                        <a href="${escapeHtml(`${base}/admin/quotes`)}" style="display:inline-block;padding:15px 30px;font-family:${FONT};font-size:16px;line-height:1;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px;">Open Quotes in Admin</a>
                      </td>
                    </tr></table>
                  </td></tr>
                  <tr><td style="padding:28px 0 0;">
                    <p style="margin:0;padding:20px 0 0;border-top:1px solid ${C.line};font-family:${FONT};font-size:15px;line-height:1.55;color:${C.muted};">${escapeHtml(FOOTER)}</p>
                  </td></tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** The same email for mail apps that show plain text. */
export function renderDeskDigestText(e: DeskEmail, appUrl: string): string {
  const base = appUrl.replace(/\/+$/, "");
  const out = [`Quotes today, ${longDay(e.day)}`, "", introText(e)];
  for (const s of e.sections) {
    if (!s.lines.length) continue;
    out.push("", `${s.title.toUpperCase()} (${s.total})`);
    for (const l of s.lines) {
      out.push("", `- ${l.title}`, `  ${l.advisor} · ${l.detail}`, `  ${l.owner ? `Owner: ${l.owner}` : "Nobody yet"} · ${l.ref}`, `  ${base}${l.href}`);
    }
    if (s.more > 0) out.push("", `  and ${s.more} more: ${base}${s.moreHref}`);
  }
  out.push("", `Open Quotes in Admin: ${base}/admin/quotes`, "", FOOTER);
  return out.join("\n");
}

/**
 * People in copy on a quote request: the rules for who can be added, and the
 * words of the emails they get. Pure, so both are unit tested. The database
 * enforces the same rules (hub_quote_colleague_add) and decides who is copied
 * on which email (the trigger hub_email_outbox_copy_colleagues).
 */
import { normalizeEmail } from "@/lib/hub/advisor-lookup";
import type { NotificationEmail } from "@/lib/hub/email-templates";

export const MAX_COLLEAGUES = 5;
export const COLLEAGUE_NAME_MAX = 80;

export type ColleagueInput = { email: string; name?: string | null };
export type ColleagueCheck = { ok: true; email: string; name: string | null } | { ok: false; error: string };

/**
 * May this address be put in copy? `advisorEmails`: the advisor's main and
 * second addresses. `inCopy`: who is in copy already. `stopped`: addresses that
 * asked to get no more emails about this request. `voice` only changes the words.
 */
export function checkColleague(
  input: ColleagueInput,
  ctx: { advisorEmails: readonly string[]; inCopy: readonly string[]; stopped?: readonly string[]; voice?: "advisor" | "staff" },
): ColleagueCheck {
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, error: "That does not look like an email address. Check it and try again." };
  const name = (input.name ?? "").trim() || null;
  if (name && name.length > COLLEAGUE_NAME_MAX) return { ok: false, error: `Keep the name under ${COLLEAGUE_NAME_MAX} characters.` };
  const same = (list: readonly string[]) => list.some((e) => e.trim().toLowerCase() === email);
  if (same(ctx.advisorEmails)) {
    return { ok: false, error: ctx.voice === "staff" ? "That is the advisor's own address. They already get every email about this quote." : "That is your own address. You already get every email about this quote." };
  }
  if (same(ctx.inCopy)) return { ok: false, error: "That address is already in copy on this quote." };
  if (same(ctx.stopped ?? [])) return { ok: false, error: "This person asked us to stop emails about this quote, so they cannot be added again." };
  if (ctx.inCopy.length >= MAX_COLLEAGUES) return { ok: false, error: `Up to ${MAX_COLLEAGUES} people can be in copy on a quote. Remove one first.` };
  return { ok: true, email, name };
}

/** A whole list at once (the team's new-request screen). Empty lines are left out. The first problem is returned with its line. */
export function checkColleagueList(list: readonly ColleagueInput[], advisorEmails: readonly string[]): { ok: true; people: { email: string; name: string | null }[] } | { ok: false; error: string; index: number } {
  const people: { email: string; name: string | null }[] = [];
  for (const [index, item] of list.entries()) {
    if (!item.email?.trim() && !item.name?.trim()) continue;
    if (!item.email?.trim()) return { ok: false, index, error: "Add the email address for this person, or clear their name." };
    const res = checkColleague(item, { advisorEmails, inCopy: people.map((p) => p.email), voice: "staff" });
    if (!res.ok) return { ok: false, index, error: res.error };
    people.push({ email: res.email, name: res.name });
  }
  return { ok: true, people };
}

/** The id of the person in copy a queued email is for, or null for any other email. */
export function colleagueOf(payload: unknown): number | null {
  const v = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>).colleague : null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Does an email still leave when its turn comes? Not for someone taken out of copy, and not once the request is cancelled or gone. */
export function colleagueEmailLeaves(c: { removedAt: string | null } | null, quote: { status: string } | null): boolean {
  return Boolean(c && !c.removedAt && quote && quote.status !== "cancelled");
}

const firstName = (full: string | null | undefined) => (full ?? "").trim().split(/\s+/)[0] || "";

export type ColleagueContext = {
  /** Replies to the email reach the team (env.quoteReplyTo). */
  canReply?: boolean;
  /** The person in copy, when their name is known. */
  name: string | null;
  advisorName: string | null;
  /** Who added them: the advisor, or someone at TravelXM. */
  addedByStaff: boolean;
  /** For the first email: is there a quote to see already? */
  quoteReady: boolean;
  days: number;
};

/** "Maria Lopez" → "Maria"; without a name, "the advisor". */
export function advisorFirstName(advisorName: string | null | undefined): string {
  return firstName(advisorName) || "the advisor";
}

/** "Your quote is ready" → "The quote is ready": the same news, said to someone it is not addressed to. */
export function inCopyHeading(heading: string): string {
  return heading.replace(/\bYour\b/g, "The").replace(/\byour\b/g, "the");
}

// What the advisor is told to do, which a reader in copy cannot do.
const ADVISOR_ONLY: [RegExp, string][] = [
  [/Open it to see the details, accept it or ask for changes\./g, "Open it to see the details."],
  [/Open it to see where it stands and to write to our team\./g, "Open it to see where it stands."],
  [/You can follow it here\./g, "You can follow it with the button below."],
  [/\bpreparing your quote\b/g, "preparing the quote"],
  [/\breceived your request\b/g, "received the request"],
];

/**
 * The advisor's email, turned into the copy for one person in copy: the same
 * news, a button that only reads, who added them, and that only the advisor
 * can answer. `payload.intro` marks the first email, sent when they are added.
 */
export function colleagueEmail(payload: NotificationEmail & { intro?: boolean }, c: ColleagueContext): { payload: NotificationEmail; footer: string } {
  const advisor = c.advisorName?.trim() || "a travel advisor";
  const first = advisorFirstName(c.advisorName);
  const adder = c.addedByStaff ? "The TravelXM team" : advisor;
  const whose = c.advisorName?.trim() ? `${advisor}'s quote request` : "a quote request";
  const hello = c.name?.trim() ? `Hello ${firstName(c.name)},\n\n` : "";
  const readOnly = `${c.canReply ? `This is a copy for you. Only ${first} can accept the quote.` : `This is a copy for you to read. Only ${first} can answer the quote.`} The button works for ${c.days} days; every new email brings a new one.`;
  if (payload.intro) {
    return {
      payload: {
        heading: "You are in copy on a TravelXM quote",
        body: `${hello}${adder} added you to ${c.addedByStaff ? whose : "their quote request"} with TravelXM, so you can follow it. ${c.quoteReady ? "The quote is ready to see." : "Our team is preparing the quote."} From now on you get the same news about it as ${first}.\n\n${readOnly}`,
        href: payload.href,
        cta: "See the quote",
        quote: payload.quote,
        ref: payload.ref,
      },
      footer: footer(adder, whose, c.addedByStaff, c.canReply),
    };
  }
  const forReader = (text: string) => ADVISOR_ONLY.reduce((t, [from, to]) => t.replace(from, to), text);
  let body = forReader(payload.body ?? "");
  // The receipt of the advisor's own acceptance, told to someone else.
  body = body.replace(/^You accepted\b/, () => `${first === "the advisor" ? "The advisor" : first} accepted`).replace(/will email you the payment details/, () => `will email ${first} the payment details`);
  return {
    payload: {
      heading: inCopyHeading(payload.heading),
      body: [`${hello}News on ${whose} with TravelXM:`, body.trim(), readOnly].filter(Boolean).join("\n\n"),
      href: payload.href,
      cta: "See the quote",
      quote: payload.quote,
      ref: payload.ref,
      ...(payload.items ? { items: payload.items.map((i) => ({ title: inCopyHeading(i.title), body: i.body && forReader(i.body) })) } : {}),
    },
    footer: footer(adder, whose, c.addedByStaff, c.canReply),
  };
}

function footer(adder: string, whose: string, byStaff: boolean, canReply = false): string {
  return `You receive this email because ${adder} put you in copy on ${byStaff ? whose : "their quote request"} in the TravelXM Agents Hub. ${canReply ? "If you reply to it, our team and the advisor see your answer." : "Replies to this email are not read."}`;
}

export const STOP_LABEL = "Stop sending me emails about this quote";

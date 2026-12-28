import PostalMime from "postal-mime";

/** Understanding one email from the reservations mailbox. No I/O. */

export type InboundFile = { name: string; type: string; size: number; content: Uint8Array };
export type InboundEmail = {
  messageId: string | null;
  /** The emails it answers, from its hidden marks. */
  references: string[];
  /** The threads of Hub requests among those (hub_quote_requests.email_mark). */
  marks: string[];
  fromEmail: string | null;
  fromName: string;
  subject: string;
  /** Only what the person wrote now. */
  body: string;
  full: string;
  files: InboundFile[];
  /** "I am out of the office", a delivery report. */
  automatic: boolean;
  /** A newsletter or a mailing list. */
  bulk: boolean;
  /** The sender's own mail server says the email is not theirs: the address may be false. */
  forged: boolean;
};

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 20;
const MAX_TEXT = 200_000;
/** Small pictures inside the text are logos and icons of a signature; a pasted screenshot is bigger. */
const LOGO_BYTES = 40 * 1024;
/** Files that run when opened are never kept. */
const UNSAFE = /\.(exe|scr|com|bat|cmd|msi|msp|js|jse|vbs|vbe|wsf|wsh|ps1|jar|hta|lnk|reg|cpl|iso|img|html?|svg)$/i;

const AUTO_SUBJECT = /^\s*(automatic reply|auto(matic)?[- ]?(reply|response)|out of (the )?office|respuesta autom[aá]tica|undeliverable|delivery status notification|mail delivery (failed|subsystem))/i;

/** "On Monday, December 28, Sarah wrote:", also when the mail program breaks it over two or three lines. */
const WROTE = /^(On|El|Le|Am|Em)\b[^\n]{0,300}(?:\n[^\n]{0,200}){0,2}?\b(wrote|escribi[oó]|a écrit|schrieb|escreveu)\s*:[ \t]*$/m;
/** The header Outlook puts above the email being answered. */
const OUTLOOK = /^\s*\**(From|De|Von)\s*:\**[^\n]+\n(?:[^\n]*\n){0,2}?\s*\**(Sent|Date|Enviado|Fecha|To|Para|Gesendet)( el)?\s*:/m;
const ORIGINAL = /^\s*-{2,}\s*(Original Message|Mensaje original)\s*-{2,}\s*$/im;
const SIGNATURE = /^-- ?$/m;
const SENT_FROM = /^(Sent from my |Sent from Outlook|Get Outlook for |Enviado desde mi )[^\n]*$/gim;

/** What the person wrote now: without the emails quoted under it, a marked signature and "Sent from my iPhone". */
export function newText(full: string): string {
  let text = full.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  const wrote = WROTE.exec(text);
  if (wrote) {
    const rest = text.slice(wrote.index + wrote[0].length);
    // Quoted line by line: answers written between the lines stay. Otherwise everything below is the older email.
    text = text.slice(0, wrote.index) + (/^\s*>/.test(rest) ? rest : "");
  }
  for (const cut of [OUTLOOK, ORIGINAL, SIGNATURE]) {
    const m = cut.exec(text);
    if (m) text = text.slice(0, m.index);
  }
  return text
    .split("\n")
    .filter((line) => !/^\s*>/.test(line))
    .join("\n")
    .replace(/^_{10,}\s*$/gm, "")
    .replace(SENT_FROM, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Request and Booking numbers written in a subject: "Request #1692", "Booking-0971". */
export function numbersIn(subject: string): { requests: number[]; bookings: string[] } {
  return {
    requests: [...subject.matchAll(/\brequest\s*#\s*(\d{1,12})\b/gi)].map((m) => Number(m[1])),
    bookings: [...new Set([...subject.matchAll(/(?<![\w-])[A-Za-z]{1,20}-?\d{2,12}(?![\w-])/g)].map((m) => m[0]))].slice(0, 10),
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The words of an email that came only as a web page. It is shown as plain text, so nothing in it can run. */
function htmlText(html: string): string {
  return html
    .replace(/<(style|script|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<br\b[^>]*>|<\/(p|div|tr|li|h[1-6]|table|blockquote)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[0-9a-f]{1,6}|[a-z]{2,8});/gi, (all, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? all;
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/ *\n */g, "\n");
}

const safeName = (name: string | null, n: number) => (name ?? "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").trim().slice(-120) || `file-${n + 1}`;

export async function parseInbound(raw: string): Promise<InboundEmail> {
  const mail = await PostalMime.parse(raw, { attachmentEncoding: "arraybuffer" });
  const header = (key: string) => mail.headers.find((h) => h.key === key)?.value.trim() ?? "";
  const from = mail.from && "address" in mail.from && mail.from.address ? mail.from : null;
  const fromEmail = from?.address?.trim().toLowerCase() || null;
  const references = [...new Set(`${mail.references ?? ""} ${mail.inReplyTo ?? ""}`.match(/<[^<>\s]{1,990}>/g) ?? [])].slice(0, 100);
  const subject = (mail.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 500);

  const files: InboundFile[] = [];
  const leftOut: string[] = [];
  for (const [n, a] of mail.attachments.entries()) {
    const content = typeof a.content === "string" ? new TextEncoder().encode(a.content) : new Uint8Array(a.content);
    if ((a.related || a.disposition === "inline") && a.mimeType.startsWith("image/") && content.byteLength < LOGO_BYTES) continue;
    const name = safeName(a.filename, n);
    if (UNSAFE.test(name) || content.byteLength > MAX_FILE_BYTES || files.length >= MAX_FILES) leftOut.push(name);
    else files.push({ name, type: a.mimeType, size: content.byteLength, content });
  }

  const full = (mail.text?.trim() || htmlText((mail.html ?? "").slice(0, 5 * MAX_TEXT))).slice(0, MAX_TEXT).trim();
  const body = [newText(full), leftOut.length ? `[Not copied to the Hub: ${leftOut.join(", ")}]` : ""].filter(Boolean).join("\n\n");
  // The first of these was written by our own mail server; any further down could have come with the email.
  const checks = header("authentication-results");
  const autoSubmitted = header("auto-submitted").toLowerCase();
  const precedence = header("precedence").toLowerCase();
  return {
    messageId: /<[^<>\s]{1,990}>/.exec(mail.messageId ?? "")?.[0] ?? null,
    references,
    marks: references.flatMap((r) => /^<hub-thread-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})@/i.exec(r)?.[1].toLowerCase() ?? []),
    fromEmail: fromEmail && /^[^@\s]+@[^@\s]+$/.test(fromEmail) ? fromEmail : null,
    fromName: (from?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
    subject,
    body,
    full,
    files,
    automatic: Boolean((autoSubmitted && autoSubmitted !== "no") || header("x-autoreply") || header("x-autorespond") || precedence === "auto_reply" || AUTO_SUBJECT.test(subject) || /^(mailer-daemon|postmaster)@/.test(fromEmail ?? "")),
    bulk: Boolean(header("list-id") || header("list-unsubscribe") || /^(bulk|list|junk)$/.test(precedence)),
    forged: /\bdmarc=fail\b/i.test(checks) || (/\bspf=(soft)?fail\b/i.test(checks) && !/\bdkim=pass\b/i.test(checks)),
  };
}

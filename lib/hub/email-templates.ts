/**
 * A Hub notification as an email: the same look as the sign-in and report
 * emails, built from tables and inline styles so Outlook, Gmail and Zoho Mail
 * all show it the same. No I/O.
 */

const FONT = "'Be Vietnam Pro',Helvetica,Arial,sans-serif";
const C = { ink: "#1D1A18", body: "#3D3733", muted: "#6B625C", line: "#EBE9E6", sunken: "#F5F5F3", primary: "#507C13", link: "#2F7031" };

export function escapeHtml(v: string | null | undefined): string {
  return (v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

export type NotificationEmail = {
  heading: string;
  body?: string | null;
  /** A Hub path ("/quotes/12") or a full https address. */
  href?: string | null;
  cta?: string | null;
  /** The request the email is about, shown above the message. */
  quote?: string | null;
  ref?: string | null;
  /** Facts shown as a small table under the message: label and value pairs. */
  details?: [string, string][];
  /** Several things that left together, in the order they were done. They take the place of `body`. */
  items?: { title: string; body: string | null }[];
};

export type EmailOptions = {
  appUrl: string;
  kind: "quote" | "announcement" | "system";
  unsubscribeUrl?: string | null;
  /** The words of the unsubscribe link, when it is not about announcements (a person in copy on a quote). */
  unsubscribeLabel?: string | null;
  /** Why this person gets the email, when the usual line for its kind does not fit. */
  footer?: string | null;
  /** The person can answer by pressing Reply. */
  canReply?: boolean;
};

/** How many people get an announcement by email, and how: "2,000 by email, in batches of up to 300 a day". `cap`: env.dailyEmailCap. */
export function emailsInBatches(emails: number, cap: number): string {
  if (!emails) return "nobody by email";
  return `${emails.toLocaleString("en-US")} by email${emails > 1 ? `, in batches of up to ${cap.toLocaleString("en-US")} a day` : ""}`;
}

/** Only Hub paths and https links leave in an email. */
export function absoluteLink(href: string | null | undefined, appUrl: string): string | null {
  if (!href) return null;
  if (/^\/[^/]/.test(href)) return `${appUrl.replace(/\/+$/, "")}${href}`;
  return /^https:\/\//i.test(href) ? href : null;
}

export function readPayload(payload: unknown): NotificationEmail {
  const p = (payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}) as Record<string, unknown>;
  const s = (k: string) => (typeof p[k] === "string" && (p[k] as string).trim() ? (p[k] as string) : null);
  const details = (Array.isArray(p.details) ? p.details : [])
    .filter((d): d is [string, string] => Array.isArray(d) && typeof d[0] === "string" && typeof d[1] === "string" && Boolean(d[0].trim()) && Boolean(d[1].trim()))
    .slice(0, 20)
    .map(([label, value]): [string, string] => [label.slice(0, 80), value.slice(0, 4000)]);
  const items = (Array.isArray(p.items) ? p.items : [])
    .filter((i): i is { title: string; body?: unknown } => Boolean(i) && typeof i === "object" && typeof i.title === "string" && Boolean(i.title.trim()))
    .slice(0, 30)
    .map((i) => ({ title: i.title, body: typeof i.body === "string" && i.body.trim() ? i.body : null }));
  return { heading: s("heading") ?? "A message from TravelXM", body: s("body"), href: s("href"), cta: s("cta"), quote: s("quote"), ref: s("ref"), ...(details.length ? { details } : {}), ...(items.length ? { items } : {}) };
}

function footerText(o: EmailOptions) {
  if (o.footer) return o.footer;
  if (o.kind === "quote") return `You receive this email because of your quote request in the TravelXM Agents Hub. ${o.canReply ? "To answer, reply to this email or open the Hub." : "You can answer in the Hub; replies to this email are not read."}`;
  if (o.kind === "announcement") return "You receive this email as a member of the TravelXM Agents Hub.";
  return "Sent by the TravelXM Agents Hub.";
}

export function renderNotificationHtml(n: NotificationEmail, o: EmailOptions): string {
  const link = absoluteLink(n.href, o.appUrl);
  const about = [n.ref, n.quote].filter(Boolean).join(" · ");
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(n.heading)}</title>
  </head>
  <body style="margin:0;padding:0;background:${C.sunken};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.sunken};">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
            <tr>
              <td style="padding:32px 32px 36px;border-radius:14px;background:#FFFFFF;">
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
                    ${about ? `<p style="margin:0 0 10px;font-size:14px;line-height:1.4;font-weight:600;color:${C.muted};">${escapeHtml(about)}</p>` : ""}
                    <h1 style="margin:0;font-size:26px;line-height:1.2;font-weight:700;letter-spacing:-0.02em;color:${C.ink};">${escapeHtml(n.heading)}</h1>
                    ${n.body ? `<p style="margin:16px 0 0;font-size:17px;line-height:1.55;color:${C.body};">${escapeHtml(n.body.trim()).replace(/\r?\n/g, "<br />")}</p>` : ""}
                    ${(n.items ?? [])
                      .map(
                        (i) => `<p style="margin:20px 0 0;font-size:17px;line-height:1.4;font-weight:600;color:${C.ink};">${escapeHtml(i.title)}</p>${i.body ? `<p style="margin:4px 0 0;font-size:17px;line-height:1.55;color:${C.body};">${escapeHtml(i.body.trim()).replace(/\r?\n/g, "<br />")}</p>` : ""}`,
                      )
                      .join("")}
                  </td></tr>
                  ${
                    n.details?.length
                      ? `<tr><td style="padding:22px 0 0;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${C.line};">
                      ${n.details
                        .map(
                          ([label, value]) => `<tr>
                        <td width="150" valign="top" style="padding:10px 12px 10px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:15px;line-height:1.45;color:${C.muted};">${escapeHtml(label)}</td>
                        <td valign="top" style="padding:10px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:16px;line-height:1.45;color:${C.ink};">${escapeHtml(value.trim()).replace(/\r?\n/g, "<br />")}</td>
                      </tr>`,
                        )
                        .join("")}
                    </table>
                  </td></tr>`
                      : ""
                  }
                  ${
                    link
                      ? `<tr><td style="padding:28px 0 0;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                      <td style="border-radius:999px;background:${C.primary};">
                        <a href="${escapeHtml(link)}" style="display:inline-block;padding:15px 30px;font-family:${FONT};font-size:16px;line-height:1;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px;">${escapeHtml(n.cta ?? "Open the Agents Hub")}</a>
                      </td>
                    </tr></table>
                  </td></tr>`
                      : ""
                  }
                  <tr><td style="padding:28px 0 0;">
                    <p style="margin:0;padding:20px 0 0;border-top:1px solid ${C.line};font-family:${FONT};font-size:14px;line-height:1.55;color:${C.muted};">
                      ${escapeHtml(footerText(o))}
                      ${o.unsubscribeUrl ? ` <a href="${escapeHtml(o.unsubscribeUrl)}" style="color:${C.link};">${escapeHtml(o.unsubscribeLabel ?? "Stop these announcement emails")}</a>.` : ""}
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

/** The same email for mail apps that show plain text. */
export function renderNotificationText(n: NotificationEmail, o: EmailOptions): string {
  const link = absoluteLink(n.href, o.appUrl);
  const about = [n.ref, n.quote].filter(Boolean).join(" · ");
  return [
    ...(about ? [about] : []),
    n.heading,
    ...(n.body ? ["", n.body.trim()] : []),
    ...(n.items ?? []).flatMap((i) => ["", i.title, ...(i.body ? [i.body.trim()] : [])]),
    ...(n.details?.length ? ["", ...n.details.map(([label, value]) => `${label}: ${value.trim()}`)] : []),
    ...(link ? ["", `${n.cta ?? "Open the Agents Hub"}: ${link}`] : []),
    "",
    footerText(o),
    ...(o.unsubscribeUrl ? [`${o.unsubscribeLabel ?? "Stop these announcement emails"}: ${o.unsubscribeUrl}`] : []),
    "TravelXM, San José, Costa Rica. Pura Vida",
  ].join("\n");
}

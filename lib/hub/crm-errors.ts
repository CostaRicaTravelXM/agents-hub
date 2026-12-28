/**
 * A stored Zoho (or n8n) failure in words the team can act on. The technical
 * message stays available next to it. Pure, so it can be unit tested.
 */
export function plainCrmError(message: string | null | undefined): string {
  const m = (message ?? "").trim();
  if (!m) return "";
  const field = /\(field ([A-Za-z0-9_]+)\)/.exec(m)?.[1];
  if (/not a host agency/i.test(m)) return "The host agency was not linked: Zoho has an Account with that name that is not a host agency. Check it in Zoho and link it by hand if it is right.";
  if (/left out/i.test(m)) return "One value was left out because another Zoho record already uses it (often a shared office phone). Everything else was sent.";
  if (/not connected/i.test(m)) return "Zoho is not connected to the Hub.";
  if (/OAUTH_SCOPE|invalid oauth scope|NO_PERMISSION|responded 403/i.test(m)) return "The Hub does not have permission in Zoho for this. The Zoho access needs more permissions (see docs/PROFILE.md).";
  if (/refresh token|INVALID_TOKEN|AUTHENTICATION_FAILURE|responded 401/i.test(m)) return "The connection to Zoho has expired. It needs to be renewed before anything can be sent.";
  if (/timeout|timed out|aborted|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket|network/i.test(m)) return "Zoho did not answer. This usually fixes itself.";
  if (/responded 429|too many requests|rate limit/i.test(m)) return "Zoho asked the Hub to slow down.";
  if (/responded 5\d\d/.test(m)) return "Zoho had a problem on its side.";
  if (/n8n/i.test(m)) return "The automation that creates the lead (n8n) did not accept it.";
  if (/MANDATORY_NOT_FOUND/.test(m)) return `Zoho asks for a field the Hub did not send${field ? ` (${field})` : ""}.`;
  if (/DUPLICATE_DATA|as a duplicate/i.test(m)) return `Zoho already has another record with the same value${field ? ` (${field})` : ""}.`;
  if (/INVALID_DATA/.test(m)) return `Zoho refused one of the values${field ? ` (${field})` : ""}.`;
  if (/Host agency not (created|looked up|checked)/i.test(m)) return "The advisor's details were sent, but their host agency could not be linked yet.";
  if (/Note not added/i.test(m)) return "The advisor's details were sent, but the note with their answers was not added yet.";
  if (/could not be read yet/i.test(m)) return "Zoho has this email but could not show the record yet.";
  return "Zoho did not accept it.";
}

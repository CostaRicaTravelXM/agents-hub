/**
 * Makes the Hub's Zoho keys (docs/DEPLOY.md, "Zoho keys"). Run it in your own terminal:
 *   npm run zoho:key          the CRM key
 *   npm run zoho:key -- mail  the key that reads the reservations mailbox
 * It swaps the code from api-console.zoho.com for a refresh token, checks it with
 * read-only calls and prints the values for Vercel. It saves nothing.
 */
import { createInterface } from "node:readline/promises";

// The one list of what the Hub may do in Zoho. Never an .ALL scope.
const SCOPES = {
  crm: [
    "ZohoCRM.modules.leads.READ", "ZohoCRM.modules.leads.CREATE", "ZohoCRM.modules.leads.UPDATE",
    // CREATE: Zoho asks for it to add a tag or a note to a Contact.
    "ZohoCRM.modules.contacts.READ", "ZohoCRM.modules.contacts.CREATE", "ZohoCRM.modules.contacts.UPDATE",
    "ZohoCRM.modules.accounts.READ", "ZohoCRM.modules.accounts.CREATE",
    "ZohoCRM.modules.deals.READ", "ZohoCRM.modules.deals.CREATE", "ZohoCRM.modules.deals.UPDATE",
    "ZohoCRM.modules.notes.CREATE", "ZohoSearch.securesearch.READ",
  ],
  mail: ["ZohoMail.accounts.READ", "ZohoMail.folders.READ", "ZohoMail.messages.READ"],
};

const kind = process.argv[2] === "mail" ? "mail" : "crm";
const url = (value: string | undefined, usual: string) => (value || usual).replace(/\/$/, "");
const accountsUrl = url(process.env.ZOHO_ACCOUNTS_URL, "https://accounts.zoho.com");
const crmUrl = url(process.env.ZOHO_API_URL, "https://www.zohoapis.com");
const mailUrl = url(process.env.ZOHO_MAIL_API_URL, "https://mail.zoho.com");

console.log(`\n1. Copy this into "Scope" at api-console.zoho.com > Self Client > Generate Code:\n\n${SCOPES[kind].join(",")}\n`);
console.log("2. Time duration: 10 minutes. Press Create, then answer here.\n");

const ask = createInterface({ input: process.stdin, output: process.stdout });
const clientId = (await ask.question("Client ID: ")).trim();
const clientSecret = (await ask.question("Client Secret: ")).trim();
const code = (await ask.question("Code: ")).trim();
ask.close();

const res = await fetch(`${accountsUrl}/oauth/v2/token`, {
  method: "POST",
  body: new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, client_secret: clientSecret, code }),
});
const token = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string };
if (!token.access_token || !token.refresh_token) {
  console.error(`\nZoho did not give a key (${token.error ?? res.status}). A code works once and only for a few minutes: generate a new one and run this again.`);
  process.exit(1);
}

const headers = { Authorization: `Zoho-oauthtoken ${token.access_token}` };
let ready = true;
const check = async (name: string, address: string) => {
  const r = await fetch(address, { headers });
  if (!r.ok) ready = false;
  console.log(`   ${r.ok ? "OK     " : "PROBLEM"} ${name}${r.ok ? "" : ` (${r.status})`}`);
  return r;
};

console.log("\nChecking, without changing anything in Zoho:");
if (kind === "crm") {
  for (const name of ["Leads", "Contacts", "Accounts", "Deals"]) await check(`Reads ${name}`, `${crmUrl}/crm/v7/${name}?fields=id&per_page=1`);
  await check("Searches", `${crmUrl}/crm/v7/Contacts/search?email=nobody%40example.com`);
} else {
  const r = await check("Opens the mailbox", `${mailUrl}/api/accounts`);
  const boxes = ((await r.json().catch(() => ({}))) as { data?: { primaryEmailAddress?: string }[] }).data ?? [];
  console.log(`   This key opens: ${boxes.map((b) => b.primaryEmailAddress).join(", ") || "nothing"}. It must be the reservations mailbox.`);
}

const name = kind === "crm" ? "ZOHO" : "ZOHO_MAIL";
console.log(`\n${ready ? "The key works." : "The key was made, but something above failed: do not use it yet."} In Vercel (Production only):\n`);
console.log(`${name}_CLIENT_ID      the Client ID you typed\n${name}_CLIENT_SECRET  the Client Secret you typed\n${name}_REFRESH_TOKEN  ${token.refresh_token}\n`);
console.log("Do not paste these in a chat or an email. Close this window when you are done.");

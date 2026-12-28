import "server-only";
import { env } from "@/lib/env";
import { zohoTokens } from "@/lib/zoho/token";
import type { ZohoModule, ZohoNoteModule, ZohoRecord } from "@/lib/zoho/fields";

/**
 * Zoho CRM REST API (v7), called straight from the Hub.
 *
 * Nothing here throws: every call returns a result, so a page or a sign-up never
 * breaks because Zoho is slow, down or not connected yet. With the ZOHO_* values
 * unset every call answers `not_configured` and the callers keep their work
 * queued in the database.
 */

export type ZohoFailure = { ok: false; reason: "not_configured" | "auth" | "http" | "network"; message: string; body?: unknown };
export type ZohoResult<T> = { ok: true; data: T } | ZohoFailure;

const TIMEOUT_MS = 8_000;
const API = "/crm/v7";

export function zohoConfigured() {
  return Boolean(env.zoho);
}

/** Only for tests: forget the access token. */
export function resetZohoToken() {
  tokens.reset();
}

function fail(reason: ZohoFailure["reason"], message: string): ZohoFailure {
  return { ok: false, reason, message };
}

const tokens = zohoTokens(() => env.zoho, TIMEOUT_MS);
const accessToken = tokens.get;

async function call<T>(method: "GET" | "POST" | "PUT", path: string, body?: unknown, retry = true): Promise<ZohoResult<T | null>> {
  const cfg = env.zoho;
  if (!cfg) return fail("not_configured", "Zoho is not connected");
  const token = await accessToken();
  if (!token.ok) return token;
  try {
    const res = await fetch(`${cfg.apiUrl}${API}${path}`, {
      method,
      headers: { Authorization: `Zoho-oauthtoken ${token.data}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    // A search with no match answers 204 with no body.
    if (res.status === 204) return { ok: true, data: null };
    const json = (await res.json().catch(() => null)) as T | null;
    // Only an old token is worth a new one: a missing permission answers 401 too, and Zoho limits new tokens per minute.
    if (res.status === 401 && retry && (json as { code?: string } | null)?.code === "INVALID_TOKEN") {
      const fresh = await accessToken(true);
      if (!fresh.ok) return fresh;
      return call<T>(method, path, body, false);
    }
    if (!res.ok) return { ...fail("http", `Zoho responded ${res.status}: ${describe(json)}`), body: json };
    return { ok: true, data: json };
  } catch (e) {
    return fail("network", e instanceof Error ? e.message : String(e));
  }
}

function describe(json: unknown) {
  type Row = { code?: string; message?: string; details?: { api_name?: unknown } };
  const j = json as (Row & { data?: Row[] }) | null;
  const first = j?.data?.[0];
  return [first?.code ?? j?.code, first?.message ?? j?.message, fieldOf(first ?? j)].filter(Boolean).join(" ") || "no details";
}

/** The field Zoho blames, as "(field Partner_Type)": without it a refusal cannot be fixed from the message alone. */
function fieldOf(row: { details?: { api_name?: unknown } } | null | undefined) {
  const name = row?.details?.api_name;
  return typeof name === "string" && name ? `(field ${name})` : "";
}

type RowResult = {
  code?: string;
  status?: string;
  message?: string;
  action?: string;
  details?: { id?: string; api_name?: string; duplicate_record?: { id?: string; module?: { api_name?: string } } };
};

function firstRow(json: { data?: RowResult[] } | null): ZohoResult<RowResult> {
  const row = json?.data?.[0];
  if (!row) return fail("http", "Zoho returned no result row");
  if (row.status !== "success") return fail("http", `Zoho refused the record: ${[row.code, row.message, fieldOf(row)].filter(Boolean).join(" ")}`.trim());
  return { ok: true, data: row };
}

export type FoundRecord = { module: ZohoModule; id: string; firstName: string; lastName: string; company: string };

/** The record with this email in one module, or null. */
export async function findByEmail(module: ZohoModule, email: string): Promise<ZohoResult<FoundRecord | null>> {
  const fields = module === "Leads" ? "id,First_Name,Last_Name,Company" : "id,First_Name,Last_Name,Account_Name";
  const res = await call<{ data?: Record<string, unknown>[] }>(
    "GET",
    `/${module}/search?email=${encodeURIComponent(email.trim().toLowerCase())}&fields=${fields}&per_page=1`,
  );
  if (!res.ok) return res;
  const row = res.data?.data?.[0];
  if (!row || typeof row.id !== "string") return { ok: true, data: null };
  const account = row.Account_Name as { name?: string } | string | null | undefined;
  return {
    ok: true,
    data: {
      module,
      id: row.id,
      firstName: text(row.First_Name),
      lastName: text(row.Last_Name),
      company: module === "Leads" ? text(row.Company) : typeof account === "string" ? account : text(account?.name),
    },
  };
}

/** The record with this email and the fields asked for, or null. */
export async function findRecordByEmail(module: ZohoModule, email: string, fields: readonly string[]): Promise<ZohoResult<{ module: ZohoModule; id: string; record: ZohoRecord } | null>> {
  const res = await call<{ data?: Record<string, unknown>[] }>(
    "GET",
    `/${module}/search?email=${encodeURIComponent(email.trim().toLowerCase())}&fields=${["id", ...fields].join(",")}&per_page=1`,
  );
  if (!res.ok) return res;
  const row = res.data?.data?.[0];
  if (!row || typeof row.id !== "string") return { ok: true, data: null };
  return { ok: true, data: { module, id: row.id, record: row } };
}

/** The most values Zoho takes in one "in" search. */
const EMAILS_PER_SEARCH = 100;

/**
 * The whole records of these addresses in one module: no `fields`, so Zoho sends every field.
 * shortcut: one page of 200 per 100 addresses, enough while Email stays unique in this CRM.
 */
export async function findRecordsByEmails(module: ZohoModule, emails: string[]): Promise<ZohoResult<{ email: string; id: string; record: ZohoRecord }[]>> {
  const out: { email: string; id: string; record: ZohoRecord }[] = [];
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  for (let i = 0; i < wanted.length; i += EMAILS_PER_SEARCH) {
    const list = wanted.slice(i, i + EMAILS_PER_SEARCH).map(criteriaValue).join(",");
    const res = await call<{ data?: Record<string, unknown>[] }>("GET", `/${module}/search?criteria=${encodeURIComponent(`(Email:in:${list})`)}&per_page=200`);
    if (!res.ok) return res;
    for (const row of res.data?.data ?? []) if (typeof row.id === "string" && text(row.Email)) out.push({ email: text(row.Email).toLowerCase(), id: row.id, record: row });
  }
  return { ok: true, data: out };
}

/** Contacts first (they are customers already), then Leads. */
export async function findAdvisor(email: string): Promise<ZohoResult<FoundRecord | null>> {
  const contact = await findByEmail("Contacts", email);
  if (!contact.ok || contact.data) return contact;
  return findByEmail("Leads", email);
}

/** Lead fields Zoho cannot do without; never dropped to get past a duplicate. */
const REQUIRED_LEAD_FIELDS = new Set(["Email", "Last_Name", "Company"]);

/**
 * Creates a Lead and never changes an existing record.
 *
 * This is a plain insert, not an upsert: this CRM marks Phone (and Email) as
 * unique, and an upsert updates whichever record matches any unique field, so
 * two advisors sharing an office phone would be merged into one Lead.
 *
 * - Zoho already has this email: that record is returned untouched (`created: false`).
 * - Another unique field clashes (the phone): the Lead is created without that field.
 */
export async function createLead(record: ZohoRecord): Promise<ZohoResult<{ id: string; module: ZohoModule; created: boolean; dropped: string[] }>> {
  const data = { ...record };
  const dropped: string[] = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    // Workflow rules run, so a "welcome email" rule set up in Zoho fires for new leads.
    const res = await call<{ data?: RowResult[] }>("POST", "/Leads", { data: [data], trigger: ["workflow"] });
    const row = (res.ok ? res.data : (res.body as { data?: RowResult[] } | null | undefined))?.data?.[0];
    if (row?.status === "success" && row.details?.id) return { ok: true, data: { id: row.details.id, module: "Leads", created: true, dropped } };
    if (row?.code === "DUPLICATE_DATA") {
      const field = row.details?.api_name;
      const existing = row.details?.duplicate_record;
      if (field === "Email" && existing?.id) {
        const zohoModule: ZohoModule = existing.module?.api_name === "Contacts" ? "Contacts" : "Leads";
        return { ok: true, data: { id: existing.id, module: zohoModule, created: false, dropped } };
      }
      if (field && field in data && !REQUIRED_LEAD_FIELDS.has(field)) {
        delete data[field];
        dropped.push(field);
        continue;
      }
    }
    if (!res.ok) return res;
    const checked = firstRow(res.data);
    return checked.ok ? fail("http", "Zoho did not return the record id") : checked;
  }
  return fail("http", "Zoho kept refusing the Lead as a duplicate");
}

export async function updateRecord(module: ZohoModule, id: string, record: ZohoRecord): Promise<ZohoResult<true>> {
  const res = await call<{ data?: RowResult[] }>("PUT", `/${module}/${encodeURIComponent(id)}`, { data: [record] });
  if (!res.ok) return res;
  const row = firstRow(res.data);
  return row.ok ? { ok: true, data: true } : row;
}

/**
 * Updates a record; a value that clashes with another record's unique field
 * (a shared office phone) is left out instead of failing the whole update.
 */
export async function updateRecordLenient(module: ZohoModule, id: string, record: ZohoRecord): Promise<ZohoResult<{ dropped: string[] }>> {
  const data = { ...record };
  const dropped: string[] = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    if (!Object.keys(data).length) return { ok: true, data: { dropped } };
    const res = await call<{ data?: RowResult[] }>("PUT", `/${module}/${encodeURIComponent(id)}`, { data: [data] });
    const row = (res.ok ? res.data : (res.body as { data?: RowResult[] } | null | undefined))?.data?.[0];
    if (row?.status === "success") return { ok: true, data: { dropped } };
    const field = row?.code === "DUPLICATE_DATA" ? row.details?.api_name : undefined;
    if (field && field in data) {
      delete data[field];
      dropped.push(field);
      continue;
    }
    if (!res.ok) return res;
    const checked = firstRow(res.data);
    return checked.ok ? { ok: true, data: { dropped } } : checked;
  }
  return fail("http", "Zoho kept refusing the update as a duplicate");
}

/** Adds tags without touching the ones the record already has. */
export async function addTags(module: ZohoNoteModule, id: string, tags: string[]): Promise<ZohoResult<true>> {
  if (!tags.length) return { ok: true, data: true };
  const res = await call<{ data?: RowResult[] }>("POST", `/${module}/${encodeURIComponent(id)}/actions/add_tags`, {
    tags: tags.map((name) => ({ name })),
    over_write: false,
  });
  if (!res.ok) return res;
  const row = firstRow(res.data);
  return row.ok ? { ok: true, data: true } : row;
}

function text(v: unknown) {
  return typeof v === "string" ? v.trim() : "";
}

/** Zoho search criteria treat ( ) , and \\ as syntax. */
function criteriaValue(v: string) {
  return v.replace(/[\\(),]/g, (c) => `\\${c}`);
}

export type FoundAccount = { id: string; name: string };

/**
 * Account names matching one field value, for the agency list. Follows Zoho's pages up to `max` records.
 * `except` leaves out the Accounts holding one value in another field (read with each row, since an
 * empty field must stay in the list and Zoho's "not equal" search is not relied on for that).
 */
export async function listAccounts(field: string, value: string, max = 1000, except?: { field: string; value: string }): Promise<ZohoResult<FoundAccount[]>> {
  const out: FoundAccount[] = [];
  const fields = except ? `id,Account_Name,${except.field}` : "id,Account_Name";
  for (let page = 1; out.length < max; page++) {
    const res = await call<{ data?: Record<string, unknown>[]; info?: { more_records?: boolean } }>(
      "GET",
      `/Accounts/search?criteria=${encodeURIComponent(`(${field}:equals:${criteriaValue(value)})`)}&fields=${fields}&per_page=200&page=${page}`,
    );
    if (!res.ok) return res;
    for (const row of res.data?.data ?? []) {
      if (except && text(row[except.field]).toLowerCase() === except.value.toLowerCase()) continue;
      if (typeof row.id === "string" && text(row.Account_Name)) out.push({ id: row.id, name: text(row.Account_Name) });
    }
    if (!res.data?.info?.more_records) break;
  }
  return { ok: true, data: out };
}

/**
 * The Account with exactly this name (Zoho compares without case), or null.
 * `only` narrows it to Accounts holding one value in another field, e.g. host agencies.
 */
export async function findAccountByName(name: string, only?: { field: string; value: string }): Promise<ZohoResult<FoundAccount | null>> {
  const byName = `(Account_Name:equals:${criteriaValue(name.trim())})`;
  const criteria = only ? `(${byName}and(${only.field}:equals:${criteriaValue(only.value)}))` : byName;
  const res = await call<{ data?: Record<string, unknown>[] }>(
    "GET",
    `/Accounts/search?criteria=${encodeURIComponent(criteria)}&fields=id,Account_Name&per_page=1`,
  );
  if (!res.ok) return res;
  const row = res.data?.data?.[0];
  if (!row || typeof row.id !== "string") return { ok: true, data: null };
  return { ok: true, data: { id: row.id, name: text(row.Account_Name) } };
}

/** A few fields of one Account, by id. Null when Zoho no longer has it. */
export async function getAccountFields(id: string, fields: readonly string[]): Promise<ZohoResult<ZohoRecord | null>> {
  const res = await call<{ data?: Record<string, unknown>[] }>("GET", `/Accounts/${encodeURIComponent(id)}?fields=${fields.join(",")}`);
  if (!res.ok) return res;
  return { ok: true, data: res.data?.data?.[0] ?? null };
}

/** Creates an Account, or returns the one Zoho already has under that name. No workflow runs. */
export async function createAccount(record: ZohoRecord): Promise<ZohoResult<{ id: string; created: boolean }>> {
  const res = await call<{ data?: RowResult[] }>("POST", "/Accounts", { data: [record], trigger: [] });
  const row = (res.ok ? res.data : (res.body as { data?: RowResult[] } | null | undefined))?.data?.[0];
  if (row?.status === "success" && row.details?.id) return { ok: true, data: { id: row.details.id, created: true } };
  if (row?.code === "DUPLICATE_DATA" && row.details?.duplicate_record?.id) return { ok: true, data: { id: row.details.duplicate_record.id, created: false } };
  if (!res.ok) return res;
  const checked = firstRow(res.data);
  return checked.ok ? fail("http", "Zoho did not return the account id") : checked;
}

export async function addNote(module: ZohoNoteModule, id: string, title: string, content: string): Promise<ZohoResult<true>> {
  const res = await call<{ data?: RowResult[] }>("POST", `/${module}/${encodeURIComponent(id)}/Notes`, {
    data: [{ Note_Title: title, Note_Content: content }],
  });
  if (!res.ok) return res;
  const row = firstRow(res.data);
  return row.ok ? { ok: true, data: true } : row;
}

/* ------------------------------------------------------------------ Lead conversion and Bookings (Deals) */

type ConvertRow = RowResult & { details?: RowResult["details"] & { Contacts?: { id?: string } | string | null; Accounts?: { id?: string } | string | null } };
const idOf = (v: { id?: string } | string | null | undefined) => (typeof v === "string" ? v : (v?.id ?? null));

export type ConvertedLead = { contactId: string; accountId: string | null } | { alreadyConverted: true };

/**
 * Converts a Lead into a Contact under an Account that already exists. No
 * Booking is made here, and the Account keeps its own details ("overwrite"
 * off). A Lead someone converted in the meantime answers `alreadyConverted`,
 * and the caller looks the Contact up by email instead.
 */
export async function convertLead(leadId: string, accountId: string): Promise<ZohoResult<ConvertedLead>> {
  const res = await call<{ data?: ConvertRow[] }>("POST", `/Leads/${encodeURIComponent(leadId)}/actions/convert`, {
    data: [{ overwrite: false, notify_lead_owner: false, notify_new_entity_owner: false, Accounts: { id: accountId } }],
  });
  const row = (res.ok ? res.data : (res.body as { data?: ConvertRow[] } | null | undefined))?.data?.[0];
  if (row?.code === "ID_ALREADY_CONVERTED") return { ok: true, data: { alreadyConverted: true } };
  if (!res.ok) return res;
  const contactId = idOf(row?.details?.Contacts);
  if (row?.status !== "success" || !contactId) return fail("http", `Zoho did not convert the Lead: ${row?.code ?? ""} ${row?.message ?? ""}`.trim());
  return { ok: true, data: { contactId, accountId: idOf(row.details?.Accounts) ?? accountId } };
}

/** Creates a Booking. Zoho's own rules run (they number the Booking). */
export async function createDeal(record: ZohoRecord): Promise<ZohoResult<{ id: string }>> {
  const res = await call<{ data?: RowResult[] }>("POST", "/Deals", { data: [record], trigger: ["workflow"] });
  if (!res.ok) return res;
  const row = firstRow(res.data);
  if (!row.ok) return row;
  return row.data.details?.id ? { ok: true, data: { id: row.data.details.id } } : fail("http", "Zoho did not return the Booking id");
}

/** Changes fields of a Booking. Never send Deal_Name: Zoho's numbering rule would add the number again. */
export async function updateDeal(id: string, record: ZohoRecord): Promise<ZohoResult<true>> {
  if ("Deal_Name" in record) return fail("http", "A Booking is never renamed from the Hub");
  const res = await call<{ data?: RowResult[] }>("PUT", `/Deals/${encodeURIComponent(id)}`, { data: [record], trigger: ["workflow"] });
  if (!res.ok) return res;
  const row = firstRow(res.data);
  return row.ok ? { ok: true, data: true } : row;
}

export type DealState = { id: string; stage: string; number: string; name: string; amount: number | null };

/** Stage, number and name of up to 100 Bookings. One that was deleted in Zoho is simply not in the answer. */
export async function getDeals(ids: string[]): Promise<ZohoResult<DealState[]>> {
  const wanted = ids.filter((id) => /^\d{5,25}$/.test(id)).slice(0, 100);
  if (!wanted.length) return { ok: true, data: [] };
  const res = await call<{ data?: Record<string, unknown>[] }>("GET", `/Deals?ids=${wanted.join(",")}&fields=Stage,Deal_Number,Deal_Name,Amount&per_page=200`);
  if (!res.ok) return res;
  return {
    ok: true,
    data: (res.data?.data ?? [])
      .filter((row) => typeof row.id === "string")
      .map((row) => ({ id: row.id as string, stage: text(row.Stage), number: text(row.Deal_Number), name: text(row.Deal_Name), amount: typeof row.Amount === "number" ? row.Amount : null })),
  };
}

/**
 * The Bookings of one Contact, with their descriptions: how the Hub recognises
 * a Booking an earlier try created but could not write down (the description
 * carries the request's Hub link). Read through the Contact, not by search:
 * Zoho's search index lags behind a record that was just created.
 */
export async function listContactDeals(contactId: string): Promise<ZohoResult<{ id: string; description: string }[]>> {
  const res = await call<{ data?: Record<string, unknown>[] }>("GET", `/Contacts/${encodeURIComponent(contactId)}/Deals?fields=Description&per_page=200`);
  if (!res.ok) return res;
  return {
    ok: true,
    data: (res.data?.data ?? []).filter((row) => typeof row.id === "string").map((row) => ({ id: row.id as string, description: text(row.Description) })),
  };
}

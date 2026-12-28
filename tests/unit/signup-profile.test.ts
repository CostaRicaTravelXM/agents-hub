import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the service-role database: RPC answers from a queue, table reads from `rows`. */
const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  update: vi.fn(),
  confirmed: true,
  rows: {} as Record<string, Record<string, unknown> | null>,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    rpc: db.rpc,
    from: (table: string) => ({
      update: (values: unknown) => ({ eq: async (_c: string, id: string) => (db.update(table, id, values), { error: null }) }),
      select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: db.rows[`${table}:${id}`] ?? null, error: null }) }) }),
    }),
    auth: { admin: { getUserById: async () => ({ data: { user: { email_confirmed_at: db.confirmed ? "2026-12-01" : null } } }) } },
  }),
}));

import * as fields from "@/lib/zoho/fields";
import * as req from "@/lib/hub/profile-requirements";
import * as sync from "@/lib/hub/profile-sync";
import * as retry from "@/lib/hub/crm-retry";
import { plainCrmError } from "@/lib/hub/crm-errors";
import { resetZohoToken } from "@/lib/zoho/client";
import type { Viewer } from "@/lib/auth";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const token = () => json({ access_token: "tok", expires_in: 3600 });
const none = () => new Response(null, { status: 204 });
const ok = (id = "1") => json({ data: [{ code: "SUCCESS", status: "success", details: { id } }] });
const down = () => json({ code: "INTERNAL_ERROR" }, 500);

type Call = { url: string; method: string; body: Record<string, unknown> | null };
function zoho(...answers: (Response | Error | "hang")[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: decodeURIComponent(String(url)), method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
      const next = answers.shift();
      if (!next) throw new Error(`Unexpected request to ${url}`);
      if (next === "hang") return new Promise<Response>(() => {});
      if (next instanceof Error) throw next;
      return next;
    }),
  );
  return calls;
}
const sent = (c: Call) => (c.body!.data as Record<string, unknown>[])[0];

const profile = { role: "agent", first_name: "Kate", last_name: "Moss", full_name: "Kate Moss", company: "Sunlit Travel", job_title: "Owner", phone: "+1 305 555 0100", is_independent: false, hub_onboarded_at: "2026-12-01" };
const viewer = (over: Partial<Viewer> = {}, p: Record<string, unknown> = {}): Viewer =>
  ({ id: "u1", email: "kate@sunlit.test", profile: { ...profile, ...p }, permissions: {}, roleName: "Travel agent", profileCompleted: true, profileSynced: false, ...over }) as unknown as Viewer;

function stubZohoEnv() {
  resetZohoToken();
  sync.resetHostAgencies();
  db.rpc.mockReset();
  db.update.mockReset();
  db.confirmed = true;
  db.rows = {};
  vi.stubEnv("ZOHO_CLIENT_ID", "id");
  vi.stubEnv("ZOHO_CLIENT_SECRET", "secret");
  vi.stubEnv("ZOHO_REFRESH_TOKEN", "refresh");
  vi.stubEnv("ZOHO_API_URL", "https://api.zoho.test");
  vi.stubEnv("ZOHO_ACCOUNTS_URL", "https://accounts.zoho.test");
  vi.stubEnv("N8N_AGENTS_WEBHOOK_URL", "");
}
function unstub() {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
}

const complete: req.ProfileAnswers = {
  partner_type: "Travel Agent under host agency", company: "Sunlit Travel", phone: "+1 305 555 0100", agency_model: "Homebased",
  host_affiliated: "no", consortium_affiliated: "no", seller_license_required: "no",
};

/* ------------------------------------------------------------------ P1 */
describe("P1: a blank agency is not sent to Zoho as Independent", () => {
  beforeEach(stubZohoEnv);
  afterEach(unstub);
  const lead = (agency: string, independent: boolean) => fields.buildZohoLead({ firstName: "Kate", lastName: "Moss", email: "k@x.test", agency, phone: "", independent, leadSource: "Agents Hub" });

  it("writes a marked placeholder for a blank agency, and Independent only when the advisor said so", () => {
    expect(lead("", false).Company).toBe("Not provided yet");
    expect(lead("  ", false).Company).toBe("Not provided yet");
    expect(lead("", true).Company).toBe("Independent");
    expect(lead("Sunlit Travel", false).Company).toBe("Sunlit Travel");
  });

  it("does not take the placeholder, or an Independent the advisor never chose, as an answered company", () => {
    expect(req.answersFromCrm("Leads", { Company: "Not provided yet" }).company).toBeUndefined();
    expect(req.answersFromCrm("Leads", { Company: "Independent" }, { independent: false }).company).toBeUndefined();
    expect(req.answersFromCrm("Leads", { Company: "Independent" }, { independent: true }).company).toBe("Independent");
    expect(req.answersFromCrm("Leads", { Company: "Sunlit Travel" }, { independent: false }).company).toBe("Sunlit Travel");
    expect(req.questionsToAsk(req.answersFromCrm("Leads", { Company: "Independent" }, { independent: false }))).toContain("company");
  });

  it("replaces the placeholder with the real company, and never a real company", () => {
    const a = { company: "Sunlit Travel" };
    expect(req.crmUpdateFromAnswers("Leads", { Company: "Not provided yet" }, a).Company).toBe("Sunlit Travel");
    expect(req.crmUpdateFromAnswers("Leads", { Company: "Independent" }, a, null, { independent: false }).Company).toBe("Sunlit Travel");
    expect(req.crmUpdateFromAnswers("Leads", { Company: "Independent" }, a, null, { independent: true })).not.toHaveProperty("Company");
    expect(req.crmUpdateFromAnswers("Leads", { Company: "Old Name" }, a, null, { independent: false })).not.toHaveProperty("Company");
  });

  it("sends the company typed in the profile form over the Lead's placeholder", async () => {
    db.rpc.mockResolvedValueOnce({ data: [{ answers: complete, crm_note_added: true }], error: null });
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Layout: { id: "5529592000010942001" }, Lead_Status: "Verified", Company: "Independent" }] }), ok(), ok());
    await sync.syncProfileToCrm(viewer());
    expect(sent(calls[3]).Company).toBe("Sunlit Travel");
  });
});

/* ------------------------------------------------------------------ P2 */
describe("P2: saving the Hub profile reaches Zoho without overwriting it", () => {
  beforeEach(stubZohoEnv);
  afterEach(unstub);
  const before = viewer({}, { phone: null, job_title: null, company: null });
  const next = { first_name: "Kate", last_name: "Moss", company: "Sunlit Travel", is_independent: false, job_title: "Owner", phone: "+1 305 555 0100" };

  it("fills the fields Zoho has empty, the company placeholder included, and adds no note", async () => {
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", First_Name: "Kate", Last_Name: "Moss", Company: "Not provided yet", Designation: null, Phone: null }] }), ok());
    await sync.pushProfileEdit(before, next);
    expect(calls[3]).toMatchObject({ method: "PUT", url: "https://api.zoho.test/crm/v7/Leads/L1" });
    expect(sent(calls[3])).toEqual({ Company: "Sunlit Travel", Designation: "Owner", Phone: "+1 305 555 0100" });
    expect(calls.some((c) => c.url.endsWith("/Notes"))).toBe(false);
  });

  it("leaves a value Zoho already has and adds one note listing old and new", async () => {
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", First_Name: "Kate", Last_Name: "Moss", Company: "Old Agency", Designation: "Owner", Phone: "+1 999 000 0000" }] }), ok("N1"));
    await sync.pushProfileEdit(before, next);
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    expect(calls).toHaveLength(4);
    expect(calls[3].url).toBe("https://api.zoho.test/crm/v7/Leads/L1/Notes");
    const note = sent(calls[3]);
    expect(note.Note_Title).toBe("Profile changed in the Agents Hub");
    expect(note.Note_Content).toContain("Company: Old Agency → Sunlit Travel");
    expect(note.Note_Content).toContain("Phone: +1 999 000 0000 → +1 305 555 0100");
    expect(note.Note_Content).not.toContain("Job title");
  });

  it("writes nothing when Zoho and the Hub agree, or when the difference was not part of this save", async () => {
    const same = { id: "C1", First_Name: "Kate", Last_Name: "Moss", Account_Name: { id: "9", name: "sunlit travel" }, Title: "Owner", Phone: "+1 (305) 555-0100" };
    let calls = zoho(token(), json({ data: [same] }));
    await sync.pushProfileEdit(before, next);
    expect(calls).toHaveLength(2);

    // The phone differs in Zoho, but this save only changed the job title.
    calls = zoho(json({ data: [{ ...same, Phone: "+1 999 000 0000" }] }));
    await sync.pushProfileEdit(viewer({}, { job_title: "Agent" }), next);
    expect(calls).toHaveLength(1);
  });

  it("never throws and skips staff and unproven emails", async () => {
    zoho(token(), down());
    await expect(sync.pushProfileEdit(before, next)).resolves.toBeUndefined();
    zoho(new Error("socket hang up"));
    await expect(sync.pushProfileEdit(before, next)).resolves.toBeUndefined();

    const calls = zoho();
    await sync.pushProfileEdit(viewer({}, { role: "admin" }), next);
    db.confirmed = false;
    await sync.pushProfileEdit(before, next);
    expect(calls).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ P3 */
describe("P3: failed sends are retried", () => {
  beforeEach(stubZohoEnv);
  afterEach(unstub);

  it("retries each claimed send, and one that fails does not stop the next", async () => {
    db.rpc.mockResolvedValueOnce({ data: [{ user_id: "u1", kind: "lead" }, { user_id: "u2", kind: "profile" }], error: null });
    db.rows["profiles:u1"] = { id: "u1", email: "one@x.test", ...profile };
    db.rows["profiles:u2"] = { id: "u2", email: "two@x.test", ...profile };
    db.rows["agent_verifications:u1"] = null;
    db.rows["agent_verifications:u2"] = { status: "approved", crm_synced_at: null, answers: complete, crm_note_added: true };
    // u1: Zoho is down. u2: found as a Lead, updated and tagged.
    const calls = zoho(token(), down(), none(), json({ data: [{ id: "L2", Layout: { id: "5529592000010942001" }, Lead_Status: "Verified", Company: "Sunlit Travel", Phone: "+1" }] }), ok(), ok());
    const result = await retry.retryFailedCrmSends(10);

    expect(db.rpc).toHaveBeenCalledWith("claim_crm_retries", { p_limit: 10, p_leads: true, p_profiles: true });
    expect(result).toEqual({ leads: 1, profiles: 1 });
    expect(db.update).toHaveBeenCalledWith("hub_crm_leads", "u1", expect.objectContaining({ last_error: expect.stringContaining("500") }));
    const saved = db.update.mock.calls.find((c) => c[0] === "agent_verifications")!;
    expect(saved[1]).toBe("u2");
    expect((saved[2] as Record<string, unknown>).crm_synced_at).toBeTruthy();
    expect(calls.at(-1)!.url).toContain("/Leads/L2/actions/add_tags");
  });

  it("says in plain words why a send failed", () => {
    expect(plainCrmError("Zoho refused the refresh token (invalid_code)")).toMatch(/connection to Zoho/i);
    expect(plainCrmError("The operation was aborted due to timeout")).toMatch(/did not answer/i);
    expect(plainCrmError("Zoho responded 500: INTERNAL_ERROR")).toMatch(/problem on its side/i);
    expect(plainCrmError("Zoho responded 403: OAUTH_SCOPE_MISMATCH invalid oauth scope")).toMatch(/permission/i);
    expect(plainCrmError("Zoho refused the record: MANDATORY_NOT_FOUND required field not found (field Partner_Type)")).toMatch(/Partner_Type/);
    expect(plainCrmError(null)).toBe("");
  });
});

/* ------------------------------------------------------------------ P4 */
describe("P4: host agency answers", () => {
  beforeEach(stubZohoEnv);
  afterEach(unstub);
  const host = { ...complete, host_affiliated: "yes", host_agency: "Sunlit Travel" };

  it("drops follow-ups whose question says no, and an agency id that belongs to another name", () => {
    expect(req.tidyAnswers({ ...complete, host_agency: "Nexion", host_agency_id: "55555", consortium: "Virtuoso", license_number: "ST-1" })).toEqual(complete);
    expect(req.tidyAnswers({ ...host, consortium_affiliated: "yes", consortium: "Virtuoso" })).toMatchObject({ host_agency: "Sunlit Travel", consortium: "Virtuoso" });
  });

  it("does not offer agencies still waiting to be checked", async () => {
    const calls = zoho(token(), json({ data: [{ id: "1", Account_Name: "Nexion", Account_Status: "Active" }, { id: "2", Account_Name: "Nexoin typo", Account_Status: "Pending Verification" }, { id: "3", Account_Name: "Avoya", Account_Status: null }] }));
    expect((await sync.listHostAgencies()).map((a) => a.name)).toEqual(["Avoya", "Nexion"]);
    expect(calls[1].url).toContain("Account_Status");
  });

  it("looks the typed host agency up among host agencies only", async () => {
    db.rpc.mockResolvedValueOnce({ data: [{ answers: host, crm_note_added: true }], error: null });
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Layout: { id: "5529592000010942001" }, Lead_Status: "Verified" }] }), json({ data: [{ id: "A5", Account_Name: "Sunlit Travel" }] }), ok(), ok());
    await sync.syncProfileToCrm(viewer());
    expect(calls[3].url).toContain("(Account_Name:equals:Sunlit Travel)");
    expect(calls[3].url).toContain("(Partner_Type:equals:Host Agency)");
  });

  it("does not link the advisor's own agency Account as their host", async () => {
    db.rpc.mockResolvedValueOnce({ data: [{ answers: host, crm_note_added: true }], error: null });
    const duplicate = json({ data: [{ code: "DUPLICATE_DATA", status: "error", details: { api_name: "Account_Name", duplicate_record: { id: "A-OWN" } } }] }, 400);
    const calls = zoho(
      token(), none(), json({ data: [{ id: "L1", Layout: { id: "5529592000010942001" }, Lead_Status: "Verified" }] }),
      none(), // no host agency with that name
      duplicate, // but an Account with it exists
      json({ data: [{ id: "A-OWN", Partner_Type: "Travel Agent under host agency" }] }), // and it is not a host agency
      ok(), ok(),
    );
    await sync.syncProfileToCrm(viewer());
    const update = sent(calls.find((c) => c.method === "PUT")!);
    expect(update).not.toHaveProperty("Host_Agency_Name");
    expect(update.Name_of_Host_Agency).toBe("Sunlit Travel");
    const saved = db.update.mock.calls.at(-1)![2] as Record<string, unknown>;
    expect(saved.crm_sync_error).toContain("not a host agency");
    expect(saved.crm_synced_at).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ P7 */
describe("P7: one phone rule, and a profile form that survives Zoho being down", () => {
  beforeEach(stubZohoEnv);
  afterEach(unstub);

  it("refuses the same phones on both forms", () => {
    for (const bad of ["+", "()", "+1", "not a phone", "123-45", "+1 305 555 0100 ext 4"]) expect(req.phoneError(bad), bad).toBeTruthy();
    for (const good of ["+1 305 555 0100", "(305) 555-0100", "+506 8888 7777", "3055550100"]) expect(req.phoneError(good), good).toBeNull();
    expect(req.phoneError("not a phone")).toContain("Use digits, spaces and + only");
  });

  it("gives up on Zoho after a short wait and asks every question", async () => {
    vi.useFakeTimers();
    zoho(token(), "hang");
    const pending = sync.lookupCrmProfile(viewer(), 2500);
    await vi.advanceTimersByTimeAsync(2600);
    const res = await pending;
    expect(res).toEqual({ reachable: false, known: {}, target: null });
    expect(req.questionsToAsk(res.known)).toContain("partner_type");
  });

  it("reports Zoho as unreachable when it errors, and reads the record when it answers", async () => {
    zoho(token(), down());
    expect(await sync.lookupCrmProfile(viewer(), 2500)).toEqual({ reachable: false, known: {}, target: null });
    zoho(none(), json({ data: [{ id: "L1", Company: "Sunlit Travel", Phone: "+1 305" }] }));
    expect(await sync.lookupCrmProfile(viewer(), 2500)).toEqual({ reachable: true, known: { company: "Sunlit Travel", phone: "+1 305" }, target: { module: "Leads", id: "L1" } });
    db.confirmed = false;
    const calls = zoho();
    expect(await sync.lookupCrmProfile(viewer(), 2500)).toEqual({ reachable: true, known: {}, target: null });
    expect(calls).toHaveLength(0);
  });

  it("when Zoho cannot be read on submit, requires only the questions the form showed", () => {
    const typed = { agency_model: "Homebased", seller_license_required: "no" };
    // Zoho answered: its answers count.
    expect(req.missingForSubmission(typed, { ...complete, agency_model: undefined, seller_license_required: undefined }, null)).toEqual([]);
    // Zoho is down: what the form did not ask cannot be demanded.
    expect(req.missingForSubmission(typed, {}, ["agency_model", "seller_license_required", "license_number"])).toEqual([]);
    expect(req.missingForSubmission({ agency_model: "Homebased" }, {}, ["agency_model", "seller_license_required", "license_number"])).toEqual(["seller_license_required"]);
    // The whole form was shown: everything is still required.
    expect(req.missingForSubmission(typed, {}, [...req.ANSWER_KEYS])).toContain("partner_type");
  });
});

/* ------------------------------------------------------------------ P8 */
describe("P8: a host agency registers as itself", () => {
  const owner: req.ProfileAnswers = { ...complete, partner_type: "Host Agency", host_affiliated: undefined };

  it("is not asked which host agency it is affiliated to", () => {
    expect(req.missingAnswers(owner)).toEqual([]);
    expect(req.questionsToAsk({ partner_type: "Host Agency" })).not.toContain("host_affiliated");
    expect(req.questionsToAsk({ partner_type: "Host Agency" })).not.toContain("host_agency");
    expect(req.questionsToAsk({})).toContain("host_affiliated");
  });

  it("drops a host agency answered before the type was chosen, and sends the type to Zoho", () => {
    const tidy = req.tidyAnswers({ ...owner, host_affiliated: "yes", host_agency: "Nexion", host_agency_id: "55555" });
    expect(tidy).not.toHaveProperty("host_affiliated");
    expect(tidy).not.toHaveProperty("host_agency");
    expect(tidy).not.toHaveProperty("host_agency_id");
    const update = req.crmUpdateFromAnswers("Leads", {}, tidy);
    expect(update.Partner_Type).toBe("Host Agency");
    expect(update).not.toHaveProperty("Are_you_affliate_to_any_Host_Agency_Name");
    expect(req.answersNote(tidy)).not.toContain("Host agency:");
  });
});

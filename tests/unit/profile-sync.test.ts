import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rpc: vi.fn(), update: vi.fn(), confirmed: true }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    rpc: db.rpc,
    from: () => ({ update: (values: unknown) => ({ eq: async () => (db.update(values), { error: null }) }) }),
    auth: { admin: { getUserById: async () => ({ data: { user: db.confirmed ? { email_confirmed_at: "2026-12-01" } : { email_confirmed_at: null } } }) } },
  }),
}));

import { ensureAgentProfile, pushProfileEdit, resetHostAgencies, syncProfileToCrm } from "@/lib/hub/profile-sync";
import { resetZohoToken } from "@/lib/zoho/client";
import type { Viewer } from "@/lib/auth";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const token = () => json({ access_token: "tok", expires_in: 3600 });
const none = () => new Response(null, { status: 204 });
const ok = (id = "1") => json({ data: [{ code: "SUCCESS", status: "success", details: { id } }] });

type Call = { url: string; method: string; body: Record<string, unknown> | null };
function zoho(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: decodeURIComponent(String(url)), method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
      const next = answers.shift();
      if (!next) throw new Error(`Unexpected request to ${url}`);
      if (next instanceof Error) throw next;
      return next;
    }),
  );
  return calls;
}

const viewer = (over: Partial<Viewer> = {}): Viewer =>
  ({
    id: "u1",
    email: "kate@sunlit.test",
    profile: { role: "agent", first_name: "Kate", last_name: "Moss", company: "Sunlit Travel", phone: "+1 305", is_independent: false },
    permissions: {},
    roleName: "Travel agent",
    profileCompleted: true,
    profileSynced: false,
    ...over,
  }) as Viewer;

const answers = {
  partner_type: "Travel Agent under host agency", company: "Sunlit Travel", phone: "+1 305", agency_model: "Homebased",
  host_affiliated: "yes", host_agency: "Brand New Host", consortium_affiliated: "no", seller_license_required: "no",
};
const claim = (a: Record<string, unknown> = answers, noteAdded = false) => db.rpc.mockResolvedValueOnce({ data: [{ answers: a, crm_note_added: noteAdded }], error: null });
const saved = () => db.update.mock.calls.at(-1)![0] as Record<string, unknown>;

describe("sending a completed profile to Zoho", () => {
  beforeEach(() => {
    resetZohoToken();
    resetHostAgencies();
    db.rpc.mockReset();
    db.update.mockReset();
    db.confirmed = true;
    vi.stubEnv("ZOHO_CLIENT_ID", "id");
    vi.stubEnv("ZOHO_CLIENT_SECRET", "secret");
    vi.stubEnv("ZOHO_REFRESH_TOKEN", "refresh");
    vi.stubEnv("ZOHO_API_URL", "https://api.zoho.test");
    vi.stubEnv("ZOHO_ACCOUNTS_URL", "https://accounts.zoho.test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("updates the advisor's Lead, creates the agency typed by hand, tags it and leaves a note", async () => {
    claim();
    const lead = { id: "L1", Layout: { id: "5529592000000091055" }, Lead_Status: "New", Company: "Sunlit Travel", Phone: null };
    const calls = zoho(token(), none(), json({ data: [lead] }), none(), ok("A9"), ok("L1"), ok("L1"), ok("N1"));
    await syncProfileToCrm(viewer());

    expect(calls[3].url).toContain("/Accounts/search?criteria=((Account_Name:equals:Brand New Host)and(Partner_Type:equals:Host Agency))");
    expect(calls[4]).toMatchObject({ method: "POST", url: "https://api.zoho.test/crm/v7/Accounts" });
    expect(calls[4].body).toMatchObject({ trigger: [], data: [{ Account_Name: "Brand New Host", Partner_Type: "Host Agency", Account_Status: "Pending Verification" }] });
    expect(calls[5]).toMatchObject({ method: "PUT", url: "https://api.zoho.test/crm/v7/Leads/L1" });
    const update = (calls[5].body!.data as Record<string, unknown>[])[0];
    expect(update).toMatchObject({ Host_Agency_Name: { id: "A9" }, Phone: "+1 305", Lead_Status: "Verified", Layout: { id: "5529592000010942001" }, Partner_Type: "Travel Agent under host agency" });
    expect(update).not.toHaveProperty("Company");
    expect(calls[6].body).toEqual({ tags: [{ name: "Hub profile completed" }], over_write: false });
    expect(calls[7].url).toBe("https://api.zoho.test/crm/v7/Leads/L1/Notes");
    expect(saved()).toMatchObject({ zoho_module: "Leads", zoho_record_id: "L1", crm_note_added: true, crm_sync_error: null });
    expect(saved().crm_synced_at).toBeTruthy();
  });

  it("reuses an agency Zoho already has, and one picked from the list is not looked up at all", async () => {
    claim();
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Layout: { id: "5529592000010942001" }, Lead_Status: "Qualified" }] }), json({ data: [{ id: "A5", Account_Name: "Brand New Host" }] }), ok(), ok(), ok());
    await syncProfileToCrm(viewer());
    expect(calls.filter((c) => c.method === "POST" && c.url.endsWith("/Accounts"))).toHaveLength(0);
    const update = (calls[4].body!.data as Record<string, unknown>[])[0];
    expect(update.Host_Agency_Name).toEqual({ id: "A5" });
    // Further along the pipeline, and already on the right layout: neither is touched.
    expect(update).not.toHaveProperty("Lead_Status");
    expect(update).not.toHaveProperty("Layout");

    claim({ ...answers, host_agency_id: "5529592000000000042" });
    const picked = zoho(none(), json({ data: [{ id: "L1", Layout: { id: "5529592000010942001" }, Lead_Status: "New" }] }), ok(), ok(), ok());
    await syncProfileToCrm(viewer());
    expect(picked.some((c) => c.url.includes("/Accounts"))).toBe(false);
    expect((picked[2].body!.data as Record<string, unknown>[])[0].Host_Agency_Name).toEqual({ id: "5529592000000000042" });
  });

  it("writes a Contact with its own fields and never changes its status", async () => {
    claim({ ...answers, host_affiliated: "no", host_agency: undefined });
    const calls = zoho(token(), json({ data: [{ id: "C1", Account_Name: { id: "9", name: "Sunlit Travel" } }] }), ok(), ok(), ok());
    await syncProfileToCrm(viewer());
    expect(calls[2].url).toBe("https://api.zoho.test/crm/v7/Contacts/C1");
    const update = (calls[2].body!.data as Record<string, unknown>[])[0];
    expect(update).not.toHaveProperty("Lead_Status");
    expect(update).not.toHaveProperty("Layout");
    expect(saved()).toMatchObject({ zoho_module: "Contacts", zoho_record_id: "C1" });
  });

  it("creates the Lead when Zoho does not know the advisor yet", async () => {
    claim({ ...answers, host_affiliated: "no", host_agency: undefined });
    const calls = zoho(token(), none(), none(), ok("L7"), ok("L7"), ok("L7"), ok("N1"));
    await syncProfileToCrm(viewer());
    expect(calls[3]).toMatchObject({ method: "POST", url: "https://api.zoho.test/crm/v7/Leads" });
    expect((calls[3].body!.data as Record<string, unknown>[])[0]).toMatchObject({ Email: "kate@sunlit.test", Lead_Source: "Agents Hub", Partner_Type: "Travel Agent under host agency" });
    expect(saved()).toMatchObject({ zoho_record_id: "L7" });
    expect(saved().crm_synced_at).toBeTruthy();
  });

  it("leaves out a phone another record already uses, and says so", async () => {
    claim({ ...answers, host_affiliated: "no", host_agency: undefined });
    const clash = json({ data: [{ code: "DUPLICATE_DATA", status: "error", details: { api_name: "Phone" } }] }, 400);
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Layout: { id: "5529592000010942001" }, Lead_Status: "New" }] }), clash, ok(), ok(), ok());
    await syncProfileToCrm(viewer());
    expect((calls[4].body!.data as Record<string, unknown>[])[0]).not.toHaveProperty("Phone");
    expect(saved().crm_sync_error).toContain("Phone");
    expect(saved().crm_synced_at).toBeTruthy();
  });

  it("keeps the profile unsent, to try again, when the agency cannot be created (no Accounts permission)", async () => {
    claim();
    const denied = () => json({ code: "OAUTH_SCOPE_MISMATCH", message: "invalid oauth scope" }, 403);
    zoho(token(), none(), json({ data: [{ id: "L1", Layout: { id: "5529592000010942001" }, Lead_Status: "New" }] }), denied(), ok(), ok(), ok());
    await syncProfileToCrm(viewer());
    expect(saved().crm_sync_error).toContain("Host agency not looked up");
    expect(saved()).not.toHaveProperty("crm_synced_at");
    // The answers and the note still reached the Lead.
    expect(saved().crm_note_added).toBe(true);
  });

  it("does not write the note twice on a retry", async () => {
    claim({ ...answers, host_affiliated: "no", host_agency: undefined }, true);
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Layout: { id: "5529592000010942001" }, Lead_Status: "Verified" }] }), ok(), ok());
    await syncProfileToCrm(viewer());
    expect(calls.some((c) => c.url.endsWith("/Notes"))).toBe(false);
    expect(saved().crm_synced_at).toBeTruthy();
  });

  it("stores the reason and stays unsent when Zoho is down, and does nothing without a lease", async () => {
    claim();
    zoho(token(), json({ code: "INTERNAL_ERROR" }, 500));
    await syncProfileToCrm(viewer());
    expect(saved().crm_sync_error).toContain("500");
    expect(saved()).not.toHaveProperty("crm_synced_at");

    db.update.mockReset();
    db.rpc.mockResolvedValueOnce({ data: [], error: null });
    const calls = zoho();
    await syncProfileToCrm(viewer());
    expect(calls).toHaveLength(0);
    expect(db.update).not.toHaveBeenCalled();
  });
});

describe("a host agency changed on the profile page", () => {
  const kate = viewer();
  beforeEach(() => {
    resetZohoToken();
    resetHostAgencies();
    db.update.mockReset();
    db.confirmed = true;
    for (const [k, v] of Object.entries({ ZOHO_CLIENT_ID: "id", ZOHO_CLIENT_SECRET: "secret", ZOHO_REFRESH_TOKEN: "refresh", ZOHO_API_URL: "https://api.zoho.test", ZOHO_ACCOUNTS_URL: "https://accounts.zoho.test" })) vi.stubEnv(k, v);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const record = (over = {}) => json({ data: [{ id: "C1", First_Name: "Kate", Last_Name: "Moss", Account_Name: { name: "Sunlit Travel" }, Phone: "+1 305", ...over }] });

  it("creates one Zoho does not have, for the team to check, and links it", async () => {
    const calls = zoho(token(), record(), none(), ok("A9"), ok("C1"));
    await pushProfileEdit(kate, kate.profile, { name: "Brand New Host" });
    expect(calls[3]).toMatchObject({ method: "POST", url: "https://api.zoho.test/crm/v7/Accounts" });
    expect(calls[3].body).toMatchObject({ data: [{ Account_Name: "Brand New Host", Partner_Type: "Host Agency", Account_Status: "Pending Verification" }] });
    expect(calls[4].body).toEqual({ data: [{ Host_Agency_Name_Contact: { id: "A9" }, Are_you_affliate_to_any_Host_Agency_Name: "Yes" }] });
  });

  it("uses the one picked from the list, and leaves a note when Zoho says another", async () => {
    const calls = zoho(token(), record({ Host_Agency_Name_Contact: { name: "Old Host", id: "555555" } }), ok("N1"));
    await pushProfileEdit(kate, kate.profile, { name: "Cruise Brothers", id: "777777" });
    expect(calls).toHaveLength(3);
    expect(calls[2].url).toContain("/Contacts/C1/Notes");
    expect(JSON.stringify(calls[2].body)).toContain("Host agency: Old Host → Cruise Brothers");
  });

  it("does nothing about it when this save did not change it", async () => {
    expect(zoho(token(), record())).toEqual([]);
    await pushProfileEdit(kate, kate.profile);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("advisors Zoho already knows", () => {
  beforeEach(() => {
    resetZohoToken();
    db.rpc.mockReset();
    db.update.mockReset();
    vi.stubEnv("ZOHO_CLIENT_ID", "id");
    vi.stubEnv("ZOHO_CLIENT_SECRET", "secret");
    vi.stubEnv("ZOHO_REFRESH_TOKEN", "refresh");
    vi.stubEnv("ZOHO_API_URL", "https://api.zoho.test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const fullLead = {
    id: "L1", Company: "Sunlit Travel", Phone: "+1 305", Partner_Type: "Independent Travel Agent",
    Are_you_affliate_to_any_Host_Agency_Name: "No", Are_you_affliate_to_any_Consortium: "No", Are_you_required_to_have_a_travel_agent_license: "No",
  };

  it("completes the profile with no form when the Zoho record has every answer", async () => {
    db.rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: {}, error: null });
    const calls = zoho(token(), none(), json({ data: [fullLead] }), json({ data: [{ code: "SUCCESS", status: "success", details: { id: "L1" } }] }));
    await ensureAgentProfile(viewer({ profileCompleted: false }));
    expect(db.rpc).toHaveBeenNthCalledWith(1, "claim_profile_crm_check", { p_user: "u1" });
    expect(db.rpc).toHaveBeenNthCalledWith(2, "complete_agent_profile", { p_user: "u1", p_answers: {}, p_via: "crm", p_zoho_module: "Leads", p_zoho_record_id: "L1" });
    expect(calls[3].url).toContain("/Leads/L1/actions/add_tags");
  });

  it("leaves the form to the advisor when an answer is missing", async () => {
    db.rpc.mockResolvedValueOnce({ data: true, error: null });
    zoho(token(), none(), json({ data: [{ ...fullLead, Partner_Type: null }] }));
    await ensureAgentProfile(viewer({ profileCompleted: false }));
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });

  it("does not ask Zoho without a lease (unproven email, or asked already today), nor for staff", async () => {
    db.rpc.mockResolvedValueOnce({ data: false, error: null });
    const calls = zoho();
    await ensureAgentProfile(viewer({ profileCompleted: false }));
    await ensureAgentProfile(viewer({ profileCompleted: false, profile: { role: "admin" } as Viewer["profile"] }));
    expect(calls).toHaveLength(0);
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
});

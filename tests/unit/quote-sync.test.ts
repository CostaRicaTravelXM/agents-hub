import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A stand-in for the service client: every chained call returns the same
 * builder, a read answers with the rows set for that table, and writes are kept.
 */
const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  rows: {} as Record<string, unknown>,
  updates: [] as { table: string; values: Record<string, unknown> }[],
  /** Makes a write fail, as when the database cannot be reached for a moment. */
  failWrite: null as null | ((table: string, values: Record<string, unknown>) => boolean),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    rpc: db.rpc,
    from: (table: string) => {
      let write = false;
      let refused = false;
      const builder: Record<string, unknown> = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === "then") return (resolve: (v: unknown) => void) => resolve({ data: write ? null : (db.rows[table] ?? null), error: refused ? { message: "connection lost" } : null });
            return (...args: unknown[]) => {
              if (prop === "update" || prop === "insert") {
                write = true;
                db.updates.push({ table, values: args[0] as Record<string, unknown> });
                refused = Boolean(db.failWrite?.(table, args[0] as Record<string, unknown>));
              }
              return builder;
            };
          },
        },
      );
      return builder;
    },
  }),
}));

import { pullQuoteStages, refreshQuoteFromCrm, syncPendingQuotes, syncQuote } from "@/lib/hub/quote-sync";
import { resetZohoToken, updateDeal } from "@/lib/zoho/client";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const token = () => json({ access_token: "tok", expires_in: 3600 });
const none = () => new Response(null, { status: 204 });
const ok = (id = "1") => json({ data: [{ code: "SUCCESS", status: "success", details: { id } }] });
const converted = (contact = "C7", account = "A5") => json({ data: [{ code: "SUCCESS", status: "success", details: { Contacts: { id: contact, name: "Kate Moss" }, Accounts: { id: account, name: "Sunlit Travel" }, Deals: null } }] });
const dealRead = (id = "900001") => json({ data: [{ id, Stage: "Request", Deal_Number: "Booking-0964", Deal_Name: "Booking-0964 Family trip to Arenal", Amount: null }] });
/** What every new Booking needs after the advisor is sorted out: create, read the number, tag, note. */
const booking = () => [ok("900001"), dealRead(), ok(), ok()];

type Call = { url: string; method: string; body: Record<string, unknown> | null };
function zoho(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: decodeURIComponent(String(url)), method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
      const next = answers.shift();
      if (!next) throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
      if (next instanceof Error) throw next;
      return next;
    }),
  );
  return calls;
}

const quote = (over: Record<string, unknown> = {}) => ({
  id: 1001, agent_id: "u1", title: "Family trip to Arenal", destination: "Costa Rica", start_date: "2027-03-12", end_date: "2027-03-19", flexible_dates: false,
  adults: 2, children: 2, budget_per_person: 2500, departure_city: "Miami", purpose: "Honeymoon", rooms: 2, interests: "Volcano hike", notes: "Two kids, 6 and 9.",
  source_kind: null, source_slug: null, source_title: null, status: "request", stage_push_pending: false,
  zoho_deal_id: null, zoho_deal_number: null, zoho_deal_name: null, crm_tagged: false, crm_request_note_added: false, crm_attempts: 1,
  ...over,
});
const advisor = (over: Record<string, unknown> = {}) => ({
  id: "u1", email: "kate@sunlit.test", role: "agent", full_name: "Kate Moss", first_name: "Kate", last_name: "Moss", company: "Sunlit Travel", phone: "+1 305", is_independent: false, ...over,
});

function given(q = quote(), profile = advisor(), saved: Record<string, unknown> | null = null) {
  db.rpc.mockImplementation(async (fn: string) => ({ data: fn === "claim_hub_quote_sync" ? [q] : null, error: null }));
  db.rows = { profiles: profile, agent_verifications: saved, hub_quote_requests: { status: q.status, stage_push_pending: q.stage_push_pending }, hub_quote_proposals: null, hub_quote_messages: [] };
}
const where = (calls: Call[], method: string, part: string) => calls.filter((c) => c.method === method && c.url.includes(part));
const savedOn = (table: string) => Object.assign({}, ...db.updates.filter((u) => u.table === table).map((u) => u.values)) as Record<string, unknown>;
const dealBody = (calls: Call[]) => (where(calls, "POST", "/crm/v7/Deals").find((c) => c.url.endsWith("/Deals"))!.body!.data as Record<string, unknown>[])[0];

beforeEach(() => {
  resetZohoToken();
  db.rpc.mockReset();
  db.updates = [];
  db.failWrite = null;
  vi.stubEnv("ZOHO_CLIENT_ID", "id");
  vi.stubEnv("ZOHO_CLIENT_SECRET", "secret");
  vi.stubEnv("ZOHO_REFRESH_TOKEN", "refresh");
  vi.stubEnv("ZOHO_API_URL", "https://api.zoho.test");
  vi.stubEnv("ZOHO_ACCOUNTS_URL", "https://accounts.zoho.test");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://hub.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the advisor in Zoho when a quote is requested", () => {
  it("uses a Contact that already has an Account as it is: no conversion, nothing changed", async () => {
    given();
    const contact = { id: "C1", Account_Name: { id: "A1", name: "Sunlit Travel" }, Owner: { id: "U9" } };
    const calls = zoho(token(), json({ data: [contact] }), none(), ...booking());
    await syncQuote(1001);

    expect(calls.some((c) => c.url.includes("/actions/convert"))).toBe(false);
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    expect(where(calls, "POST", "/Accounts")).toHaveLength(0);
    expect(dealBody(calls)).toMatchObject({ Contact_Name: { id: "C1" }, Account_Name: { id: "A1" }, Owner: { id: "U9" }, Stage: "Request" });
    expect(savedOn("agent_verifications")).toMatchObject({ zoho_contact_id: "C1", zoho_account_id: "A1", zoho_owner_id: "U9", zoho_module: "Contacts" });
    expect(savedOn("hub_quote_requests")).toMatchObject({ zoho_deal_id: "900001", zoho_deal_number: "Booking-0964", crm_tagged: true, crm_request_note_added: true, crm_sync_error: null });
  });

  it("fills only the empty Account of a Contact that has none", async () => {
    given();
    const calls = zoho(token(), json({ data: [{ id: "C1", Account_Name: null, Owner: { id: "U9" } }] }), none(), json({ data: [{ id: "A5", Account_Name: "Sunlit Travel" }] }), ok("C1"), ...booking());
    await syncQuote(1001);

    expect(calls[3].url).toContain("/Accounts/search?criteria=(Account_Name:equals:Sunlit Travel)");
    expect(calls[4]).toMatchObject({ method: "PUT", url: "https://api.zoho.test/crm/v7/Contacts/C1" });
    expect(calls[4].body).toEqual({ data: [{ Account_Name: { id: "A5" } }] });
    expect(calls.some((c) => c.url.includes("/actions/convert"))).toBe(false);
    expect(dealBody(calls)).toMatchObject({ Contact_Name: { id: "C1" }, Account_Name: { id: "A5" } });
  });

  it("converts a Lead once, into the Account that already carries the agency's name", async () => {
    given();
    const lead = { id: "L1", Company: "Sunlit Travel", Owner: { id: "U3" } };
    const calls = zoho(token(), none(), json({ data: [lead] }), json({ data: [{ id: "A5", Account_Name: "Sunlit Travel" }] }), converted(), ...booking());
    await syncQuote(1001);

    expect(where(calls, "POST", "/Accounts")).toHaveLength(0);
    expect(calls[4]).toMatchObject({ method: "POST", url: "https://api.zoho.test/crm/v7/Leads/L1/actions/convert" });
    // No Booking inside the conversion, the Account keeps its own details, nobody is emailed by Zoho.
    expect(calls[4].body).toEqual({ data: [{ overwrite: false, notify_lead_owner: false, notify_new_entity_owner: false, Accounts: { id: "A5" } }] });
    expect(dealBody(calls)).toMatchObject({ Contact_Name: { id: "C7" }, Account_Name: { id: "A5" }, Owner: { id: "U3" } });
    expect(savedOn("agent_verifications")).toMatchObject({ zoho_contact_id: "C7", zoho_account_id: "A5", zoho_record_id: "C7" });
    expect(savedOn("hub_quote_requests").crm_notice).toBeUndefined();
  });

  it("creates the Account first when Zoho has none with that name, and points it out to the team", async () => {
    given();
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Company: "Brand New Agency" }] }), none(), ok("A9"), converted("C7", "A9"), ...booking());
    await syncQuote(1001);

    expect(calls[3].url).toContain("(Account_Name:equals:Brand New Agency)");
    expect(calls[4]).toMatchObject({ method: "POST", url: "https://api.zoho.test/crm/v7/Accounts" });
    // Partner Entity Type is mandatory on this layout: Zoho refuses the Account without it.
    expect(calls[4].body).toMatchObject({ trigger: [], data: [{ Account_Name: "Brand New Agency", Layout: { id: "5529592000020753026" }, Partner_Type: "Independent Travel Agent" }] });
    expect((calls[5].body!.data as Record<string, unknown>[])[0].Accounts).toEqual({ id: "A9" });
    expect(savedOn("hub_quote_requests").crm_notice).toMatch(/new Account/);
  });

  const newAccount = (calls: Call[]) => (where(calls, "POST", "/Accounts")[0].body!.data as Record<string, unknown>[])[0];
  const noTarget = { zoho_contact_id: null, zoho_account_id: null, zoho_owner_id: null };

  it("types the new Account from what the advisor answered in the Hub, over what an imported Lead says", async () => {
    given(quote(), advisor(), { ...noTarget, answers: { host_affiliated: "yes", host_agency: "The Wander Network" } });
    const lead = { id: "L1", Company: "Brand New Agency", Are_you_affliate_to_any_Host_Agency_Name: "No" };
    const calls = zoho(token(), none(), json({ data: [lead] }), none(), ok("A9"), converted("C7", "A9"), ...booking());
    await syncQuote(1001);

    expect(calls[2].url).toContain("Are_you_affliate_to_any_Host_Agency_Name");
    expect(newAccount(calls).Partner_Type).toBe("Travel Agent under host agency");
  });

  it("types the new Account from the Lead when the Hub never asked about a host agency", async () => {
    given(quote(), advisor(), { ...noTarget, answers: {} });
    const lead = { id: "L1", Company: "Brand New Agency", Are_you_affliate_to_any_Host_Agency_Name: "Yes" };
    const calls = zoho(token(), none(), json({ data: [lead] }), none(), ok("A9"), converted("C7", "A9"), ...booking());
    await syncQuote(1001);
    expect(newAccount(calls).Partner_Type).toBe("Travel Agent under host agency");
  });

  it("types a new Account as independent when the advisor said they have no host agency", async () => {
    given(quote(), advisor(), { ...noTarget, answers: { host_affiliated: "no" } });
    const lead = { id: "L1", Company: "Brand New Agency", Are_you_affliate_to_any_Host_Agency_Name: "Yes" };
    const calls = zoho(token(), none(), json({ data: [lead] }), none(), ok("A9"), converted("C7", "A9"), ...booking());
    await syncQuote(1001);
    expect(newAccount(calls).Partner_Type).toBe("Independent Travel Agent");
  });

  it("types the new Account as a host agency when that is what the advisor answered in the Hub", async () => {
    given(quote(), advisor(), { ...noTarget, answers: { partner_type: "Host Agency" } });
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Company: "Brand New Agency" }] }), none(), ok("A9"), converted("C7", "A9"), ...booking());
    await syncQuote(1001);
    expect(newAccount(calls).Partner_Type).toBe("Host Agency");
  });

  it("never makes an Account called \"Not provided yet\": the agency written in the Hub is used, and the Lead is given that name", async () => {
    given();
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Company: "Not provided yet" }] }), none(), ok("A9"), ok("L1"), converted("C7", "A9"), ...booking());
    await syncQuote(1001);

    expect(calls[3].url).toContain("(Account_Name:equals:Sunlit Travel)");
    expect(newAccount(calls).Account_Name).toBe("Sunlit Travel");
    // Zoho only converts a Lead into the Account that carries the Lead's company name.
    expect(calls[5]).toMatchObject({ method: "PUT", url: "https://api.zoho.test/crm/v7/Leads/L1" });
    expect((calls[5].body!.data as Record<string, unknown>[])[0]).toEqual({ Company: "Sunlit Travel" });
    expect(calls.some((c) => JSON.stringify(c.body ?? "").includes("Not provided yet"))).toBe(false);
  });

  it("files a Lead still marked \"Not provided yet\" under the shared Account when the Hub has no agency either", async () => {
    given(quote(), advisor({ company: null }));
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Company: "Not provided yet" }] }), json({ data: [{ id: "A-IND", Account_Name: "Independent Travel Consultant" }] }), ok("L1"), converted("C7", "A-IND"), ...booking());
    await syncQuote(1001);

    expect(calls[3].url).toContain("(Account_Name:equals:Independent Travel Consultant)");
    expect(where(calls, "POST", "/Accounts")).toHaveLength(0);
    expect((calls[4].body!.data as Record<string, unknown>[])[0]).toEqual({ Company: "Independent Travel Consultant" });
    expect(dealBody(calls).Account_Name).toEqual({ id: "A-IND" });
  });

  it("says which step and which field Zoho refused, and makes no Booking", async () => {
    given();
    const refused = json({ data: [{ code: "MANDATORY_NOT_FOUND", status: "error", message: "required field not found", details: { api_name: "Partner_Type" } }] }, 400);
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Company: "Brand New Agency" }] }), none(), refused);
    await syncQuote(1001);

    expect(savedOn("hub_quote_requests").crm_sync_error).toBe("Advisor not ready in Zoho: Account not created: Zoho responded 400: MANDATORY_NOT_FOUND required field not found (field Partner_Type)");
    expect(calls.some((c) => c.url.includes("/actions/convert") || c.url.endsWith("/Deals"))).toBe(false);
  });

  it("files an advisor with no agency under the shared independent Account", async () => {
    given(quote(), advisor({ company: null, is_independent: true }));
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Company: "Independent" }] }), json({ data: [{ id: "A-IND", Account_Name: "Independent Travel Consultant" }] }), ok("L1"), converted("C7", "A-IND"), ...booking());
    await syncQuote(1001);

    expect(calls[3].url).toContain("(Account_Name:equals:Independent Travel Consultant)");
    // Zoho refuses an Account whose name differs from the Lead's company, so the Hub's own placeholder is replaced first.
    expect(calls[4]).toMatchObject({ method: "PUT", url: "https://api.zoho.test/crm/v7/Leads/L1" });
    expect((calls[4].body!.data as Record<string, unknown>[])[0]).toEqual({ Company: "Independent Travel Consultant" });
    expect(calls[5].url).toContain("/Leads/L1/actions/convert");
    expect(dealBody(calls).Account_Name).toEqual({ id: "A-IND" });
  });

  it("uses the Contact when the team converted the Lead by hand in the meantime", async () => {
    given();
    const already = json({ data: [{ code: "ID_ALREADY_CONVERTED", status: "error", message: "id already converted", details: {} }] }, 400);
    const contact = { id: "C4", Account_Name: { id: "A4" }, Owner: { id: "U2" } };
    const calls = zoho(token(), none(), json({ data: [{ id: "L1", Company: "Sunlit Travel" }] }), json({ data: [{ id: "A5", Account_Name: "Sunlit Travel" }] }), already, json({ data: [contact] }), none(), ...booking());
    await syncQuote(1001);

    expect(where(calls, "POST", "/actions/convert")).toHaveLength(1);
    // The Account the team chose stands, not the one the Hub would have picked.
    expect(dealBody(calls)).toMatchObject({ Contact_Name: { id: "C4" }, Account_Name: { id: "A4" } });
    expect(savedOn("hub_quote_requests").crm_sync_error).toBeNull();
  });

  it("makes the Lead first for an advisor Zoho has never seen, then converts it", async () => {
    given();
    const calls = zoho(token(), none(), none(), ok("L9"), json({ data: [{ id: "A5", Account_Name: "Sunlit Travel" }] }), converted(), ...booking());
    await syncQuote(1001);

    expect(calls[3]).toMatchObject({ method: "POST", url: "https://api.zoho.test/crm/v7/Leads" });
    expect((calls[3].body!.data as Record<string, unknown>[])[0]).toMatchObject({ Email: "kate@sunlit.test", Company: "Sunlit Travel", Lead_Source: "Agents Hub", Layout: { id: "5529592000010942001" } });
    expect(calls[5].url).toBe("https://api.zoho.test/crm/v7/Leads/L9/actions/convert");
    expect(dealBody(calls).Contact_Name).toEqual({ id: "C7" });
  });

  it("uses the Contact and leaves the Lead alone when the email is on both, and says so", async () => {
    given();
    const calls = zoho(token(), json({ data: [{ id: "C1", Account_Name: { id: "A1" }, Owner: { id: "U9" } }] }), json({ data: [{ id: "L1" }] }), ...booking());
    await syncQuote(1001);

    expect(calls.some((c) => c.url.includes("/actions/convert"))).toBe(false);
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    expect(savedOn("hub_quote_requests").crm_notice).toMatch(/both a Contact and a Lead/);
  });

  it("asks Zoho nothing about the advisor on their second quote", async () => {
    given(quote({ id: 1002 }), advisor(), { zoho_contact_id: "C7", zoho_account_id: "A5", zoho_owner_id: "U3" });
    const calls = zoho(token(), ...booking());
    await syncQuote(1002);

    expect(calls[1]).toMatchObject({ method: "POST", url: "https://api.zoho.test/crm/v7/Deals" });
    expect(calls.some((c) => c.url.includes("/search") || c.url.includes("/convert"))).toBe(false);
    expect(dealBody(calls)).toMatchObject({ Contact_Name: { id: "C7" }, Account_Name: { id: "A5" }, Owner: { id: "U3" } });
  });
});

describe("the Booking", () => {
  it("carries the trip in the CRM's own fields and never a number in its name", async () => {
    given(quote({ source_title: "Green season offer" }), advisor(), { zoho_contact_id: "C7", zoho_account_id: "A5", zoho_owner_id: null });
    const calls = zoho(token(), ...booking());
    await syncQuote(1001);

    const deal = dealBody(calls);
    expect(deal).toMatchObject({
      Deal_Name: "Family trip to Arenal", Stage: "Request", Origin: "From Form", Destination_Country: "Costa Rica", Check_in: "2027-03-12", Check_out: "2027-03-19",
      Number_of_Travelers: "4", Number_of_Travelers_under_14: "2", Budget_per_person: 2500, Departure_City: "Miami", Purpose: "Honeymoon", Number_of_rooms_h: "2", Other_excursions: "Volcano hike",
    });
    expect(deal).not.toHaveProperty("Owner");
    expect(String(deal.Description)).toContain("Green season offer");
    expect(String(deal.Description)).toContain("https://hub.test/admin/quotes/1001");
    expect(calls[1].body!.trigger).toEqual(["workflow"]);
    expect(calls[3].body).toEqual({ tags: [{ name: "Agents Hub" }], over_write: false });
    expect(calls[4].url).toBe("https://api.zoho.test/crm/v7/Deals/900001/Notes");
    expect(String((calls[4].body!.data as Record<string, unknown>[])[0].Note_Content)).toContain("Travelers: 2 adults, 2 under 14");
  });

  it("is created once: a retry after a failure midway makes no second Booking and no second conversion", async () => {
    given();
    const first = zoho(token(), none(), json({ data: [{ id: "L1", Company: "Sunlit Travel" }] }), json({ data: [{ id: "A5", Account_Name: "Sunlit Travel" }] }), converted(), ok("900001"), new Error("socket hang up"), new Error("socket hang up"), new Error("socket hang up"));
    await syncQuote(1001);
    // The Booking id was kept the moment Zoho answered, before anything else could fail.
    expect(db.updates.find((u) => u.table === "hub_quote_requests" && "zoho_deal_id" in u.values)!.values).toMatchObject({ zoho_deal_id: "900001" });
    expect(savedOn("hub_quote_requests").crm_sync_error).toMatch(/Booking number not read.*Tag not added.*Request note not added/);
    expect(where(first, "POST", "/crm/v7/Deals").filter((c) => c.url.endsWith("/Deals"))).toHaveLength(1);

    db.updates = [];
    given(quote({ zoho_deal_id: "900001" }), advisor(), { zoho_contact_id: "C7", zoho_account_id: "A5", zoho_owner_id: null });
    const second = zoho(dealRead(), ok(), ok());
    await syncQuote(1001);
    expect(second.some((c) => c.method === "POST" && c.url.endsWith("/Deals"))).toBe(false);
    expect(second.some((c) => c.url.includes("/convert") || c.url.includes("/search"))).toBe(false);
    expect(savedOn("hub_quote_requests")).toMatchObject({ zoho_deal_number: "Booking-0964", crm_tagged: true, crm_request_note_added: true, crm_sync_error: null });
  });

  it("keeps the request and the reason when Zoho is down, to try again later", async () => {
    given();
    zoho(token(), new Error("connect ETIMEDOUT"));
    await syncQuote(1001);
    expect(savedOn("hub_quote_requests")).toMatchObject({ crm_claimed_at: null });
    expect(savedOn("hub_quote_requests").crm_sync_error).toMatch(/Advisor not ready in Zoho.*ETIMEDOUT/);
    expect(savedOn("hub_quote_requests")).not.toHaveProperty("zoho_deal_id");
  });

  it("is never made for a request raised from a team account", async () => {
    given(quote(), advisor({ role: "admin" }));
    const calls = zoho();
    await syncQuote(1001);
    expect(calls).toHaveLength(0);
    expect(savedOn("hub_quote_requests").crm_sync_error).toMatch(/team account/);
  });

  it("does nothing at all while Zoho is not connected", async () => {
    vi.stubEnv("ZOHO_REFRESH_TOKEN", "");
    const calls = zoho();
    await syncQuote(1001);
    expect(calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe("stages and messages", () => {
  const synced = { zoho_deal_id: "900001", zoho_deal_number: "Booking-0964", crm_tagged: true, crm_request_note_added: true };

  it("sends a stage changed in the Hub to Zoho, with the quoted price, and never the name", async () => {
    given(quote({ ...synced, status: "quoted", stage_push_pending: true }));
    db.rows.hub_quote_proposals = { total_price: 9800 };
    const calls = zoho(token(), ok("900001"));
    await syncQuote(1001);

    expect(calls[1]).toMatchObject({ method: "PUT", url: "https://api.zoho.test/crm/v7/Deals/900001" });
    expect(calls[1].body).toEqual({ data: [{ Stage: "Quoted", Amount: 9800 }], trigger: ["workflow"] });
    expect(db.updates.some((u) => u.table === "hub_quote_requests" && u.values.stage_push_pending === false)).toBe(true);
  });

  it("keeps the stage owed when Zoho refuses it", async () => {
    given(quote({ ...synced, status: "accepted", stage_push_pending: true }));
    zoho(token(), json({ data: [{ code: "INVALID_DATA", status: "error", message: "invalid data", details: { api_name: "Stage" } }] }, 400));
    await syncQuote(1001);
    expect(db.updates.some((u) => u.values.stage_push_pending === false)).toBe(false);
    expect(savedOn("hub_quote_requests").crm_sync_error).toMatch(/Stage not updated/);
  });

  it("refuses to rename a Booking, whoever asks", async () => {
    const calls = zoho();
    const res = await updateDeal("900001", { Deal_Name: "Booking-0964 Booking-0964 Family trip", Stage: "Quoted" });
    expect(res.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("copies each message to the Booking as a note, once", async () => {
    given(quote(synced));
    db.rows.hub_quote_messages = [
      { id: 7, body: "Can we add a volcano hike?", from_staff: false, sender: { full_name: "Kate Moss" } },
      { id: 8, body: "Yes, Arenal has a great one.", from_staff: true, sender: { full_name: "Marilu" } },
    ];
    const calls = zoho(token(), ok(), ok());
    await syncQuote(1001);

    expect(calls[1].body).toEqual({ data: [{ Note_Title: "Hub message from Kate Moss", Note_Content: "Can we add a volcano hike?" }] });
    expect(calls[2].body).toEqual({ data: [{ Note_Title: "Hub message from TravelXM (Marilu)", Note_Content: "Yes, Arenal has a great one." }] });
    expect(db.updates.filter((u) => u.table === "hub_quote_messages" && u.values.crm_note_added === true)).toHaveLength(2);
  });

  it("takes a stage the team changed in Zoho, and leaves alone a stage name it does not know", async () => {
    db.rpc.mockResolvedValue({ data: true, error: null });
    db.rows = {
      hub_quote_requests: [
        { id: 1001, status: "accepted", zoho_deal_id: "900001", zoho_deal_number: "Booking-0964", zoho_deal_name: "Booking-0964 A" },
        { id: 1002, status: "request", zoho_deal_id: "900002", zoho_deal_number: null, zoho_deal_name: null },
        { id: 1003, status: "quoted", zoho_deal_id: "900003", zoho_deal_number: "Booking-0966", zoho_deal_name: "Booking-0966 C" },
      ],
    };
    const calls = zoho(
      token(),
      json({
        data: [
          { id: "900001", Stage: "Deposit Paid", Deal_Number: "Booking-0964", Deal_Name: "Booking-0964 A", Amount: 9800 },
          { id: "900002", Stage: "Request", Deal_Number: "Booking-0965", Deal_Name: "Booking-0965 B", Amount: null },
          { id: "900003", Stage: "Some New Stage", Deal_Number: "Booking-0966", Deal_Name: "Booking-0966 C", Amount: null },
        ],
      }),
    );
    const out = await pullQuoteStages();

    expect(calls[1].url).toContain("/Deals?ids=900001,900002,900003");
    expect(out).toEqual({ checked: 3, changed: 1 });
    const applied = db.rpc.mock.calls.filter((c) => c[0] === "hub_quote_apply_crm_stage");
    expect(applied).toEqual([["hub_quote_apply_crm_stage", { p_quote: 1001, p_status: "deposit_paid" }]]);
    // The Booking number Zoho gave in the meantime is taken too.
    expect(db.updates.some((u) => u.values.zoho_deal_number === "Booking-0965")).toBe(true);
  });
});

describe("no second Booking when the Booking id could not be written down (Q5)", () => {
  const known = { zoho_contact_id: "C7", zoho_account_id: "A5", zoho_owner_id: null };
  const dealSaves = () => db.updates.filter((u) => u.table === "hub_quote_requests" && u.values.zoho_deal_id === "900001");
  const creates = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/Deals"));

  it("writes the Booking id again when the first write fails", async () => {
    given(quote(), advisor(), known);
    let failures = 1;
    db.failWrite = (table, values) => table === "hub_quote_requests" && "zoho_deal_id" in values && !("crm_claimed_at" in values) && failures-- > 0;
    const calls = zoho(token(), ...booking());
    await syncQuote(1001);

    expect(creates(calls)).toHaveLength(1);
    // Refused once, written on the second try, and carried by the closing write too.
    expect(dealSaves().length).toBeGreaterThanOrEqual(2);
    expect(savedOn("hub_quote_requests").crm_sync_error).toBeNull();
  });

  it("notes that a Booking is about to be created before asking Zoho, so a later try knows to look first", async () => {
    given(quote(), advisor(), known);
    const calls = zoho(token(), ...booking());
    await syncQuote(1001);
    const firstWrite = db.updates.find((u) => u.table === "hub_quote_requests")!;
    expect(firstWrite.values).toHaveProperty("crm_deal_create_started_at");
    expect(creates(calls)).toHaveLength(1);
  });

  it("makes no Booking at all when that note cannot be written", async () => {
    given(quote(), advisor(), known);
    db.failWrite = (table, values) => table === "hub_quote_requests" && "crm_deal_create_started_at" in values;
    const calls = zoho(token());
    await syncQuote(1001);
    expect(creates(calls)).toHaveLength(0);
    expect(savedOn("hub_quote_requests").crm_sync_error).toMatch(/Booking not created/);
  });

  it("finds the Booking an earlier try created, by the request link in its description, instead of creating a second one", async () => {
    // The earlier try created Booking 900001 in Zoho, then every write of its id failed.
    given(quote({ crm_attempts: 2, crm_deal_create_started_at: "2026-12-22T01:00:00Z" }), advisor(), known);
    const calls = zoho(
      token(),
      json({
        data: [
          { id: "800009", Description: "Requested in the TravelXM Agents Hub.\n\nConversation: https://hub.test/admin/quotes/10010" },
          { id: "900001", Description: "Requested in the TravelXM Agents Hub.\n\nConversation: https://hub.test/admin/quotes/1001" },
        ],
      }),
      dealRead(),
      ok(),
      ok(),
    );
    await syncQuote(1001);

    expect(calls[1]).toMatchObject({ method: "GET" });
    expect(calls[1].url).toContain("/Contacts/C7/Deals?fields=Description");
    expect(creates(calls)).toHaveLength(0);
    expect(savedOn("hub_quote_requests")).toMatchObject({ zoho_deal_id: "900001", zoho_deal_number: "Booking-0964", crm_sync_error: null });
  });

  it("creates the Booking on a later try when Zoho has none for this request", async () => {
    given(quote({ crm_attempts: 2, crm_deal_create_started_at: "2026-12-22T01:00:00Z" }), advisor(), known);
    const calls = zoho(token(), json({ data: [{ id: "800009", Description: "Conversation: https://hub.test/admin/quotes/999" }] }), ...booking());
    await syncQuote(1001);
    expect(creates(calls)).toHaveLength(1);
    expect(savedOn("hub_quote_requests")).toMatchObject({ zoho_deal_id: "900001" });
  });

  it("creates nothing while it cannot ask Zoho whether an earlier try made one", async () => {
    given(quote({ crm_attempts: 2, crm_deal_create_started_at: "2026-12-22T01:00:00Z" }), advisor(), known);
    const calls = zoho(token(), new Error("connect ETIMEDOUT"));
    await syncQuote(1001);
    expect(creates(calls)).toHaveLength(0);
    expect(savedOn("hub_quote_requests").crm_sync_error).toMatch(/Booking not created.*earlier try.*ETIMEDOUT/);
  });
});

describe("the job is never held back by requests that cannot sync (Q6)", () => {
  const synced = { zoho_deal_id: "900001", zoho_deal_number: "Booking-0964", crm_tagged: true, crm_request_note_added: true };

  it("works on the requests the database says can be worked on, least recently tried first", async () => {
    const claimed: number[] = [];
    db.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      if (fn === "hub_quote_sync_queue") return { data: [1007, 1003], error: null };
      if (fn === "claim_hub_quote_sync") claimed.push(args.p_quote as number);
      return { data: null, error: null };
    });
    zoho();
    expect(await syncPendingQuotes(25)).toBe(2);
    expect(db.rpc).toHaveBeenCalledWith("hub_quote_sync_queue", { p_limit: 25 });
    expect(claimed).toEqual([1007, 1003]);
  });

  it("counts each stage Zoho refuses, and says which try it was", async () => {
    given(quote({ ...synced, status: "accepted", stage_push_pending: true }));
    db.rows.hub_quote_requests = { status: "accepted", stage_push_pending: true, stage_push_attempts: 2 };
    zoho(token(), json({ data: [{ code: "INVALID_DATA", status: "error", message: "invalid data", details: { api_name: "Stage" } }] }, 400));
    await syncQuote(1001);
    expect(db.updates.some((u) => u.table === "hub_quote_requests" && u.values.stage_push_attempts === 3)).toBe(true);
    expect(savedOn("hub_quote_requests").crm_sync_error).toMatch(/Stage not updated \(try 3 of 30\).*INVALID_DATA/);
  });

  it("stops sending a stage after 30 refusals and keeps the reason for the team", async () => {
    given(quote({ ...synced, status: "accepted", stage_push_pending: true, crm_sync_error: "Stage not updated (try 30 of 30): Zoho responded 400: INVALID_DATA invalid data (field Stage)" }));
    db.rows.hub_quote_requests = { status: "accepted", stage_push_pending: true, stage_push_attempts: 30 };
    const calls = zoho();
    await syncQuote(1001);
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    expect(savedOn("hub_quote_requests").crm_sync_error).toMatch(/Stage not updated.*INVALID_DATA/);
  });

  const pulled = [
    { id: 1001, status: "accepted", zoho_deal_id: "900001", zoho_deal_number: "Booking-0964", zoho_deal_name: "Booking-0964 A" },
    { id: 1002, status: "request", zoho_deal_id: "900002", zoho_deal_number: "Booking-0965", zoho_deal_name: "Booking-0965 B" },
  ];

  it("marks as checked a Booking Zoho no longer returns, so it does not stay first in line", async () => {
    db.rpc.mockResolvedValue({ data: 0, error: null });
    db.rows = { hub_quote_requests: pulled };
    zoho(token(), json({ data: [{ id: "900001", Stage: "Accepted", Deal_Number: "Booking-0964", Deal_Name: "Booking-0964 A", Amount: null }] }));
    const out = await pullQuoteStages();

    expect(out).toEqual({ checked: 1, changed: 0 });
    expect(db.rpc).toHaveBeenCalledWith("hub_quote_mark_crm_missing", { p_quotes: [1002] });
    // The one Zoho did return starts its count again.
    expect(db.updates.some((u) => u.table === "hub_quote_requests" && u.values.zoho_missing_checks === 0 && typeof u.values.zoho_checked_at === "string")).toBe(true);
  });

  it("does the same when Zoho answers with nothing at all", async () => {
    db.rpc.mockResolvedValue({ data: 0, error: null });
    db.rows = { hub_quote_requests: pulled };
    zoho(token(), none());
    await pullQuoteStages();
    expect(db.rpc).toHaveBeenCalledWith("hub_quote_mark_crm_missing", { p_quotes: [1001, 1002] });
  });

  it("marks nothing as missing when Zoho could not be reached", async () => {
    db.rpc.mockResolvedValue({ data: 0, error: null });
    db.rows = { hub_quote_requests: pulled };
    zoho(token(), new Error("connect ETIMEDOUT"));
    await pullQuoteStages();
    expect(db.rpc).not.toHaveBeenCalledWith("hub_quote_mark_crm_missing", expect.anything());
  });

  it("no longer asks Zoho about a Booking marked as gone when its request is opened", async () => {
    db.rows = { hub_quote_requests: { ...pulled[0], stage_push_pending: false, zoho_checked_at: null, zoho_gone_at: "2026-12-22T01:00:00Z" } };
    const calls = zoho();
    await refreshQuoteFromCrm(1001);
    expect(calls).toHaveLength(0);
  });
});

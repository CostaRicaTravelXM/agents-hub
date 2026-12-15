import { describe, expect, it } from "vitest";
import {
  answersFromCrm,
  answersNote,
  cleanAnswers,
  crmUpdateFromAnswers,
  missingAnswers,
  normalizeUrl,
  questionsToAsk,
  type ProfileAnswers,
} from "@/lib/hub/profile-requirements";

const complete: ProfileAnswers = {
  partner_type: "Travel Agent under host agency",
  company: "Sunlit Travel",
  phone: "+1 305 555 0100",
  agency_model: "Homebased",
  host_affiliated: "yes",
  host_agency: "Fora Travel",
  consortium_affiliated: "no",
  seller_license_required: "no",
};

describe("what makes a profile complete", () => {
  it("accepts a profile with every required answer", () => {
    expect(missingAnswers(complete)).toEqual([]);
  });

  it("lists what is missing, in form order", () => {
    expect(missingAnswers({})).toEqual(["partner_type", "company", "phone", "agency_model", "host_affiliated", "consortium_affiliated", "seller_license_required"]);
  });

  it("asks for a follow-up only when its question says yes", () => {
    expect(missingAnswers({ ...complete, host_agency: undefined })).toEqual(["host_agency"]);
    expect(missingAnswers({ ...complete, host_affiliated: "no", host_agency: undefined })).toEqual([]);
    expect(missingAnswers({ ...complete, consortium_affiliated: "yes" })).toEqual(["consortium"]);
    expect(missingAnswers({ ...complete, seller_license_required: "yes" })).toEqual(["license_number"]);
  });

  it("does not ask a Zoho record for homebased or storefront, which Zoho has no field for", () => {
    const fromZoho = { ...complete, agency_model: undefined };
    expect(missingAnswers(fromZoho, { fromCrm: true })).toEqual([]);
    expect(missingAnswers(fromZoho)).toEqual(["agency_model"]);
  });

  it("drops unknown keys and empty values", () => {
    expect(cleanAnswers({ company: "  Sunlit  ", phone: "", role: "admin", iata: 12 })).toEqual({ company: "Sunlit" });
  });
});

describe("the dynamic form", () => {
  it("asks everything when Zoho knows nothing", () => {
    expect(questionsToAsk({})).toEqual([
      "partner_type", "company", "job_title", "phone", "mobile", "agency_model", "host_affiliated", "host_agency",
      "consortium_affiliated", "consortium", "iata", "true_number", "clia", "arc", "seller_license_required", "license_number", "website", "linkedin", "cr_sales",
    ]);
  });

  it("asks only what a partial Zoho record lacks, with the follow-up of each open question", () => {
    const known: ProfileAnswers = { ...complete, agency_model: undefined, seller_license_required: undefined, job_title: "Owner", mobile: "+1", iata: "1", true_number: "2", clia: "3", arc: "4", website: "https://a.test", linkedin: "https://linkedin.com/in/a", cr_sales: "5000" };
    expect(questionsToAsk(known)).toEqual(["agency_model", "seller_license_required", "license_number"]);
  });

  it("asks for the host agency alone when Zoho says yes but has no name", () => {
    const known: ProfileAnswers = { ...complete, host_agency: undefined };
    expect(questionsToAsk(known)).toContain("host_agency");
    expect(questionsToAsk(known)).not.toContain("host_affiliated");
  });
});

describe("web addresses", () => {
  it("adds https to a bare address", () => {
    expect(normalizeUrl("linkedin.com/in/kate")).toBe("https://linkedin.com/in/kate");
    expect(normalizeUrl(" https://www.sunlit.travel/ ")).toBe("https://www.sunlit.travel");
  });

  it("refuses what the old form let through and Zoho then rejected", () => {
    for (const v of ["Kate Moss", "n/a", "none", "kate@sunlit.test", "@katetravels", ""]) expect(normalizeUrl(v)).toBeNull();
  });
});

describe("reading a Zoho record", () => {
  it("reads a Lead, with the host agency from the lookup, the text or the pick list", () => {
    const lead = {
      Company: "Sunlit Travel", Designation: "Owner", Phone: "+1 305", Partner_Type: "Independent Travel Agent",
      Are_you_affliate_to_any_Host_Agency_Name: "Yes", Host_Agency_Name: null, Host_Agency_Name1: "Fora Travel",
      Are_you_affliate_to_any_Consortium: "No", Are_you_required_to_have_a_travel_agent_license: "Yes", FL_Travel_License_Number: "ST-1",
      Website: "https://sunlit.test", IATA_Number: "-None-",
    };
    expect(answersFromCrm("Leads", lead)).toEqual({
      partner_type: "Independent Travel Agent", company: "Sunlit Travel", job_title: "Owner", phone: "+1 305",
      host_affiliated: "yes", host_agency: "Fora Travel", consortium_affiliated: "no", seller_license_required: "yes", license_number: "ST-1", website: "https://sunlit.test",
    });
    expect(missingAnswers(answersFromCrm("Leads", lead), { fromCrm: true })).toEqual([]);
  });

  it("does not take the pick list's Other as a host agency name", () => {
    expect(answersFromCrm("Leads", { Are_you_affliate_to_any_Host_Agency_Name: "Yes", Host_Agency_Name1: "Other" }).host_agency).toBeUndefined();
  });

  it("reads a Contact: account for company, multi-select consortium, and an unticked box as unanswered", () => {
    const contact = { Account_Name: { id: "9", name: "Sunlit Travel" }, Title: "Agent", Host_Agency_Name_Contact: { id: "7", name: "Nexion" }, Name_of_Consortium: ["Virtuoso", "Nexion"], Are_you_affliate_to_any_Consortium: "Yes" };
    expect(answersFromCrm("Contacts", contact)).toEqual({ company: "Sunlit Travel", job_title: "Agent", host_agency: "Nexion", consortium_affiliated: "yes", consortium: "Virtuoso, Nexion" });
    expect(answersFromCrm("Leads", { Are_you_affiliate_to_any_Host_Agency_Name: false }).host_affiliated).toBeUndefined();
    expect(answersFromCrm("Leads", { Are_you_affiliate_to_any_Host_Agency_Name: true }).host_affiliated).toBe("yes");
  });
});

describe("writing to a Zoho record", () => {
  const answers: ProfileAnswers = { ...complete, job_title: "Owner", iata: "12345678", linkedin: "https://linkedin.com/in/kate", cr_sales: "$5,000", consortium_affiliated: "yes", consortium: "Virtuoso" };

  it("fills an empty Lead and links the host agency account", () => {
    expect(crmUpdateFromAnswers("Leads", {}, answers, "777")).toEqual({
      Partner_Type: "Travel Agent under host agency", Company: "Sunlit Travel", Designation: "Owner", Phone: "+1 305 555 0100",
      Are_you_affliate_to_any_Host_Agency_Name: "Yes", Host_Agency_Name: { id: "777" }, Name_of_Host_Agency: "Fora Travel",
      Are_you_affliate_to_any_Consortium: "Yes", Name_of_the_Consortium: "Virtuoso", IATA_Number: "12345678",
      Are_you_required_to_have_a_travel_agent_license: "No", LinkedIn_URL: "https://linkedin.com/in/kate",
    });
  });

  it("never overwrites what Zoho already has", () => {
    const existing = { Partner_Type: "Host Agency", Company: "Old Name", Phone: "+1 999", Host_Agency_Name: { id: "1", name: "Avoya" }, Are_you_affliate_to_any_Host_Agency_Name: "-None-" };
    const update = crmUpdateFromAnswers("Leads", existing, answers, "777");
    expect(update).not.toHaveProperty("Partner_Type");
    expect(update).not.toHaveProperty("Company");
    expect(update).not.toHaveProperty("Phone");
    expect(update).not.toHaveProperty("Host_Agency_Name");
    expect(update.Are_you_affliate_to_any_Host_Agency_Name).toBe("Yes");
  });

  it("uses the Contact fields, and keeps a consortium outside its pick list for the note", () => {
    const update = crmUpdateFromAnswers("Contacts", {}, { ...answers, consortium: "My Local Group" }, "777");
    expect(update).toMatchObject({ Title: "Owner", Host_Agency_Name_Contact: { id: "777" } });
    expect(update).not.toHaveProperty("Company");
    expect(update).not.toHaveProperty("Name_of_Consortium");
    expect(crmUpdateFromAnswers("Contacts", {}, answers).Name_of_Consortium).toEqual(["Virtuoso"]);
  });

  it("writes every answer into the note, including the ones Zoho has no field for", () => {
    const note = answersNote(answers, new Date("2026-12-15T10:00:00Z"));
    expect(note).toContain("Profile completed in the Agents Hub on 2026-12-15.");
    expect(note).toContain("Homebased or storefront: Homebased");
    expect(note).toContain("Costa Rica sales per year: $5,000");
    expect(note).toContain("Affiliated to a host agency: Yes");
  });
});

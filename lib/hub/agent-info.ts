import "server-only";
import { cache } from "react";
import type { AgentInfo, CrmRecord } from "@/lib/hub/agent-facts";
import { createServiceClient } from "@/lib/supabase/server";
import { findRecordsByEmails, zohoConfigured } from "@/lib/zoho/client";

type Service = ReturnType<typeof createServiceClient>;

/** The Zoho record of each address: the Contact, or the Lead when there is no Contact. `reached` is false when Zoho did not answer. */
export async function crmRecords(emails: string[]): Promise<{ reached: boolean; records: Map<string, CrmRecord> }> {
  const records = new Map<string, CrmRecord>();
  if (!zohoConfigured()) return { reached: false, records };
  for (const zohoModule of ["Contacts", "Leads"] as const) {
    const found = await findRecordsByEmails(zohoModule, emails.filter((e) => !records.has(e.toLowerCase())));
    if (!found.ok) {
      console.error("crmRecords", found.message);
      return { reached: false, records };
    }
    for (const r of found.data) records.set(r.email, { module: zohoModule, id: r.id, record: r.record });
  }
  return { reached: true, records };
}

const CHUNK = 200;

/** What the Hub and Zoho hold about these agents, by their id. */
export async function loadAgentInfo(agents: { id: string; email: string }[], supabase: Service): Promise<{ reached: boolean; info: Map<string, AgentInfo> }> {
  const info = new Map<string, AgentInfo>();
  const { reached, records } = await crmRecords(agents.map((a) => a.email));
  for (let i = 0; i < agents.length; i += CHUNK) {
    const ids = agents.slice(i, i + CHUNK).map((a) => a.id);
    const [people, intakes, forms] = await Promise.all([
      supabase.from("profiles").select("id, email, company, country, phone, job_title, is_independent").in("id", ids),
      supabase.from("hub_advisor_intake").select("user_id, books_through_host, host_agency, sold_costa_rica, has_client_now").in("user_id", ids),
      supabase.from("agent_verifications").select("user_id, answers").in("user_id", ids),
    ]);
    const error = people.error ?? intakes.error ?? forms.error;
    if (error) throw new Error(error.message);
    const intakeOf = new Map(intakes.data!.map((r) => [r.user_id, r]));
    const answersOf = new Map(forms.data!.map((r) => [r.user_id, r.answers]));
    for (const p of people.data!) info.set(p.id, { profile: p, intake: intakeOf.get(p.id) ?? null, answers: answersOf.get(p.id), crm: records.get(p.email.toLowerCase()) ?? null });
  }
  return { reached, info };
}

/** One agent, asked for once per page however many parts of it need the answer. */
export const loadAgent = cache(async (id: string, email: string) => {
  const { reached, info } = await loadAgentInfo([{ id, email }], createServiceClient());
  return { reached, agent: info.get(id)! };
});

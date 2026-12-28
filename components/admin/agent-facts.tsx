import { ExternalLink } from "lucide-react";
import { Fold } from "@/components/admin/editor";
import { Panel } from "@/components/admin/ui";
import { FACT_GROUPS, agentFacts, crmFields, type Fact } from "@/lib/hub/agent-facts";
import { loadAgentInfo } from "@/lib/hub/agent-info";
import { env } from "@/lib/env";
import { createServiceClient } from "@/lib/supabase/server";

const TITLE = "Everything we know";

function Value({ fact: { key, value } }: { fact: Fact }) {
  const href = key === "phone" || key === "mobile" ? `tel:${value.replace(/[^\d+]/g, "")}` : key === "other_email" ? `mailto:${value}` : /^https?:\/\//i.test(value) ? value : null;
  if (!href) return value;
  return (
    <a href={href} className="xm-link" {...(href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {value}
    </a>
  );
}

/** What the Hub and Zoho hold about one agent, in one place. Streamed: it waits for Zoho, the page does not. */
export async function AgentFacts({ id, email }: { id: string; email: string }) {
  const { reached, info } = await loadAgentInfo([{ id, email }], createServiceClient());
  const agent = info.get(id)!;
  const facts = agentFacts(agent);
  const missing = facts.filter((f) => !f.value && f.group !== "Zoho").map((f) => f.label);
  const { crm } = agent;
  const fields = crm ? crmFields(crm.record) : [];

  return (
    <Panel
      title={TITLE}
      description={!reached ? "Zoho did not answer, so this is only what the Hub knows. Open the page again in a minute." : crm ? "From the Hub and from Zoho." : "From the Hub. Zoho has nobody with this email yet."}
      actions={
        crm ? (
          <a href={`${env.zohoCrmWebUrl}/tab/${crm.module}/${crm.id}`} target="_blank" rel="noopener noreferrer" className="xm-link inline-flex min-h-11 shrink-0 items-center gap-1.5 font-ui text-[15px] font-semibold">
            Open in Zoho <ExternalLink aria-hidden className="size-4 stroke-[1.75]" />
          </a>
        ) : null
      }
    >
      <div className="grid gap-x-10 gap-y-7 md:grid-cols-2" data-agent-facts>
        {FACT_GROUPS.map((group) => {
          const known = facts.filter((f) => f.group === group && f.value);
          return known.length ? (
            <section key={group}>
              <h3 className="mb-3 font-ui text-[15px] font-semibold text-ink">{group}</h3>
              <dl className="space-y-3 text-[15px]">
                {known.map((f) => (
                  <div key={f.key} className="grid grid-cols-2 gap-4">
                    <dt className="text-muted">{f.label}</dt>
                    <dd className="min-w-0 text-right break-words text-ink">
                      <Value fact={f} />
                      {f.inZoho ? <span className="block text-muted">Zoho has: {f.inZoho}</span> : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null;
        })}
      </div>
      {missing.length ? <p className="mt-6 border-t border-line pt-4 text-[15px] text-muted">Not known yet: {missing.join(", ")}.</p> : null}
      {fields.length ? (
        <Fold label={<h3>Every field in Zoho</h3>} note={`${fields.length} filled in`} className="mt-5">
          <dl className="grid gap-x-10 gap-y-4 text-[15px] md:grid-cols-2">
            {fields.map(([name, value], i) => (
              <div key={`${name}-${i}`} className="min-w-0">
                <dt className="text-muted">{name}</dt>
                <dd className="break-words whitespace-pre-line text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        </Fold>
      ) : null}
    </Panel>
  );
}

export function AgentFactsLoading() {
  return (
    <Panel title={TITLE}>
      <p role="status" className="min-h-72 text-[15px] text-muted">
        Asking Zoho…
      </p>
    </Panel>
  );
}

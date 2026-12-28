import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { lookupAdvisorForQuote } from "@/app/actions/quote-staff";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayAnywhere } from "@/lib/hub/quote-dates";
import { AdminHeader } from "@/components/admin/ui";
import { ViewOnly } from "@/components/admin/permissions";
import { StaffNewRequest } from "@/components/quotes/staff-new-request";

export const metadata: Metadata = { title: "New request for an advisor" };

/** An email from "Emails to assign", ready for the form. Null when someone took it in the meantime. */
async function emailSource(raw: string | string[] | undefined) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const { data: e } = await (await createClient()).from("hub_inbound_emails").select("id, from_email, from_name, subject, body, attachments").eq("id", id).eq("state", "assign").maybeSingle();
  if (!e) return null;
  const found = e.from_email ? await lookupAdvisorForQuote(e.from_email) : null;
  // "Lopez, Maria" and "Maria Lopez" are the same person.
  const name = (e.from_name ?? "").replace(/^([^,]+),\s*(.+)$/, "$2 $1").replace(/["']/g, "").trim().split(/\s+/).filter((w) => !w.includes("@"));
  return {
    id: e.id,
    email: e.from_email ?? "",
    found: found?.ok ? (found.data ?? null) : null,
    firstName: name[0] ?? "",
    lastName: name.slice(1).join(" "),
    notes: [e.subject, e.body].filter(Boolean).join("\n\n").slice(0, 4000),
    files: ((e.attachments as { name: string }[] | null) ?? []).map((f) => f.name),
  };
}

/** An advisor wrote by email: the team starts the request for them here. */
export default async function AdminNewQuotePage({ searchParams }: PageProps<"/admin/quotes/new">) {
  await requirePermission("quotes", "update");
  const sp = await searchParams;
  const from = await emailSource(sp.from);
  return (
    <>
      <div className="lg:pr-16">
        <AdminHeader
          back={from ? { href: "/admin/quotes/emails", label: "Emails to assign" } : { href: "/admin/quotes", label: "Quotes" }}
          title="New request for an advisor"
          description="For an advisor who wrote to us by email. They get one email with a button that opens the quote. No password is needed to read it."
        />
      </div>
      <ViewOnly>
        <StaffNewRequest clientKey={randomUUID()} minDate={todayAnywhere()} email={from?.email ?? (typeof sp.email === "string" ? sp.email.slice(0, 254) : "")} from={from} taken={Boolean(sp.from) && !from} />
      </ViewOnly>
    </>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Award } from "lucide-react";
import { can, isAdmin, requirePermission } from "@/lib/auth";
import { listRoles, profileRoleValue, roleLabel, roleOptions } from "@/lib/roles";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { deleteUnconfirmedSignup } from "@/app/actions/admin";
import { Fold, MoreMenu } from "@/components/admin/editor";
import { AgentFacts, AgentFactsLoading } from "@/components/admin/agent-facts";
import { AdminHeader, Kpi, Panel, Table, Td, Th } from "@/components/admin/ui";
import { RoleSelect } from "@/components/admin/role-select";
import { ResendInvite } from "@/components/admin/invite-agent";
import { CrmRetry } from "@/components/admin/crm-retry";
import { SecondEmails, VerifyNow } from "@/components/admin/advisor-account";
import { cardRows } from "@/lib/hub/agent-facts";
import { loadAgent } from "@/lib/hub/agent-info";
import { plainCrmError } from "@/lib/hub/crm-errors";
import { Avatar } from "@/components/shell/user-menu";
import { Badge, ProgressBar } from "@/components/ui/surface";
import { formatCompactDuration, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Agent" };

const EVENT_LABEL: Record<string, string> = {
  course_view: "Viewed course",
  enroll: "Enrolled in",
  lesson_start: "Opened lesson",
  lesson_complete: "Completed lesson",
  quiz_submit: "Submitted quiz",
  course_complete: "Completed course",
  certificate_issued: "Earned certificate",
  resource_download: "Downloaded resource",
  group_join: "Joined a group",
};

/** The rows of a list of facts; a dash where nothing is known. */
function Facts({ rows }: { rows: [string, string | null | undefined][] }) {
  return rows.map(([k, v]) => (
    <div key={k} className="flex justify-between gap-4">
      <dt className="text-muted">{k}</dt>
      <dd className="text-right break-words text-ink">{v || "–"}</dd>
    </div>
  ));
}

/** The card's contact lines, with what Zoho knows where the Hub has nothing. */
async function ContactFacts({ id, email }: { id: string; email: string }) {
  return <Facts rows={cardRows((await loadAgent(id, email)).agent)} />;
}

/** Zoho's own words, for whoever has to look into it. */
function SupportDetails({ text }: { text: string }) {
  return (
    <details className="text-[15px] text-muted">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">Details for support</summary>
      <p className="break-words">{text}</p>
    </details>
  );
}

export default async function AgentPage({ params }: PageProps<"/admin/agents/[id]">) {
  const viewer = await requirePermission("agents");
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: person }, { data: summary }, { data: enrollments }, { data: certs }, { data: groups }, { data: events }, { data: crm }, { data: verification }, { data: secondEmails }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", id).maybeSingle(),
    supabase.from("agent_summary").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("enrollments")
      .select("id, enrolled_at, completed_at, progress_pct, last_activity_at, course:courses(id, title, slug)")
      .eq("user_id", id)
      .order("last_activity_at", { ascending: false, nullsFirst: false }),
    supabase.from("certificates").select("code, course_title, issued_at").eq("user_id", id).order("issued_at", { ascending: false }),
    supabase.from("group_members").select("created_at, group:groups(id, name)").eq("user_id", id),
    supabase
      .from("learning_events")
      .select("id, event, created_at, course:courses(title), lesson:lessons(title)")
      .eq("user_id", id)
      .order("created_at", { ascending: false })
      .limit(25),
    supabase.from("hub_crm_leads").select("sent_at, attempts, last_error").eq("user_id", id).maybeSingle(),
    supabase.from("agent_verifications").select("status, completed_via, reviewed_at, crm_synced_at, crm_sync_error, crm_sync_attempts, staff_created_at").eq("user_id", id).maybeSingle(),
    supabase.from("hub_profile_emails").select("id, email").eq("user_id", id).order("id"),
  ]);
  if (!person) notFound();

  // Admins see whether the owner has opened the account; an invited or unconfirmed one can be sent the link again.
  const admin = isAdmin(viewer.profile);
  const roles = await listRoles();
  const names = new Map(roles.filter((r) => !r.systemKey).map((r) => [r.id, r.name]));
  // Whoever can invite sees whether the account was opened, and can send an agent's link again.
  const canInvite = can(viewer, "agents", "create") && (admin || person.role === "agent");
  const auth = canInvite ? (await createServiceClient().auth.admin.getUserById(person.id)).data.user : null;
  // "Verify now" is for an advisor whose address is confirmed (always so for an account the team created).
  const canVerifyNow = person.role === "agent" && verification?.status !== "approved" && (can(viewer, "agents", "create") || can(viewer, "quotes", "update"));
  const unopened = auth && !auth.email_confirmed_at ? { invited: auth.user_metadata?.staff_invite === true || auth.user_metadata?.team_invite === true, at: auth.confirmation_sent_at ?? auth.created_at } : null;

  const tries = (n: number) => `${n} ${n === 1 ? "try" : "tries"}`;
  const crmStatus = crm?.sent_at ? `Sent ${formatDate(crm.sent_at)}` : crm?.attempts ? `Not sent (${tries(crm.attempts)})` : "Not sent yet";

  const profileStatus =
    verification?.status !== "approved"
      ? "Not completed"
      : verification.completed_via === "staff"
        ? `Verified by the team ${formatDate(verification.reviewed_at ?? "")}`
        : `Completed ${formatDate(verification.reviewed_at ?? "")}${verification.completed_via === "crm" ? " (Zoho already had it)" : ""}`;
  // Verified by the team: there is no completed form to send to Zoho yet.
  const byTeam = verification?.completed_via === "staff";
  const profileCrm =
    verification?.status !== "approved" || verification.completed_via === "crm" || byTeam
      ? null
      : verification.crm_synced_at
        ? `Sent ${formatDate(verification.crm_synced_at)}`
        : verification.crm_sync_attempts
          ? `Not sent (${tries(verification.crm_sync_attempts)})`
          : "Not sent yet";

  // The two sends to Zoho CRM that can be owed: the sign-up lead and the completed profile.
  // agent_summary decides, for this page and for "Not in Zoho" in the list.
  const canRetry = can(viewer, "agents", "create");
  const owed: { kind: "lead" | "profile"; title: string; label: string; error: string | null; attempts: number }[] = [];
  if (crm && summary?.signup_owed) owed.push({ kind: "lead", title: "The sign-up is not in Zoho yet", label: "the sign-up", error: crm.last_error, attempts: crm.attempts });
  if (verification && summary?.profile_owed) {
    owed.push({ kind: "profile", title: "The completed profile is not in Zoho yet", label: "the completed profile", error: verification.crm_sync_error, attempts: verification.crm_sync_attempts });
  }
  const hubContact = (
    <Facts
      rows={[
        ["Agency", person.is_independent ? "Independent agent" : person.company],
        ["Phone", person.phone],
        ["Country", person.country],
      ]}
    />
  );
  // Sent, with something left for a person to look at (a phone left out, an agency not linked).
  const profileRemark = verification?.crm_synced_at ? verification.crm_sync_error : null;

  return (
    <>
      <AdminHeader
        back={{ href: "/admin/agents", label: "Agents" }}
        title={person.full_name ?? person.email}
        description={roleLabel(person, names)}
        actions={
          unopened && !unopened.invited && person.role === "agent" && admin ? (
            <MoreMenu
              remove={{
                run: deleteUnconfirmedSignup.bind(null, person.id),
                label: "Delete this account",
                title: "Delete this account?",
                body: `${person.email} never confirmed their email, so the account is empty. They can register again later.`,
                after: "/admin/agents?unconfirmed=1",
                allowed: true,
              }}
            />
          ) : null
        }
      />

      <div className="grid gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel>
            <div className="flex items-center gap-4">
              <Avatar name={person.full_name} url={person.avatar_url} size={56} />
              <div className="min-w-0">
                <p className="truncate font-ui text-[17px] font-semibold text-ink">{person.full_name ?? "No name yet"}</p>
                <a href={`mailto:${person.email}`} className="xm-link text-[15px] break-all">
                  {person.email}
                </a>
              </div>
            </div>
            <dl className="mt-5 space-y-3 border-t border-line pt-5 text-[15px]">
              {person.role === "agent" ? (
                <Suspense fallback={hubContact}>
                  <ContactFacts id={person.id} email={person.email} />
                </Suspense>
              ) : (
                hubContact
              )}
              <Facts rows={[["Last seen", person.last_seen_at ? formatDate(person.last_seen_at) : null]]} />
            </dl>
            {owed.map((o) => (
              <div key={o.kind} className="mt-5 space-y-3 border-t border-line pt-5" data-crm-owed={o.kind}>
                <p className="font-ui text-[15px] font-semibold text-ink">{o.title}</p>
                <p className="text-[15px] text-body">
                  {o.error ? plainCrmError(o.error) : "It has not been sent yet."} {o.attempts ? `Tried ${o.attempts === 1 ? "once" : `${o.attempts} times`} so far. ` : ""}
                  {o.attempts >= 30 ? "The Hub has stopped trying by itself." : "The Hub tries again by itself every hour."}
                </p>
                {o.error ? <SupportDetails text={o.error} /> : null}
                {canRetry ? <CrmRetry userId={person.id} kind={o.kind} label={o.label} /> : null}
              </div>
            ))}
            {profileRemark ? (
              <div className="mt-5 space-y-2 border-t border-line pt-5">
                <p className="font-ui text-[15px] font-semibold text-ink">The profile is in Zoho, with one thing to check</p>
                <p className="text-[15px] text-body">{plainCrmError(profileRemark)}</p>
                <SupportDetails text={profileRemark} />
              </div>
            ) : null}
            {verification?.staff_created_at || canVerifyNow ? (
              <div className="mt-5 space-y-3 border-t border-line pt-5" data-verify={verification?.status === "approved" ? "done" : "open"}>
                {verification?.staff_created_at ? (
                  <p className="text-[15px] text-ink">Account created by the team on {formatDate(verification.staff_created_at)}, for a quote asked for by email. It has no password until they set one.</p>
                ) : null}
                {canVerifyNow ? (
                  <>
                    <p className="text-[15px] text-body">Not verified yet, so they only see the quotes the team made for them. If you know this advisor, verify them to open the whole Hub.</p>
                    <VerifyNow userId={person.id} />
                  </>
                ) : null}
              </div>
            ) : null}
            {unopened ? (
              <div className="mt-5 space-y-3 border-t border-line pt-5">
                <p className="text-[15px] text-ink">
                  {unopened.invited ? "Invited by the TravelXM team" : "Registered but never confirmed their email"}
                  {unopened.at ? `, last email ${formatDate(unopened.at)}` : ""}. They have not opened their account yet.
                </p>
                <ResendInvite userId={person.id} invited={unopened.invited} />
              </div>
            ) : null}
          </Panel>
          <Fold label={<h2>More details</h2>} note="Profile, Zoho and dates" className="bg-card">
            <dl className="space-y-3 text-[15px]">
              <Facts
                rows={[
                  ["Job title", person.job_title],
                  ["Registered", formatDate(person.created_at)],
                  ["Profile", profileStatus],
                  ["Sign-up in Zoho", crmStatus],
                  ...(profileCrm ? [["Profile in Zoho", profileCrm] as [string, string]] : []),
                ]}
              />
            </dl>
          </Fold>
          {person.role === "agent" ? (
            <Fold label={<h2>Other email addresses</h2>} note={secondEmails?.length ? secondEmails.map((e) => e.email).join(", ") : "None"} className="bg-card">
              <p className="text-[15px] text-muted">If they write from one of these, the team finds this account. Hub emails still go to the main address.</p>
              <SecondEmails userId={person.id} emails={secondEmails ?? []} canChange={canRetry} />
            </Fold>
          ) : null}
          <Fold label={<h2>Groups</h2>} note={groups?.length ? groups.map((g) => g.group?.name).filter(Boolean).join(", ") : "Not in any group"} className="bg-card">
            {groups?.length ? (
              <ul className="space-y-2">
                {groups.map((g) =>
                  g.group ? (
                    <li key={g.group.id}>
                      <Link href={`/admin/groups/${g.group.id}`} className="font-semibold text-ink hover:text-link">
                        {g.group.name}
                      </Link>
                      <span className="text-[15px] text-muted"> · since {formatDate(g.created_at)}</span>
                    </li>
                  ) : null,
                )}
              </ul>
            ) : (
              <p className="text-[15px] text-muted">To add them, open a group and write their email there.</p>
            )}
          </Fold>
          {admin ? (
            <Fold label={<h2>What they can do</h2>} note={roleLabel(person, names)} className="bg-card">
              <RoleSelect userId={person.id} role={profileRoleValue(person)} roles={roleOptions(roles, { includeAgent: true })} />
            </Fold>
          ) : null}
        </div>

        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Courses" value={`${summary?.completed_courses ?? 0}/${summary?.enrollments ?? 0}`} detail="completed" />
            <Kpi label="Average progress" value={`${Math.round(Number(summary?.avg_progress ?? 0))}%`} />
            <Kpi label="Learning time" value={formatCompactDuration(Number(summary?.learning_seconds ?? 0))} />
            <Kpi label="Certificates" value={summary?.certificates ?? 0} />
          </div>

          {person.role === "agent" ? (
            <Suspense fallback={<AgentFactsLoading />}>
              <AgentFacts id={person.id} email={person.email} />
            </Suspense>
          ) : null}

          <Panel title="Course progress">
            {enrollments?.length ? (
              <Table className="shadow-none">
                <thead>
                  <tr>
                    <Th>Course</Th>
                    <Th>Progress</Th>
                    <Th>Enrolled</Th>
                    <Th>Last activity</Th>
                  </tr>
                </thead>
                <tbody>
                  {enrollments.map((e) => (
                    <tr key={e.id}>
                      <Td>
                        <Link href={`/admin/courses/${e.course?.id}?tab=analytics`} className="font-semibold text-ink hover:text-link">
                          {e.course?.title}
                        </Link>
                        {e.completed_at ? (
                          <Badge tone="success" className="ml-2">
                            Done
                          </Badge>
                        ) : null}
                      </Td>
                      <Td>
                        <div className="flex items-center gap-2">
                          <ProgressBar value={Number(e.progress_pct)} className="w-24" label="Progress" />
                          <span className="tabular-nums">{Math.round(Number(e.progress_pct))}%</span>
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap text-muted">{formatDate(e.enrolled_at)}</Td>
                      <Td className="whitespace-nowrap text-muted">{e.last_activity_at ? formatDate(e.last_activity_at) : "–"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : (
              <p className="text-[15px] text-muted">Not enrolled in any course yet.</p>
            )}
          </Panel>

          {certs?.length ? (
            <Panel title="Certificates">
              <ul className="space-y-2">
                {certs.map((c) => (
                  <li key={c.code} className="flex items-center gap-3">
                    <span className="grid size-8 place-items-center rounded-pill bg-toucan text-black">
                      <Award aria-hidden className="size-4 stroke-[2]" />
                    </span>
                    <span className="flex-1 text-[15px]">
                      <span className="font-semibold text-ink">{c.course_title}</span>
                      <span className="text-muted"> · {formatDate(c.issued_at)}</span>
                    </span>
                    <a href={`/verify/${c.code}`} target="_blank" rel="noopener noreferrer" className="xm-link font-ui text-[15px] font-semibold">
                      {c.code}
                    </a>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <Fold label={<h2>Recent activity</h2>} note={events?.[0] ? `Last: ${formatDate(events[0].created_at)}` : "Nothing yet"} className="bg-card">
            {events?.length ? (
              <ol className="space-y-3 font-alt text-[15px]">
                {events.map((ev) => (
                  <li key={ev.id} className="flex gap-3">
                    <span className="w-24 shrink-0 text-muted">{formatDate(ev.created_at, { month: "short", day: "numeric" })}</span>
                    <span className="text-body">
                      {EVENT_LABEL[ev.event] ?? ev.event}{" "}
                      <span className="font-semibold text-ink">{ev.lesson?.title ?? ev.course?.title ?? ""}</span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[15px] text-muted">No activity yet.</p>
            )}
          </Fold>
        </div>
      </div>
    </>
  );
}

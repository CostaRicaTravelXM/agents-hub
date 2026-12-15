import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Award } from "lucide-react";
import { can, isAdmin, requirePermission } from "@/lib/auth";
import { listRoles, profileRoleValue, roleLabel, roleOptions } from "@/lib/roles";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { AdminHeader, Kpi, Panel, Table, Td, Th } from "@/components/admin/ui";
import { RoleSelect } from "@/components/admin/role-select";
import { ResendInvite } from "@/components/admin/invite-agent";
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

export default async function AgentPage({ params }: PageProps<"/admin/agents/[id]">) {
  const viewer = await requirePermission("agents");
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: person }, { data: summary }, { data: enrollments }, { data: certs }, { data: groups }, { data: events }, { data: crm }, { data: verification }] = await Promise.all([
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
    supabase.from("agent_verifications").select("status, completed_via, reviewed_at, crm_synced_at, crm_sync_error, crm_sync_attempts").eq("user_id", id).maybeSingle(),
  ]);
  if (!person) notFound();

  // Admins see whether the owner has opened the account; an invited or unconfirmed one can be sent the link again.
  const admin = isAdmin(viewer.profile);
  const roles = await listRoles();
  const names = new Map(roles.filter((r) => !r.systemKey).map((r) => [r.id, r.name]));
  // Whoever can invite sees whether the account was opened, and can send an agent's link again.
  const canInvite = can(viewer, "agents", "create") && (admin || person.role === "agent");
  const auth = canInvite ? (await createServiceClient().auth.admin.getUserById(person.id)).data.user : null;
  const unopened = auth && !auth.email_confirmed_at ? { invited: auth.user_metadata?.staff_invite === true || auth.user_metadata?.team_invite === true, at: auth.confirmation_sent_at ?? auth.created_at } : null;

  const crmStatus = crm?.sent_at
    ? `Sent ${formatDate(crm.sent_at)}`
    : crm?.last_error
      ? `Not sent after ${crm.attempts} ${crm.attempts === 1 ? "try" : "tries"}: ${crm.last_error}`
      : "Not sent yet";

  const profileStatus =
    verification?.status !== "approved"
      ? "Not completed"
      : `Completed ${formatDate(verification.reviewed_at ?? "")}${verification.completed_via === "crm" ? " (Zoho already had it)" : ""}`;
  const profileCrm =
    verification?.status !== "approved" || verification.completed_via === "crm"
      ? null
      : verification.crm_synced_at
        ? `Sent ${formatDate(verification.crm_synced_at)}${verification.crm_sync_error ? `. ${verification.crm_sync_error}` : ""}`
        : verification.crm_sync_error
          ? `Not sent after ${verification.crm_sync_attempts} ${verification.crm_sync_attempts === 1 ? "try" : "tries"}: ${verification.crm_sync_error}`
          : "Not sent yet";

  return (
    <>
      <AdminHeader back={{ href: "/admin/agents", label: "Agents" }} title={person.full_name ?? person.email} description={roleLabel(person, names)} />

      <div className="grid gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel>
            <div className="flex items-center gap-4">
              <Avatar name={person.full_name} url={person.avatar_url} size={56} />
              <div className="min-w-0">
                <p className="truncate font-ui text-[17px] font-semibold text-ink">{person.full_name ?? "No name yet"}</p>
                <p className="truncate text-[14px] text-muted">{person.email}</p>
              </div>
            </div>
            <dl className="mt-5 space-y-3 border-t border-line pt-5 text-[14px]">
              {[
                ["Agency", person.is_independent ? "Independent agent" : person.company],
                ["Zoho CRM", crmStatus],
                ["Profile", profileStatus],
                ...(profileCrm ? [["Profile in Zoho", profileCrm]] : []),
                ["Job title", person.job_title],
                ["Country", person.country],
                ["Phone", person.phone],
                ["Registered", formatDate(person.created_at)],
                ["Last seen", person.last_seen_at ? formatDate(person.last_seen_at) : "–"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right text-ink">{v || "–"}</dd>
                </div>
              ))}
            </dl>
            {unopened ? (
              <div className="mt-5 space-y-3 border-t border-line pt-5">
                <p className="text-[15px] text-ink">
                  {unopened.invited ? "Invited by the TravelXM team" : "Registered but never confirmed their email"}
                  {unopened.at ? `, last email ${formatDate(unopened.at)}` : ""}. They have not opened their account yet.
                </p>
                <ResendInvite userId={person.id} invited={unopened.invited} />
              </div>
            ) : null}
            {admin ? (
              <div className="mt-5 border-t border-line pt-5">
                <RoleSelect userId={person.id} role={profileRoleValue(person)} roles={roleOptions(roles, { includeAgent: true })} />
              </div>
            ) : null}
          </Panel>
          <Panel title="Groups">
            {groups?.length ? (
              <ul className="space-y-2">
                {groups.map((g) =>
                  g.group ? (
                    <li key={g.group.id}>
                      <Link href={`/admin/groups/${g.group.id}`} className="font-semibold text-ink hover:text-link">
                        {g.group.name}
                      </Link>
                      <span className="text-[13px] text-muted"> · since {formatDate(g.created_at)}</span>
                    </li>
                  ) : null,
                )}
              </ul>
            ) : (
              <p className="text-[14px] text-muted">Not in any group.</p>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Courses" value={`${summary?.completed_courses ?? 0}/${summary?.enrollments ?? 0}`} detail="completed" />
            <Kpi label="Avg progress" value={`${Math.round(Number(summary?.avg_progress ?? 0))}%`} />
            <Kpi label="Learning time" value={formatCompactDuration(Number(summary?.learning_seconds ?? 0))} />
            <Kpi label="Certificates" value={summary?.certificates ?? 0} />
          </div>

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
              <p className="text-[14px] text-muted">Not enrolled in any course yet.</p>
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
                    <span className="flex-1 text-[14px]">
                      <span className="font-semibold text-ink">{c.course_title}</span>
                      <span className="text-muted"> · {formatDate(c.issued_at)}</span>
                    </span>
                    <a href={`/verify/${c.code}`} target="_blank" rel="noopener noreferrer" className="xm-link font-ui text-[13px] font-semibold">
                      {c.code}
                    </a>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <Panel title="Recent activity">
            {events?.length ? (
              <ol className="space-y-3 font-alt text-[14px]">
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
              <p className="text-[14px] text-muted">No activity yet.</p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

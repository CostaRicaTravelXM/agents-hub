"use client";

import { useState, useTransition } from "react";
import { Copy, RefreshCw, UserMinus } from "lucide-react";
import {
  addGroupMembers,
  createGroup,
  regenerateJoinCode,
  removeGroupMember,
  setGroupCourses,
  updateGroup,
} from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Editor, MoreOptions } from "@/components/admin/editor";
import { SwitchLine } from "@/components/admin/hub-form-bits";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { Confirm } from "@/components/ui/overlay";
import { useCan } from "@/components/admin/permissions";
import { Help } from "@/components/ui/help";
import { notify } from "@/components/ui/toast";
import { formatDate } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";

type Group = { id: string; name: string; description: string | null; join_enabled: boolean; join_code: string };

/** `courses`: only on the group's own page. A new group gets them there, after it exists. */
export function GroupForm({ group, courses }: { group?: Group; courses?: { all: { id: string; title: string; visibility: string }[]; selected: string[] } }) {
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [joinEnabled, setJoinEnabled] = useState(group?.join_enabled ?? true);
  // Only what was typed here: "New code", beside the invite link, changes it on its own.
  const [code, setCode] = useState<string | null>(null);
  // A typed code that is saved belongs to the group now, and is not sent again: "New code" may have replaced it since.
  const [savedCode, setSavedCode] = useState<string | null>(null);
  const [courseIds, setCourseIds] = useState(courses?.selected ?? []);
  return (
    <Editor
      values={{ group: { name, description, join_enabled: joinEnabled, join_code: code || undefined }, courseIds }}
      save={async (v) => {
        if (!group) return createGroup(v.group);
        const r = await updateGroup(group.id, v.group.join_code === savedCode ? { ...v.group, join_code: undefined } : v.group);
        if (!r.ok) return r;
        setSavedCode(v.group.join_code ?? null);
        return setGroupCourses(group.id, v.courseIds);
      }}
      saveLabel={group ? "Save group" : "Create group"}
      done={group ? "Group saved" : "Group created"}
      idOf={(field) => ({ name: "g-name", description: "g-desc", join_code: "g-code" })[field] ?? field}
      className="space-y-5"
    >
      <Field label="Group name" htmlFor="g-name">
        <Input id="g-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Partner Agencies 2027" maxLength={120} required />
      </Field>
      {courses?.all.length ? (
        <fieldset>
          <legend className="flex items-center gap-1 font-ui text-[15px] font-semibold text-ink">
            Courses for this group
            <Help about="Courses for this group">A course set to “Everyone” is open to all advisors, in a group or not. To keep one for its groups, open the course and choose “Selected groups only” in Access.</Help>
          </legend>
          <div className="mt-2 grid gap-2">
            {courses.all.map((c) => (
              <label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md bg-page px-3 py-2 text-[15px]">
                <Checkbox checked={courseIds.includes(c.id)} onCheckedChange={(v) => setCourseIds((x) => (v ? [...x, c.id] : x.filter((i) => i !== c.id)))} />
                <span className="flex-1 text-ink">{c.title}</span>
                {c.visibility === "groups" ? null : <span className="text-[15px] text-muted">Everyone</span>}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <MoreOptions inside={{ Description: Boolean(description), "Joining by link": joinEnabled, "Invite code": Boolean(code) }}>
        <Field label="Description" htmlFor="g-desc" optional hint="Advisors see it on the invite page.">
          <Textarea id="g-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} />
        </Field>
        <SwitchLine label="Allow joining with the code" hint="Off: nobody new joins by link. You can still add people." checked={joinEnabled} onChange={setJoinEnabled} />
        <Field label="Invite code" htmlFor="g-code" optional={!group} hint={group ? "If you change it, the old link stops working." : "Empty: the Hub makes one."}>
          <Input id="g-code" value={(code === savedCode ? null : code) ?? group?.join_code ?? ""} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} className="font-ui font-semibold tracking-[0.12em]" maxLength={24} />
        </Field>
      </MoreOptions>
    </Editor>
  );
}

export function InviteLink({
  groupId,
  code,
  enabled,
  canEdit,
  baseUrl,
}: {
  groupId: string;
  code: string;
  enabled: boolean;
  canEdit: boolean;
  baseUrl: string;
}) {
  const [pending, start] = useTransition();
  const link = `${baseUrl.replace(/\/$/, "")}/join/${code}`;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-md border-2 border-line bg-page p-2 pl-4">
        <code className="min-w-0 flex-1 truncate font-ui text-[15px] font-semibold text-ink">{link}</code>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            notify.success("Invite link copied");
          }}
        >
          <Copy aria-hidden /> Copy
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[15px] text-muted">
        <span>
          Code <span className="font-ui font-semibold tracking-[0.12em] text-ink">{code}</span>
          {enabled ? "" : " · joining is turned off"}
        </span>
        {canEdit ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={pending}
            onClick={() =>
              start(async () => {
                const r = await keepPage(regenerateJoinCode)(groupId);
                if (!r.ok) return void notify.error("Code not changed", { description: r.error });
                notify.success("New invite code", { description: "The previous link no longer works." });
              })
            }
          >
            <RefreshCw aria-hidden /> New code
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function AddMembers({ groupId }: { groupId: string }) {
  const [emails, setEmails] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await keepPage(addGroupMembers)(groupId, emails);
          if (!r.ok) return void notify.error("Members not added", { description: r.error });
          const { added, already, missing } = r.data!;
          const notes = [
            already ? `${already} ${already === 1 ? "was" : "were"} in the group already.` : "",
            missing.length ? `No account yet for: ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""}. Send them the invite link.` : "",
          ].filter(Boolean);
          (added ? notify.success : notify.info)(added ? `${added} ${added === 1 ? "agent" : "agents"} added` : "Nobody new was added", {
            description: notes.join(" ") || undefined,
            duration: notes.length ? 9000 : undefined,
          });
          setEmails("");
        });
      }}
    >
      <Field label="Add agents by email" htmlFor="g-emails" hint="One per line or separated by commas. People without an account yet can use the invite link.">
        <Textarea id="g-emails" rows={3} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="sarah@agency.com, james@agency.com" />
      </Field>
      <Button type="submit" variant="secondary" loading={pending} disabled={!emails.trim()}>
        Add to group
      </Button>
    </form>
  );
}

export function MemberRow({ groupId, member }: { groupId: string; member: { id: string; name: string | null; email: string; company: string | null; joined: string; via: string } }) {
  const canRemove = useCan(["create", "update"]);
  return (
    <li className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-ui text-[15px] font-semibold text-ink">{member.name ?? member.email}</p>
        <p className="truncate text-[15px] text-muted">
          {member.email}
          {member.company ? ` · ${member.company}` : ""} · joined {formatDate(member.joined)} {member.via === "code" ? "with the code" : "by an admin"}
        </p>
      </div>
      {canRemove ? (
        <Confirm
          trigger={
            <button type="button" aria-label={`Remove ${member.name ?? member.email}`} className="grid size-11 shrink-0 place-items-center rounded-md text-muted hover:bg-sunken hover:text-danger">
              <UserMinus aria-hidden className="size-5 stroke-[1.75]" />
            </button>
          }
          title="Remove from group?"
          body="They lose access to courses only available to this group. Their progress is kept if they rejoin."
          confirmLabel="Remove"
          destructive
          onConfirm={async () => {
            const r = await keepPage(removeGroupMember)(groupId, member.id);
            if (!r.ok) notify.error("Not removed", { description: r.error });
          }}
        />
      ) : null}
    </li>
  );
}

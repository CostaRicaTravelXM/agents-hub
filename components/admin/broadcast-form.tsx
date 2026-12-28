"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell, Send } from "lucide-react";
import { countBroadcastRecipients, sendBroadcast } from "@/app/actions/notifications";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { emailsInBatches } from "@/lib/hub/email-templates";
import { cn } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";

type Group = { id: string; name: string; members: number };
type Destination = { href: string; label: string };
/** A notification sent before, loaded back into the form to send again. */
export type BroadcastDraft = { id: string; title: string; body: string; href: string; audience: "all" | "groups"; groupIds: string[]; sendEmail: boolean };

const NONE = "none";
const OTHER = "other";

const choice = "flex min-h-[64px] cursor-pointer items-start gap-3 rounded-md border p-4 transition-colors duration-120 ease-standard";

/** Only when they do not fit in one day. */
const howLong = (emails: number, cap: number) => (emails > cap ? ` The last ones leave in about ${Math.ceil(emails / cap)} days.` : "");

function Choice({ name, value, checked, onChange, title, hint }: { name: string; value: string; checked: boolean; onChange: () => void; title: string; hint: string }) {
  return (
    <label className={cn(choice, checked ? "border-ink bg-card" : "border-line bg-card hover:border-ink")}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="mt-0.5 size-5 shrink-0 accent-(--xm-primary)" />
      <span>
        <span className="block font-ui text-[16px] font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block text-[15px] text-muted">{hint}</span>
      </span>
    </label>
  );
}

/** Admin → Notifications: write once, choose who and how, check, send. */
export function BroadcastForm({ groups, destinations, emailReady, emailCap, draft }: { groups: Group[]; destinations: Destination[]; emailReady: boolean; /** The most emails the Hub sends in a day. */ emailCap: number; draft?: BroadcastDraft | null }) {
  const router = useRouter();
  const known = (h: string) => destinations.some((d) => d.href === h);
  const [title, setTitle] = useState(draft?.title ?? "");
  const [body, setBody] = useState(draft?.body ?? "");
  // The page a tap opens: a Hub section picked by name, or another link typed in full.
  const [place, setPlace] = useState(draft?.href ? (known(draft.href) ? draft.href : OTHER) : NONE);
  const [custom, setCustom] = useState(draft?.href && !known(draft.href) ? draft.href : "");
  const href = place === OTHER ? custom : place === NONE ? "" : place;
  const [audience, setAudience] = useState<"all" | "groups">(draft?.audience ?? "all");
  // Groups deleted since the first send are dropped.
  const [groupIds, setGroupIds] = useState<string[]>((draft?.groupIds ?? []).filter((id) => groups.some((g) => g.id === id)));
  const [sendEmail, setSendEmail] = useState(draft?.sendEmail ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [recipients, setRecipients] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const check = () => {
    const e: Record<string, string> = {};
    if (title.trim().length < 3) e.title = "Write a title";
    if (!body.trim()) e.body = "Write the message";
    const link = href.trim();
    if (place === OTHER && !link) e.href = "Paste the link, or choose a Hub page";
    else if (link && !/^\/[^/]/.test(link) && !/^https:\/\//.test(link)) e.href = "Paste the full link, starting with https://";
    if (audience === "groups" && !groupIds.length) e.groups = "Choose at least one group";
    setErrors(e);
    if (Object.keys(e).length) return;
    startTransition(async () => {
      const res = await keepPage(countBroadcastRecipients)(audience, audience === "groups" ? groupIds : []);
      if (!res.ok) {
        notify.error("Could not count the advisors", { description: res.error });
        return;
      }
      setRecipients(res.data ?? 0);
      setConfirming(true);
    });
  };

  const send = () =>
    startTransition(async () => {
      const res = await keepPage(sendBroadcast)({ title, body, href, audience, group_ids: audience === "groups" ? groupIds : [], send_email: sendEmail });
      if (!res.ok) {
        notify.error("The notification was not sent", { description: res.error });
        return;
      }
      setConfirming(false);
      setTitle("");
      setBody("");
      setPlace(NONE);
      setCustom("");
      const n = res.data?.recipients ?? 0;
      const mails = res.data?.emails ?? 0;
      const said = emailsInBatches(mails, emailCap);
      notify.success(`Sent to ${n.toLocaleString("en-US")} advisor${n === 1 ? "" : "s"} in the Hub.`, sendEmail ? { description: `${said.charAt(0).toUpperCase()}${said.slice(1)}.${howLong(mails, emailCap)}` } : undefined);
      // After a "Send again" the address still names the old one: go back to a clean form.
      if (draft) router.replace("/admin/notifications");
      router.refresh();
    });

  return (
    <>
      <form
        data-tour="notification-new"
        className="grid gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
      >
        <Field label="Title" htmlFor="b-title" error={errors.title}>
          <Input id="b-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-invalid={Boolean(errors.title)} />
        </Field>
        <Field label="Message" htmlFor="b-body" error={errors.body} hint={`${body.length} of 2,000 characters`}>
          <Textarea id="b-body" value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={2000} aria-invalid={Boolean(errors.body)} />
        </Field>
        <Field label="Where it opens" htmlFor="b-place" optional hint="The page the advisor lands on when they tap the notification." error={place === OTHER ? undefined : errors.href}>
          <Select
            id="b-place"
            value={place}
            onValueChange={setPlace}
            // The longest choice stays on one line on a phone, cut with an ellipsis; the open list shows it whole.
            className="[&>span:first-child]:min-w-0 [&>span:first-child]:truncate"
            options={[{ value: NONE, label: "Nowhere, it is only a message" }, ...destinations.map((d) => ({ value: d.href, label: d.label })), { value: OTHER, label: "Another link…" }]}
          />
        </Field>
        {place === OTHER ? (
          <Field label="Link" htmlFor="b-href" error={errors.href} hint="A full link starting with https://">
            <Input id="b-href" type="url" inputMode="url" value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={500} placeholder="https://" aria-invalid={Boolean(errors.href)} />
          </Field>
        ) : null}

        <fieldset>
          <legend className="mb-2 font-ui text-[15px] font-semibold text-ink">Who gets it</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice name="audience" value="all" checked={audience === "all"} onChange={() => setAudience("all")} title="All advisors" hint="Every advisor with a confirmed email." />
            <Choice name="audience" value="groups" checked={audience === "groups"} onChange={() => setAudience("groups")} title="Chosen groups" hint={groups.length ? "Only the advisors in the groups you tick." : "There are no groups yet."} />
          </div>
          {audience === "groups" && groups.length ? (
            <ul className="mt-3 grid gap-1 sm:grid-cols-2" aria-label="Groups">
              {groups.map((g) => (
                <li key={g.id}>
                  <label className="flex min-h-11 items-center gap-3 text-[16px] text-ink">
                    <input
                      type="checkbox"
                      className="size-5 accent-(--xm-primary)"
                      checked={groupIds.includes(g.id)}
                      onChange={(e) => setGroupIds((ids) => (e.target.checked ? [...ids, g.id] : ids.filter((i) => i !== g.id)))}
                    />
                    <span>
                      {g.name} <span className="text-muted">({g.members})</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
          {errors.groups ? (
            <p role="alert" className="mt-2 text-[15px] text-danger">
              {errors.groups}
            </p>
          ) : null}
        </fieldset>

        <fieldset>
          <legend className="mb-2 font-ui text-[15px] font-semibold text-ink">How</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice name="channel" value="hub" checked={!sendEmail} onChange={() => setSendEmail(false)} title="In the Hub only" hint="Shows in the bell. No email is sent." />
            <Choice name="channel" value="email" checked={sendEmail} onChange={() => setSendEmail(true)} title="In the Hub and by email" hint="Also emailed, except to advisors who turned announcement emails off." />
          </div>
          {sendEmail && !emailReady ? (
            <p role="alert" className="mt-2 text-[15px] text-danger">
              Email is not set up on this site, so the emails would wait in the queue until it is.
            </p>
          ) : null}
        </fieldset>

        <div>
          <Button type="submit" size="lg" loading={pending && !confirming} data-tour="notification-review">
            Review and send
          </Button>
        </div>
      </form>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent title="Send this notification?">
          <p className="text-[16px] text-body">
            It goes to <strong className="font-semibold text-ink">{recipients ?? 0} advisor{recipients === 1 ? "" : "s"}</strong>, {sendEmail ? "in the Hub and by email" : "in the Hub only"}. It cannot be taken back.
          </p>
          <p className="mt-2 text-[15px] text-muted">
            {sendEmail ? `The Hub shows it at once. The emails go out in batches of up to ${emailCap.toLocaleString("en-US")} a day.${howLong(recipients ?? 0, emailCap)} ` : ""}
            Sign-ups that never confirmed their email are left out.
          </p>
          <div className="mt-5 flex items-start gap-3 rounded-md bg-sunken p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-pill bg-lime/20 text-ink">
              <Bell aria-hidden className="size-5 stroke-[1.75]" />
            </span>
            <div className="min-w-0">
              <p className="font-ui text-[16px] font-bold break-words text-ink">{title}</p>
              <p className="mt-0.5 text-[15px] break-words whitespace-pre-line text-body">{body}</p>
              {href.trim() ? <p className="mt-1 text-[15px] break-all text-muted">Opens {destinations.find((d) => d.href === href)?.label ?? href.trim()}</p> : null}
            </div>
          </div>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>
              Go back
            </Button>
            <Button onClick={send} loading={pending} disabled={!recipients}>
              <Send aria-hidden /> Send to {recipients ?? 0}
            </Button>
          </div>
          {recipients === 0 ? <p className="mt-3 text-[15px] text-danger">Nobody matches. Choose another group.</p> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

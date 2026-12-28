"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronDown, Hand, Send, Trash2, UserRound } from "lucide-react";
import { addQuoteStaffNote, deleteQuoteStaffNote, saveDigestSettings, saveHoldMinutes, sendDigestTestToMe, setQuoteOwner } from "@/app/actions/quote-desk";
import { Avatar } from "@/components/shell/user-menu";
import { Button } from "@/components/ui/button";
import { Field, NativeSelect, Switch, Textarea } from "@/components/ui/form";
import { Confirm, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { hourLabel } from "@/lib/hub/quote-desk";
import { cn } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";

export type TeamMember = { id: string; name: string };

const ownerRow = "flex min-h-16 w-full items-center gap-3 rounded-t-lg px-4 py-3 text-left md:px-5";

/**
 * Who on the team is responsible for a request: a round picture and a name.
 * Pressing it takes the request or hands it over at once. Only the team sees
 * this: the advisor's page keeps saying "TravelXM".
 */
export function OwnerPicker({ quoteId, ownerId, ownerName, me, team, canEdit }: { quoteId: number; ownerId: string | null; ownerName: string | null; me: string; team: TeamMember[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const save = (next: string | null) =>
    startTransition(async () => {
      const res = await keepPage(setQuoteOwner)(quoteId, next);
      if (!res.ok) {
        notify.error("The owner was not changed", { description: res.error });
        return;
      }
      const name = team.find((t) => t.id === next)?.name;
      notify.success(next === null ? "Nobody owns this request now." : next === me ? "This request is yours." : `${name ?? "Your colleague"} owns this request now and has been told in the bell.`);
      router.refresh();
    });
  const who = (
    <>
      {ownerId ? (
        <Avatar name={ownerName} size={40} className="-mx-2.5" />
      ) : (
        <span aria-hidden className="-mx-2.5 grid size-10 shrink-0 place-items-center rounded-pill border border-dashed border-control text-muted">
          <UserRound className="size-5 stroke-[1.75]" />
        </span>
      )}
      <span className="ml-2.5 font-ui text-[16px] font-semibold text-ink">Owner</span>
      <span className="min-w-0 flex-1 truncate text-right text-[15px] text-body">{ownerId === me ? "You" : ownerId ? ownerName : "Nobody yet"}</span>
    </>
  );
  if (!canEdit)
    return (
      <div data-owner={ownerId ?? "none"} className={ownerRow}>
        {who}
      </div>
    );
  return (
    <Menu modal={false}>
      <MenuTrigger data-owner={ownerId ?? "none"} disabled={pending} className={cn(ownerRow, "transition-colors duration-120 ease-standard hover:bg-page disabled:opacity-60")}>
        {who}
        <ChevronDown aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" />
      </MenuTrigger>
      <MenuContent aria-label="Give this request to" className="max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] w-[min(320px,calc(100vw-24px))] overflow-y-auto">
        {ownerId !== me ? (
          <>
            <MenuItem onSelect={() => save(me)}>
              <Hand aria-hidden /> Take it
            </MenuItem>
            <MenuSeparator />
          </>
        ) : null}
        {team
          .filter((t) => t.id !== me)
          .map((t) => (
            <MenuItem key={t.id} disabled={t.id === ownerId} onSelect={() => save(t.id)}>
              <Avatar name={t.name} size={32} />
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              {t.id === ownerId ? <Check aria-label="owner now" /> : null}
            </MenuItem>
          ))}
        {ownerId ? (
          <>
            <MenuSeparator />
            <MenuItem onSelect={() => save(null)}>
              <UserRound aria-hidden /> Nobody
            </MenuItem>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}

export type StaffNote = { id: number; kind: string; body: string; createdAt: string; when: string; author: string; mine: boolean };

/** The team's private notes on a request, and the history of its owners. Newest first. */
export function StaffNotes({ quoteId, notes, canEdit, canDeleteAny }: { quoteId: number; notes: StaffNote[]; canEdit: boolean; canDeleteAny: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <div data-staff-notes>
      {canEdit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const body = text.trim();
            if (!body) return;
            startTransition(async () => {
              const res = await keepPage(addQuoteStaffNote)(quoteId, body);
              if (!res.ok) {
                notify.error("The note was not saved", { description: res.error });
                return;
              }
              setText("");
              router.refresh();
            });
          }}
        >
          <label htmlFor="quote-staff-note" className="mb-2 block font-ui text-[15px] font-semibold text-ink">
            Add a private note
          </label>
          <Textarea id="quote-staff-note" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={4000} placeholder="A phone call, what the client said, what to check" />
          <p className="mt-2 text-[15px] text-muted">Only the team sees these notes.</p>
          <Button type="submit" variant="secondary" loading={pending} disabled={!text.trim()} className="mt-3">
            Save note
          </Button>
        </form>
      ) : null}
      {notes.length ? (
        <ol className={canEdit ? "mt-6 space-y-4 border-t border-line pt-5" : "space-y-4"} aria-label="Private notes and owner history">
          {notes.map((n) =>
            n.kind === "owner" ? (
              <li key={n.id} data-note-kind="owner" className="text-[15px] text-muted">
                {n.body} <time dateTime={n.createdAt}>{n.when}</time>
              </li>
            ) : (
              <li key={n.id} data-note-kind="note" className="rounded-md bg-sunken p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[15px] text-muted">
                    <span className="font-semibold text-ink">{n.mine ? "You" : n.author}</span> · <time dateTime={n.createdAt}>{n.when}</time>
                  </p>
                  {canEdit && (n.mine || canDeleteAny) ? (
                    <Confirm
                      trigger={
                        <button
                          type="button"
                          className="-my-2 -mr-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-pill px-3 font-ui text-[15px] font-semibold text-body transition-colors duration-120 hover:text-danger"
                        >
                          <Trash2 aria-hidden className="size-4 stroke-[2]" /> Delete<span className="sr-only"> this note</span>
                        </button>
                      }
                      title="Delete this note?"
                      body="It cannot be brought back."
                      confirmLabel="Delete note"
                      cancelLabel="Keep it"
                      destructive
                      onConfirm={async () => {
                        const res = await keepPage(deleteQuoteStaffNote)(quoteId, n.id);
                        if (!res.ok) notify.error("The note was not deleted", { description: res.error });
                        else router.refresh();
                      }}
                    />
                  ) : null}
                </div>
                <p className="mt-1 text-[16px] leading-relaxed break-words whitespace-pre-line text-ink">{n.body}</p>
              </li>
            ),
          )}
        </ol>
      ) : (
        <p className={canEdit ? "mt-5 text-[15px] text-muted" : "text-[15px] text-muted"}>No notes yet.</p>
      )}
    </div>
  );
}

/** "Owner" above the list of requests: everyone, mine, nobody yet, or one person. Keeps the view and the search. */
export function OwnerFilter({ value, team }: { value: string; team: TeamMember[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <div className="flex items-center gap-3">
      <label htmlFor="quotes-owner" className="font-ui text-[15px] font-semibold whitespace-nowrap text-ink">
        Owner
      </label>
      <div className="w-full sm:w-[240px]">
        <NativeSelect
          id="quotes-owner"
          value={value}
          onChange={(e) => {
            const next = new URLSearchParams(params.toString());
            if (e.target.value) next.set("owner", e.target.value);
            else next.delete("owner");
            next.delete("page");
            // Always the list, also when this was its last filter.
            next.set("view", "list");
            router.push(`${pathname}?${next}`);
          }}
        >
          <option value="">Everyone</option>
          <option value="me">Mine</option>
          <option value="mine">Mine, and nobody yet</option>
          <option value="none">Nobody yet</option>
          {team.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  );
}

const HOURS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

/** The switch and the hour of the morning email. */
export function DigestSettingsForm({ enabled, hour, canEdit }: { enabled: boolean; hour: number; canEdit: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [at, setAt] = useState(hour);
  const [pending, startTransition] = useTransition();
  const hours = HOURS.includes(hour) ? HOURS : [...HOURS, hour].sort((a, b) => a - b);
  const save = (nextOn: boolean, nextAt: number) =>
    startTransition(async () => {
      const res = await keepPage(saveDigestSettings)(nextOn, nextAt);
      if (!res.ok) {
        notify.error("Not saved", { description: res.error });
        setOn(enabled);
        setAt(hour);
        return;
      }
      notify.success(nextOn ? `Saved. The email leaves on working days from ${hourLabel(nextAt)}, Costa Rica time.` : "Switched off. No daily email is sent until you switch it on again.");
      router.refresh();
    });
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p id="digest-switch-label" className="font-ui text-[16px] font-semibold text-ink">
            Send the daily email
          </p>
          <p className="mt-1 text-[15px] text-body">Monday to Friday. Switch it off for a holiday and on again afterwards.</p>
        </div>
        <Switch
          aria-labelledby="digest-switch-label"
          checked={on}
          disabled={!canEdit || pending}
          onCheckedChange={(v) => {
            setOn(v);
            save(v, at);
          }}
        />
      </div>
      <Field label="From what time, in Costa Rica" htmlFor="digest-hour" hint="It leaves at the first check after this time; checks run every 15 minutes.">
        <NativeSelect
          id="digest-hour"
          value={at}
          disabled={!canEdit || pending}
          onChange={(e) => {
            const v = Number(e.target.value);
            setAt(v);
            save(on, v);
          }}
        >
          {hours.map((h) => (
            <option key={h} value={h}>
              {hourLabel(h)}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </div>
  );
}

/** How long what the team sends to an advisor can be undone. */
export function HoldMinutesForm({ minutes, canEdit }: { minutes: number; canEdit: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(minutes);
  const [pending, startTransition] = useTransition();
  return (
    <Field label="Time to undo" htmlFor="hold-minutes" hint="Each new thing on the same request starts the time again, up to 15 minutes in all. Everything then leaves as one email.">
      <NativeSelect
        id="hold-minutes"
        value={value}
        disabled={!canEdit || pending}
        onChange={(e) => {
          const next = Number(e.target.value);
          setValue(next);
          startTransition(async () => {
            const res = await keepPage(saveHoldMinutes)(next);
            if (!res.ok) {
              notify.error("Not saved", { description: res.error });
              setValue(minutes);
              return;
            }
            notify.success(next ? `Saved. The advisor is told ${next} minute${next === 1 ? "" : "s"} after the team sends something.` : "Saved. What the team sends leaves at once and cannot be undone.");
            router.refresh();
          });
        }}
      >
        {Array.from({ length: 16 }, (_, m) => (
          <option key={m} value={m}>
            {m === 0 ? "None: send at once" : `${m} minute${m === 1 ? "" : "s"}`}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
}

export function DigestTestButton({ email }: { email: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await keepPage(sendDigestTestToMe)();
          if (!res.ok) notify.error("The test was not sent", { description: res.error });
          else notify.success(`Sent to ${res.data?.email ?? email}. Only you get this one.`);
        })
      }
    >
      <Send aria-hidden /> Send it now to me
    </Button>
  );
}

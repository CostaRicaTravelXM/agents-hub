"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { History, MessageSquareText, Pencil, Send } from "lucide-react";
import { postQuoteMessage } from "@/app/actions/quotes";
import { onInsert } from "@/lib/supabase/live";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { FullEmail, QuoteFiles, type QuoteFile } from "@/components/quotes/email-parts";
import { SendButtons } from "@/components/quotes/send-buttons";
import { costaRicaWhen, heldArgs, type Held } from "@/lib/hub/quote-held";
import { fillReply, type SavedReply } from "@/lib/hub/saved-replies";
import { draftKey, useDraft, writeDraft } from "@/lib/use-draft";
import { cn } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";

export type ThreadMessage = { id: number; kind: string; body: string; from_staff: boolean; created_at: string; sender: { full_name: string | null } | null; via_email?: boolean; sender_name?: string | null; inbound_id?: number | null; files?: QuoteFile[] };

const never = () => () => {};
/** The longest message, the same as postQuoteMessage() takes. */
const MAX_LENGTH = 4000;

/**
 * When a message was written, in the reader's own time zone. The server does
 * not know that zone, so it writes the day only (in UTC), and the browser does
 * the same until it has taken the page over; then it shows the local day and
 * time. Server and browser always start from the same text.
 */
function Stamp({ iso }: { iso: string }) {
  const local = useSyncExternalStore(never, () => true, () => false);
  const d = new Date(iso);
  return (
    <time dateTime={iso}>
      {local
        ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}
    </time>
  );
}

/**
 * The conversation on a request. `side` is who is reading: their own messages
 * sit on the right. New messages from the other side appear without a reload.
 * `staff`: for the team, whose half-written reply is kept in the browser, whose
 * replies wait a few minutes (`held`, marked "Not sent yet"), and who sees the
 * lines the system wrote only on "Show history". `replies` are the team's saved
 * ones, filled in with `names` when one is used.
 */
export function QuoteThread({ quoteId, messages, side, advisorName, canWrite = true, restoreDraft = false, staff }: { quoteId: number; messages: ThreadMessage[]; side: "advisor" | "staff"; advisorName: string; canWrite?: boolean; restoreDraft?: boolean; staff?: { userId: string; held: Held[]; replies: SavedReply[]; names: { firstName: string | null; tripName: string } } }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const draftId = staff ? draftKey("reply", staff.userId, quoteId) : "";
  const draft = useDraft<string>(draftId);
  const text = staff ? (draft ?? "") : typed;
  const setText = (v: string) => (staff ? writeDraft(draftId, v || null) : setTyped(v));
  const [history, setHistory] = useState(false);
  const [pending, startTransition] = useTransition();
  const end = useRef<HTMLLIElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  /** After what is already typed, never over it. */
  const use = (reply: SavedReply) => {
    const next = [text.trimEnd(), fillReply(reply.body, staff!.names)].filter(Boolean).join("\n\n");
    if (next.length > MAX_LENGTH) return void notify.error("The reply does not fit", { description: "The message would be too long. Shorten what is written first." });
    setText(next);
  };

  // A reply typed on the page behind an email link is kept in this browser tab.
  // It is put back here only when sending it did not go through; otherwise it is cleared.
  useEffect(() => {
    if (side !== "advisor") return;
    try {
      const key = `hub-quote-draft-${quoteId}`;
      const kept = window.sessionStorage.getItem(key);
      window.sessionStorage.removeItem(key);
      if (kept && restoreDraft) requestAnimationFrame(() => setTyped(kept));
    } catch {}
  }, [quoteId, side, restoreDraft]);

  useEffect(() => onInsert("hub_quote_messages", `quote_id=eq.${quoteId}`, () => router.refresh()), [quoteId, router]);

  const send = (sendAt?: string) => {
    const body = text.trim();
    if (!body) return;
    startTransition(async () => {
      const res = await keepPage(postQuoteMessage)(quoteId, body, sendAt);
      if (!res.ok) {
        notify.error("Your message was not sent", { description: res.error });
        return;
      }
      setText("");
      if (sendAt) notify.success(`Planned for ${costaRicaWhen(sendAt)}, Costa Rica time.`);
      router.refresh();
      end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  };

  const events = staff ? messages.filter((m) => m.kind === "event").length : 0;
  const shown = events && !history ? messages.filter((m) => m.kind !== "event") : messages;
  const waiting = staff?.held.filter((h) => h.kind === "message") ?? [];
  return (
    <div>
      {events ? (
        <button type="button" aria-expanded={history} onClick={() => setHistory(!history)} className="-mt-2 mb-3 inline-flex min-h-11 items-center gap-2 font-ui text-[15px] font-semibold text-link hover:text-link-hover">
          <History aria-hidden className="size-5 stroke-[1.75]" /> {history ? "Hide history" : `Show history (${events})`}
        </button>
      ) : null}
      {staff && !shown.length && !waiting.length ? <p className="text-[16px] text-muted">No messages yet.</p> : null}
      <ol className="space-y-4" aria-label="Conversation">
        {shown.map((m) => {
          if (m.kind === "event") {
            return (
              <li key={m.id} className="text-center text-[14px] text-muted">
                {m.body} <Stamp iso={m.created_at} />
              </li>
            );
          }
          const mine = side === "staff" ? m.from_staff : !m.from_staff && !m.sender_name;
          const who = m.from_staff ? (side === "staff" ? m.sender?.full_name || "TravelXM" : "TravelXM") : m.sender_name || (side === "advisor" ? "You" : advisorName);
          return (
            <li key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
              <p className="mb-1 px-1 text-[14px] text-muted">
                <span className="font-semibold text-ink">{who}</span> · <Stamp iso={m.created_at} />{m.via_email ? " · sent by email" : ""}
              </p>
              <p className={cn("max-w-[min(100%,60ch)] rounded-lg px-4 py-3 text-[16px] leading-relaxed break-words whitespace-pre-line", mine ? "bg-ink text-white" : "bg-sunken text-ink")}>{m.body}</p>
              {m.files?.length ? <QuoteFiles files={m.files} className="mt-2 max-w-[min(100%,60ch)]" /> : null}
              {staff && m.inbound_id ? <FullEmail emailId={m.inbound_id} /> : null}
            </li>
          );
        })}
        {waiting.map((h) => (
          <li key={`held-${h.id}`} data-held-message className="flex flex-col items-end">
            <p className="mb-1 px-1 text-[15px] font-semibold text-ink">{h.scheduled ? `Planned for ${costaRicaWhen(h.release_at)}` : "Not sent yet"}</p>
            <p className="max-w-[min(100%,60ch)] rounded-lg border border-dashed border-ink bg-card px-4 py-3 text-[16px] leading-relaxed break-words whitespace-pre-line text-ink">{heldArgs(h).body}</p>
          </li>
        ))}
        <li ref={end} aria-hidden />
      </ol>

      {canWrite ? (
        <form
          className="mt-6"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4">
            <label htmlFor="quote-message" className="font-ui text-[15px] font-semibold text-ink">
              {side === "staff" ? `Reply to ${advisorName}` : "Write to TravelXM"}
            </label>
            {staff ? (
              <Menu modal={false}>
                <MenuTrigger className="-mx-3 inline-flex min-h-11 items-center gap-2 rounded-pill px-3 font-ui text-[15px] font-semibold text-ink transition-colors duration-120 ease-standard hover:bg-sunken">
                  <MessageSquareText aria-hidden className="size-5 stroke-[1.75]" /> Saved replies
                </MenuTrigger>
                <MenuContent
                  aria-label="Saved replies"
                  className="max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] w-[min(380px,calc(100vw-24px))] overflow-y-auto"
                  onCloseAutoFocus={(e) => {
                    // On to the text, at its end: the next thing is to read it and send it.
                    e.preventDefault();
                    box.current?.focus();
                    box.current?.setSelectionRange(MAX_LENGTH, MAX_LENGTH);
                  }}
                >
                  {staff.replies.map((r) => (
                    <MenuItem key={r.id} onSelect={() => use(r)} className="h-auto min-h-14 flex-col items-start justify-center gap-0.5 py-2">
                      <span className="w-full truncate font-ui font-semibold">{r.title}</span>
                      <span className="w-full truncate text-muted">{fillReply(r.body, staff.names)}</span>
                    </MenuItem>
                  ))}
                  {staff.replies.length ? <MenuSeparator /> : <p className="px-3 py-2 text-[15px] text-muted">No saved replies yet.</p>}
                  <MenuItem asChild>
                    <Link href="/admin/quotes/saved-replies">
                      <Pencil aria-hidden /> {staff.replies.length ? "Edit saved replies" : "Write the first one"}
                    </Link>
                  </MenuItem>
                </MenuContent>
              </Menu>
            ) : null}
          </div>
          <Textarea ref={box} id="quote-message" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={MAX_LENGTH} placeholder="Write your message" />
          {staff ? (
            <div className="mt-3">
              <SendButtons variant="ink" pending={pending} disabled={!text.trim()} onLater={send} />
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[15px] text-muted">Our team is told at once and answers here.</p>
              <Button type="submit" loading={pending} disabled={!text.trim()}>
                <Send aria-hidden /> Send
              </Button>
            </div>
          )}
        </form>
      ) : null}
    </div>
  );
}

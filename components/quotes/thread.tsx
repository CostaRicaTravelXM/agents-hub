"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { postQuoteMessage } from "@/app/actions/quotes";
import { onInsert } from "@/lib/supabase/live";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

export type ThreadMessage = { id: number; kind: string; body: string; from_staff: boolean; created_at: string; sender: { full_name: string | null } | null };

const stamp = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * The conversation on a request. `side` is who is reading: their own messages
 * sit on the right. New messages from the other side appear without a reload.
 */
export function QuoteThread({ quoteId, messages, side, advisorName, canWrite = true }: { quoteId: number; messages: ThreadMessage[]; side: "advisor" | "staff"; advisorName: string; canWrite?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const end = useRef<HTMLLIElement>(null);

  useEffect(() => onInsert("hub_quote_messages", `quote_id=eq.${quoteId}`, () => router.refresh()), [quoteId, router]);

  const send = () => {
    const body = text.trim();
    if (!body) return;
    startTransition(async () => {
      const res = await postQuoteMessage(quoteId, body);
      if (!res.ok) {
        notify.error("Your message was not sent", { description: res.error });
        return;
      }
      setText("");
      router.refresh();
      end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  };

  return (
    <div>
      <ol className="space-y-4" aria-label="Conversation">
        {messages.map((m) => {
          if (m.kind === "event") {
            return (
              <li key={m.id} className="text-center text-[14px] text-muted">
                {m.body} <time dateTime={m.created_at}>{stamp(m.created_at)}</time>
              </li>
            );
          }
          const mine = side === "staff" ? m.from_staff : !m.from_staff;
          const who = m.from_staff ? (side === "staff" ? m.sender?.full_name || "TravelXM" : "TravelXM") : side === "advisor" ? "You" : advisorName;
          return (
            <li key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
              <p className="mb-1 px-1 text-[14px] text-muted">
                <span className="font-semibold text-ink">{who}</span> · <time dateTime={m.created_at}>{stamp(m.created_at)}</time>
              </p>
              <p className={cn("max-w-[min(100%,60ch)] rounded-lg px-4 py-3 text-[16px] leading-relaxed break-words whitespace-pre-line", mine ? "bg-ink text-white" : "bg-sunken text-ink")}>{m.body}</p>
            </li>
          );
        })}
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
          <label htmlFor="quote-message" className="mb-2 block font-ui text-[15px] font-semibold text-ink">
            {side === "staff" ? `Reply to ${advisorName}` : "Write to TravelXM"}
          </label>
          <Textarea id="quote-message" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={4000} placeholder="Write your message" />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[14px] text-muted">{side === "staff" ? "The advisor sees it here and gets it by email." : "Our team is told at once and answers here."}</p>
            <Button type="submit" loading={pending} disabled={!text.trim()}>
              <Send aria-hidden /> Send
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

import "server-only";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createServiceClient, type createClient } from "@/lib/supabase/server";
import type { Result } from "@/lib/actions";
import type { Json } from "@/lib/database.types";
import type { QuoteToSend } from "@/lib/hub/quote-draft";
import type { Held } from "@/lib/hub/quote-held";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { optionsSchema } from "@/lib/hub/quote-options";
import { proposalSchema } from "@/lib/hub/quote-request";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { objectSize } from "@/lib/storage";

/**
 * What the team does on a request waits a few minutes before the advisor is
 * told (supabase/migrations/20261225000010_hub_quote_hold.sql). Until it leaves
 * nothing has happened, so nothing here touches Zoho or the emails: that
 * follows once an action is released.
 */

export type HeldKind = "message" | "proposal" | "options" | "status" | "valid_until" | "after" | "close" | "reopen";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * Puts one action on hold. `sendAt`: leave at that moment (ISO) instead of after
 * the usual wait. With the wait switched off it has left already, and Zoho and
 * the emails follow. For server actions: throws what the database refuses.
 */
export async function holdQuoteAction(supabase: Client, id: number, kind: HeldKind, args: Record<string, unknown>, sendAt?: string | null): Promise<Result> {
  const at = z.string().datetime({ offset: true, message: "Choose a date and time" }).nullish().parse(sendAt);
  const { data, error } = await supabase.rpc("hub_quote_hold", { p_quote: id, p_kind: kind, p_args: args as Json, ...(at ? { p_send_at: at } : {}) });
  if (error) throw error;
  if (data.state === "released") after(() => afterQuoteChange(id));
  for (const path of [`/quotes/${id}`, `/admin/quotes/${id}`, "/quotes", "/admin/quotes"]) revalidatePath(path);
  return { ok: true };
}

/** A PDF must really be in storage: its size is read there, not taken from the browser. */
async function stored(doc: { url: string | null; file: { key: string; name: string } | null }) {
  if (!doc.file) return { url: doc.url };
  const size = await objectSize("private", doc.file.key);
  if (size === null) throw new Error("The PDF did not finish uploading. Upload it again.");
  return { file_path: doc.file.key, file_name: doc.file.name, file_size: size };
}

/** A quote as the form sends it, checked, as the content of the action to put on hold. Throws what is wrong with it. */
export async function quoteArgs(quote: QuoteToSend): Promise<{ kind: QuoteToSend["kind"]; args: Record<string, unknown> }> {
  if (quote.kind === "proposal") {
    const { total_price, valid_until, note, ...doc } = proposalSchema.parse(quote.input);
    return { kind: "proposal", args: { ...(await stored({ url: doc.url ?? null, file: doc.file ?? null })), total_price, valid_until, note } };
  }
  const v = optionsSchema.parse(quote.input);
  const shared = v.shared ? await stored(v.shared) : null;
  const options = await Promise.all(v.options.map(async ({ name, total_price, note, ...doc }) => ({ name, total_price, note, ...(shared ? {} : await stored(doc)) })));
  return { kind: "options", args: { options, shared, valid_until: v.valid_until, note: v.note } };
}

/** What waits on one request, oldest first. Row level security keeps it to the team. */
export async function listHeld(supabase: Client, quoteId: number): Promise<Held[]> {
  const { data } = await supabase.from("hub_quote_held").select("*").eq("quote_id", quoteId).eq("state", "held").order("id");
  return data ?? [];
}

/** What could not be sent in the last three days, and what was sent since, oldest first (openFailures() says which still matter). */
export async function listRecentHeld(supabase: Client, quoteId: number): Promise<Held[]> {
  const { data } = await supabase.from("hub_quote_held").select("*").eq("quote_id", quoteId).neq("state", "undone").or(`state.eq.held,done_at.gte.${new Date(Date.now() - 3 * 86_400_000).toISOString()}`).order("id");
  return data ?? [];
}

/** Lets everything leave whose wait is over, then tells Zoho and sends the emails. Never throws. */
export async function releaseDueQuotes(): Promise<number> {
  try {
    const { data, error } = await createServiceClient().rpc("hub_quote_release_due", {});
    if (error) throw error;
    for (const id of data ?? []) await afterQuoteChange(id);
    // Emails that waited for their Booking number, or for another try.
    await flushOutbox({ kind: "quote" });
    return data?.length ?? 0;
  } catch (e) {
    console.error("releaseDueQuotes", e instanceof Error ? e.message : e);
    return 0;
  }
}

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { QuoteAfter } from "@/lib/hub/quote-after";
import type { QuoteOption } from "@/lib/hub/quote-options";

export type QuoteExtras = {
  /** The options of every version of the request, in the order the team gave them. Empty for a single quote. */
  options: QuoteOption[];
  /** Deposit, balance and booking number, once the team has recorded any of them. */
  after: QuoteAfter | null;
};

/**
 * What a request page shows next to the thread: the options of its quote
 * versions and the "after you accept" details. Read with the caller's client,
 * so row level security decides (the page behind an email link passes the
 * service client, after checking the link).
 */
export async function getQuoteExtras(supabase: SupabaseClient<Database>, quoteId: number, proposalIds: number[]): Promise<QuoteExtras> {
  const [{ data: options }, { data: after }] = await Promise.all([
    proposalIds.length
      ? supabase.from("hub_quote_proposal_options").select("id, proposal_id, position, name, total_price, url, file_path, file_name, note").in("proposal_id", proposalIds).order("position")
      : Promise.resolve({ data: [] as QuoteOption[] }),
    supabase.from("hub_quote_after").select("deposit_amount, deposit_due, deposit_received_on, balance_amount, balance_due, balance_received_on, booking_number, note").eq("quote_id", quoteId).maybeSingle(),
  ]);
  return { options: options ?? [], after: after ?? null };
}

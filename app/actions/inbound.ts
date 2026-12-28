"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { fail, permClient, type Result } from "@/lib/actions";
import { copyFilesOf } from "@/lib/hub/inbound";
import { afterQuoteChange } from "@/lib/hub/quote-sync";
import { listQuotesForStaff, quoteRef } from "@/lib/hub/quotes";
import { searchTerm } from "@/components/ui/pagination";

/** Admin → Quotes → Emails to assign. The database checks the role again, and that nobody took the email first. */

const id = z.coerce.number().int().positive();

function refresh() {
  revalidatePath("/admin/quotes/emails");
  revalidatePath("/admin/quotes");
}

export type RequestChoice = { id: number; ref: string; title: string; advisor: string };

/** Requests to choose from: what was typed, or the newest ones. */
export async function findRequests(raw: string): Promise<Result<RequestChoice[]>> {
  try {
    await permClient("quotes", "update");
    const { rows } = await listQuotesForStaff({ filter: "all", q: searchTerm(String(raw ?? "").replace(/^\s*(request\s*)?#\s*/i, "")), from: 0, to: 7 });
    return { ok: true, data: rows.map((r) => ({ id: r.id!, ref: quoteRef({ id: r.id!, zoho_deal_number: r.zoho_deal_number }), title: r.title ?? "", advisor: r.advisor_name || r.advisor_email || "" })) };
  } catch (e) {
    return fail(e);
  }
}

/** "message": the conversation, where the advisor reads it. "note": a private note, because the sender is not on the request. */
export async function assignEmail(emailId: number, quoteId: number): Promise<Result<"message" | "note">> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const [email, quote] = [id.parse(emailId), id.parse(quoteId)];
    const { data, error } = await supabase.rpc("hub_inbound_place", { p_email: email, p_quote: quote });
    if (error) throw error;
    after(async () => {
      await copyFilesOf(email);
      await afterQuoteChange(quote);
    });
    refresh();
    revalidatePath(`/admin/quotes/${quote}`);
    revalidatePath(`/quotes/${quote}`);
    return { ok: true, data: data === "message" ? "message" : "note" };
  } catch (e) {
    return fail(e);
  }
}

/** "Not about a request", or its Undo. The email stays in the mailbox either way. */
export async function dismissEmail(emailId: number, undo = false): Promise<Result> {
  try {
    const { supabase } = await permClient("quotes", "update");
    const { error } = await supabase.rpc("hub_inbound_dismiss", { p_email: id.parse(emailId), p_undo: Boolean(undo) });
    if (error) throw error;
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The whole email behind a message, with the older ones quoted under it. Team only: row level security keeps it there. */
export async function readFullEmail(emailId: number): Promise<Result<{ subject: string; text: string }>> {
  try {
    const { supabase } = await permClient("quotes", "read");
    const { data, error } = await supabase.from("hub_inbound_emails").select("subject, full_text").eq("id", id.parse(emailId)).maybeSingle();
    if (error) throw error;
    if (!data) return { ok: false, error: "This email is no longer kept here. Look for it in the mailbox." };
    return { ok: true, data: { subject: data.subject, text: data.full_text || "This email has no text." } };
  } catch (e) {
    return fail(e);
  }
}

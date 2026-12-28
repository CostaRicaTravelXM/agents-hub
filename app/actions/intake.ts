"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { after } from "next/server";
import { getViewer, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { flushOutbox } from "@/lib/hub/email-outbox";
import { isSoldAnswer } from "@/lib/hub/intake";
import { alertClientNow } from "@/lib/hub/intake-server";
import { safeNext } from "@/lib/utils";
import type { FormState } from "@/app/actions/auth";

/**
 * The two short questions: "Have you sold Costa Rica before?" and "Do you have
 * a client interested in Costa Rica right now?". Both are required.
 *
 * Used by the screen a new advisor meets once after signing up (/welcome) and
 * by the optional card on the Profile page of an account that existed before.
 * With a client now, the quotes desk is told once, and the advisor is shown the
 * way to request a quote; otherwise they go on to the page they asked for.
 */
export async function answerFirstQuestions(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const sold = formData.get("sold_costa_rica");
  const client = formData.get("has_client_now");
  const fieldErrors: Record<string, string> = {};
  if (!isSoldAnswer(sold)) fieldErrors.sold_costa_rica = "Choose one of the three answers";
  if (client !== "yes" && client !== "no") fieldErrors.has_client_now = "Choose Yes or Not yet";
  if (Object.keys(fieldErrors).length) return { fieldErrors, error: "Please answer both questions." };

  const hasClient = client === "yes";
  const supabase = await createClient();
  const { error } = await supabase
    .from("hub_advisor_intake")
    .upsert({ user_id: viewer.id, sold_costa_rica: String(sold), has_client_now: hasClient }, { onConflict: "user_id" });
  if (error) return { error: "We could not save your answers. Please try again." };

  const next = safeNext(String(formData.get("next") ?? ""));
  if (hasClient && !isStaff(viewer.profile)) {
    // Queued now, so it is not lost if the advisor closes the tab; sent right after this answer.
    await alertClientNow(viewer);
    after(() => flushOutbox({ kind: "quote" }));
    redirect(`/welcome?step=client&next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

/** Profile page: an advisor who was never stopped for the two questions closes the card that offers them. */
export async function dismissQuestionsCard(): Promise<void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const supabase = await createClient();
  await supabase.from("hub_advisor_intake").upsert({ user_id: viewer.id, questions_dismissed_at: new Date().toISOString() }, { onConflict: "user_id" });
  refresh();
}

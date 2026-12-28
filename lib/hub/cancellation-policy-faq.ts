import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { pickCancellationPolicy, type CancellationPolicy } from "@/lib/hub/cancellation-policy";

/** The cancellation policy for this request, read from the published FAQ, or null. Never throws. */
export const getCancellationPolicy = cache(async (): Promise<CancellationPolicy | null> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("hub_faqs")
      .select("id, question, answer, sort_order, created_at, category:hub_faq_categories!inner(sort_order)")
      .eq("status", "published")
      .ilike("question", "%cancellation policy%")
      .limit(50);
    if (error || !data) return null;
    // The order advisors read them in: by category, then by place within it.
    const ordered = [...data].sort((a, b) => a.category.sort_order - b.category.sort_order || a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
    return pickCancellationPolicy(ordered);
  } catch {
    return null;
  }
});

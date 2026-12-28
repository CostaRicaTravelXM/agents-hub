import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { commissionLine, pickCommissionFaq, type CommissionFaq, type CommissionLine } from "@/lib/hub/commission";

/** The published FAQ the commission sentence quotes, or null. Never throws. */
export const getCommissionFaq = cache(async (): Promise<CommissionFaq | null> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("hub_faqs")
      .select("id, question, answer, sort_order, created_at, category:hub_faq_categories!inner(sort_order)")
      .eq("status", "published")
      .ilike("question", "%commission%")
      .limit(50);
    if (error || !data) return null;
    // The order advisors read them in: by category, then by place within it.
    const ordered = [...data].sort((a, b) => a.category.sort_order - b.category.sort_order || a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
    return pickCommissionFaq(ordered);
  } catch {
    return null;
  }
});

/** The commission sentence for this request, or null when there is nothing to show. Never throws. */
export const getCommissionLine = cache(async (): Promise<CommissionLine | null> => {
  return commissionLine(await getCommissionFaq());
});

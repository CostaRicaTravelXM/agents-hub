import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { FaqCategory, FaqItem } from "@/lib/hub/faqs";

/** Every category and every published question, for the advisor page. Drafts stay out even for the team. */
export const listFaqs = cache(async (): Promise<{ categories: FaqCategory[]; faqs: FaqItem[] }> => {
  const supabase = await createClient();
  const [categories, faqs] = await Promise.all([
    supabase.from("hub_faq_categories").select("id, slug, name, note, sort_order").order("sort_order").order("created_at"),
    supabase.from("hub_faqs").select("id, category_id, question, answer, sort_order, created_at").eq("status", "published").order("sort_order").order("created_at").limit(1000),
  ]);
  if (categories.error) throw categories.error;
  if (faqs.error) throw faqs.error;
  return { categories: categories.data, faqs: faqs.data };
});

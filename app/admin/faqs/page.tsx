import type { Metadata } from "next";
import Link from "next/link";
import { Eye, Plus, Tags } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { Can, ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { FaqAdminList, type FaqAdminRow } from "@/components/admin/faq-admin-list";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/surface";
import { Pagination, SearchBox, pageFrom, pageRange, searchTerm } from "@/components/ui/pagination";
import { sortByOrder } from "@/lib/hub/faqs";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "FAQs" };

export default async function AdminFaqsPage({ searchParams }: PageProps<"/admin/faqs">) {
  await requirePermission("faqs");
  const sp = await searchParams;
  const q = searchTerm(sp.q);
  const page = pageFrom(sp.page);
  const [from, to] = pageRange(page);
  const supabase = await createClient();

  const { data: categories } = await supabase.from("hub_faq_categories").select("id, slug, name, sort_order, created_at").order("sort_order").order("created_at");
  const cats = categories ?? [];
  const current = cats.find((c) => c.slug === (Array.isArray(sp.category) ? sp.category[0] : sp.category)) ?? null;

  // Categories in the team's order, then each category's questions in order: what advisors see.
  let query = supabase
    .from("hub_faqs")
    .select("id, question, status, category_id, hub_faq_categories!inner(name, sort_order)", { count: "exact" })
    .order("hub_faq_categories(sort_order)")
    .order("category_id")
    .order("sort_order")
    .order("created_at")
    .order("id");
  if (current) query = query.eq("category_id", current.id);
  if (q) query = query.or(`question.ilike.%${q}%,answer.ilike.%${q}%`);
  const [{ data: found, count, error }, { data: all }] = await Promise.all([
    query.range(from, to),
    // Every question's place, to know which one is first or last in its category.
    supabase.from("hub_faqs").select("id, category_id, sort_order, created_at").limit(5000),
  ]);
  if (error) throw error;

  const edge = new Map<string, { first: boolean; last: boolean }>();
  for (const c of cats) {
    const own = sortByOrder((all ?? []).filter((f) => f.category_id === c.id));
    own.forEach((f, i) => edge.set(f.id, { first: i === 0, last: i === own.length - 1 }));
  }
  const rows: FaqAdminRow[] = (found ?? []).map((f) => ({
    id: f.id,
    question: f.question,
    status: f.status,
    category: f.hub_faq_categories.name,
    first: edge.get(f.id)?.first ?? true,
    last: edge.get(f.id)?.last ?? true,
  }));
  const keep = { category: current?.slug, q: q || undefined };
  const tab = (slug: string | undefined, label: string) => {
    const active = (current?.slug ?? undefined) === slug;
    const params = new URLSearchParams();
    if (slug) params.set("category", slug);
    if (q) params.set("q", q);
    const s = params.toString();
    return (
      <Link
        key={slug ?? "all"}
        href={s ? `/admin/faqs?${s}` : "/admin/faqs"}
        aria-current={active ? "true" : undefined}
        className={cn("inline-flex h-11 items-center rounded-pill border px-4 font-ui text-[15px] font-semibold transition-colors duration-120", active ? "border-ink bg-ink text-white" : "border-control bg-card text-ink hover:border-ink hover:bg-sunken")}
      >
        {label}
      </Link>
    );
  };

  return (
    <>
      <AdminHeader
        title="FAQs"
        description="Questions and answers advisors read in the Hub and pass on to their clients. Only published questions are visible to them."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href="/faqs" target="_blank">
                <Eye aria-hidden /> View as agent
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/admin/faqs/categories">
                <Tags aria-hidden /> Categories
              </Link>
            </Button>
            <Can action="create">
              <Button asChild>
                <Link href={current ? `/admin/faqs/new?category=${current.slug}` : "/admin/faqs/new"}>
                  <Plus aria-hidden /> New question
                </Link>
              </Button>
            </Can>
          </>
        }
      />

      <div className="mb-5 space-y-3">
        <SearchBox action="/admin/faqs" value={q} label="Search questions and answers" placeholder="Search questions and answers" keep={{ category: current?.slug }} className="md:max-w-xl" />
        <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
          {tab(undefined, "All categories")}
          {cats.map((c) => tab(c.slug, c.name))}
        </div>
      </div>

      {rows.length ? (
        <ViewOnly>
          <FaqAdminList rows={rows} canReorder={!q} showCategory={!current} />
        </ViewOnly>
      ) : (
        <EmptyState
          title={q ? "No questions match" : current ? "No questions in this category yet" : "No questions yet"}
          body={q ? "Try another word, or clear the search." : "Add the first question and its answer."}
          action={
            q ? undefined : (
              <Can action="create">
                <Button asChild>
                  <Link href={current ? `/admin/faqs/new?category=${current.slug}` : "/admin/faqs/new"}>
                    <Plus aria-hidden /> New question
                  </Link>
                </Button>
              </Can>
            )
          }
        />
      )}
      <Pagination base="/admin/faqs" params={keep} page={page} total={count ?? 0} noun={["question", "questions"]} />
    </>
  );
}

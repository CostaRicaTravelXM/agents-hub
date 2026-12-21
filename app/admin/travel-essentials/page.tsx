import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Plus, ShoppingBag } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Can } from "@/components/admin/permissions";
import { RowLink } from "@/components/admin/row-link";
import { AdminHeader, Table, Td, TdMain, Th } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Pagination, SearchBox, pageFrom, pageRange, searchTerm } from "@/components/ui/pagination";
import { EmptyState, StatusDot } from "@/components/ui/surface";
import { LAYERS, LAYER_LABEL, parseGuide, productCount, type Layer } from "@/lib/hub/essentials";
import { mediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Travel Essentials" };

const tone = { published: "success", draft: "warning", archived: "muted" } as const;
const KINDS: { key: Layer | "all"; label: string }[] = [{ key: "all", label: "All" }, ...LAYERS.map((l) => ({ key: l, label: LAYER_LABEL[l] }))];

export default async function AdminTravelEssentialsPage({ searchParams }: PageProps<"/admin/travel-essentials">) {
  await requirePermission("travel_essentials");
  const sp = await searchParams;
  const q = searchTerm(sp.q);
  const kind = KINDS.find((k) => k.key === sp.kind)?.key ?? "all";
  const page = pageFrom(sp.page);
  const [from, to] = pageRange(page);

  const supabase = await createClient();
  let query = supabase.from("hub_essentials").select("id, slug, title, layer, description, image_key, guide, amazon_url, status, sort_order", { count: "exact" });
  if (kind !== "all") query = query.eq("layer", kind);
  if (q) query = query.or(`title.ilike.%${q}%,description.ilike.%${q}%,slug.ilike.%${q}%`);
  const { data, count } = await query.order("layer").order("sort_order").order("title").range(from, to);
  const rows = data ?? [];
  const total = count ?? 0;
  const params = { q: q || undefined, kind: kind === "all" ? undefined : kind };

  return (
    <>
      <div className="lg:pr-16">
        <AdminHeader
          title="Travel Essentials"
          description="Amazon packing-list collections. Advisors read each one as a guide, then share its link with a client or open it on Amazon. A collection without a link shows as “Coming soon”."
          actions={
            <Can action="create">
              <Button asChild>
                <Link href="/admin/travel-essentials/new">
                  <Plus aria-hidden /> New collection
                </Link>
              </Button>
            </Can>
          }
        />
      </div>

      <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <SearchBox action="/admin/travel-essentials" value={q} label="Search collections" placeholder="Title or description" keep={{ kind: params.kind }} className="xl:w-[480px]" />
        <nav aria-label="Kind of list" className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <Link
              key={k.key}
              href={`/admin/travel-essentials${k.key === "all" ? (q ? `?q=${encodeURIComponent(q)}` : "") : `?kind=${k.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}`}
              aria-current={k.key === kind ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-pill px-4 font-ui text-[15px] font-semibold transition-colors duration-120 ease-standard",
                k.key === kind ? "bg-ink text-white" : "bg-sunken text-ink hover:bg-control",
              )}
            >
              {k.label}
            </Link>
          ))}
        </nav>
      </div>

      {rows.length ? (
        <>
          <Table>
            <thead>
              <tr>
                <Th>Collection</Th>
                <Th>Kind</Th>
                <Th className="text-right">Order</Th>
                <Th className="text-right">Products</Th>
                <Th>Amazon link</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const cover = mediaUrl(r.image_key);
                const href = `/admin/travel-essentials/${r.id}`;
                return (
                  <RowLink key={r.id} href={href}>
                    <TdMain>
                      <Link href={href} title={r.title} className="group flex items-center gap-3">
                        <span className="relative block h-12 w-[76px] shrink-0 overflow-hidden rounded-md bg-sunken">{cover ? <Image src={cover} alt="" fill sizes="80px" className="object-cover" /> : null}</span>
                        <span className="min-w-0">
                          <span className="block truncate font-ui text-[15px] font-semibold text-ink group-hover:text-link">{r.title}</span>
                          {r.description ? <span className="block truncate text-[14px] text-muted">{r.description}</span> : null}
                        </span>
                      </Link>
                    </TdMain>
                    <Td className="whitespace-nowrap">{LAYER_LABEL[r.layer as Layer] ?? r.layer}</Td>
                    <Td className="text-right tabular-nums">{r.sort_order}</Td>
                    <Td className="text-right tabular-nums">{productCount(parseGuide(r.guide))}</Td>
                    <Td className="whitespace-nowrap">{r.amazon_url ? "Added" : <span className="text-muted">Not yet</span>}</Td>
                    <Td>
                      <span className="inline-flex items-center gap-2 font-ui text-[14px] font-semibold whitespace-nowrap text-body capitalize">
                        <StatusDot tone={tone[r.status]} /> {r.status}
                      </span>
                    </Td>
                  </RowLink>
                );
              })}
            </tbody>
          </Table>
          <Pagination base="/admin/travel-essentials" params={params} page={page} total={total} noun={["collection", "collections"]} />
        </>
      ) : (
        <EmptyState
          icon={<ShoppingBag aria-hidden />}
          title={q || kind !== "all" ? "No collection matches" : "No collections yet"}
          body={q || kind !== "all" ? "Try other words, or show all kinds." : "Create the first packing list."}
        />
      )}
    </>
  );
}

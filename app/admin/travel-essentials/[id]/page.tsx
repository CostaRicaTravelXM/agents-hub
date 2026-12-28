import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { deleteEssential } from "@/app/actions/travel-essentials";
import { MoreMenu } from "@/components/admin/editor";
import { ViewOnly } from "@/components/admin/permissions";
import { AdminHeader } from "@/components/admin/ui";
import { EssentialForm } from "@/components/admin/essential-form";
import { Button } from "@/components/ui/button";
import { STATUS_TONE, StatusDot } from "@/components/ui/surface";
import { LAYERS, parseGuide, type Layer } from "@/lib/hub/essentials";

export const metadata: Metadata = { title: "Edit collection" };

const asLayer = (v: string): Layer => ((LAYERS as readonly string[]).includes(v) ? (v as Layer) : "general");

export default async function EditEssentialPage({ params }: PageProps<"/admin/travel-essentials/[id]">) {
  await requirePermission("travel_essentials");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: item }, { data: all }] = await Promise.all([
    supabase.from("hub_essentials").select("*").eq("id", id).maybeSingle(),
    supabase.from("hub_essentials").select("id, slug, title, layer").order("layer").order("sort_order").order("title").limit(200),
  ]);
  if (!item) notFound();
  const others = (all ?? []).filter((o) => o.id !== item.id).map((o) => ({ slug: o.slug, title: o.title, layer: asLayer(o.layer) }));
  return (
    <>
      <AdminHeader
        back={{ href: "/admin/travel-essentials", label: "Travel Essentials" }}
        title={item.title}
        description={
          <span className="inline-flex items-center gap-2 capitalize">
            <StatusDot tone={STATUS_TONE[item.status]} /> {item.status}
            <span className="normal-case">· {item.amazon_url ? "Amazon link added" : "No Amazon link yet: advisors see “Coming soon”"}</span>
          </span>
        }
        actions={
          <>
            {item.status === "published" ? (
              <Button asChild variant="secondary">
                <Link href={`/travel-essentials/${item.slug}`} target="_blank">
                  <Eye aria-hidden /> View as agent
                </Link>
              </Button>
            ) : null}
            <MoreMenu
              remove={{
                run: deleteEssential.bind(null, item.id),
                label: "Delete this collection",
                title: `Delete “${item.title}”?`,
                body: "Advisors will no longer see it, and links to its page stop working. This cannot be undone.",
                after: "/admin/travel-essentials",
              }}
            />
          </>
        }
      />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <ViewOnly>
          <EssentialForm
            item={{
              id: item.id,
              slug: item.slug,
              title: item.title,
              layer: asLayer(item.layer),
              description: item.description,
              intro: item.intro,
              image_key: item.image_key,
              image_alt: item.image_alt,
              guide: parseGuide(item.guide),
              amazon_url: item.amazon_url,
              sort_order: item.sort_order,
              status: item.status,
              updated_at: item.updated_at,
            }}
            others={others}
          />
        </ViewOnly>
      </div>
    </>
  );
}

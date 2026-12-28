import type { Metadata } from "next";
import Link from "next/link";
import { BookMarked, Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { Can, ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { HubAdminList } from "@/components/admin/hub-admin-list";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Books" };

export default async function AdminBooksPage() {
  await requirePermission("books");
  const supabase = await createClient();
  const { data } = await supabase.from("hub_books").select("*").order("sort_order").order("created_at");
  const rows = (data ?? []).map((m) => ({
    id: m.id,
    href: `/admin/books/${m.id}`,
    title: m.title,
    subtitle: [m.author, m.page_count ? `${m.page_count} pages` : null].filter(Boolean).join(" · "),
    status: m.status,
    imageKey: m.cover_key,
    note: m.file_key && !m.page_count ? "PDF not read" : !m.file_key ? "No PDF" : null,
    portrait: true,
  }));
  return (
    <>
      <AdminHeader
        title="Books"
        description="Guides advisors read page by page in the Hub."
        actions={
          <Can action="create">
            <Button asChild>
              <Link href="/admin/books/new">
                <Plus aria-hidden /> New book
              </Link>
            </Button>
          </Can>
        }
      />
      <ViewOnly>
        <HubAdminList table="hub_books" rows={rows} newHref="/admin/books/new" newLabel="New book" emptyIcon={<BookMarked aria-hidden />} emptyTitle="No books yet" emptyBody="A book is a PDF advisors read page by page, without downloading it." />
      </ViewOnly>
      <Tour name="admin.books" />
    </>
  );
}

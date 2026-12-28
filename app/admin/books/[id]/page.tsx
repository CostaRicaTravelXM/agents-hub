import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { deleteBook } from "@/app/actions/hub-admin";
import { MoreMenu } from "@/components/admin/editor";
import { ViewOnly } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { BookForm } from "@/components/admin/book-form";
import { Button } from "@/components/ui/button";
import { STATUS_TONE, StatusDot } from "@/components/ui/surface";

export const metadata: Metadata = { title: "Edit book" };

export default async function EditBooksPage({ params }: PageProps<"/admin/books/[id]">) {
  await requirePermission("books");
  const { id } = await params;
  const supabase = await createClient();
  const { data: item } = await supabase.from("hub_books").select("*").eq("id", id).maybeSingle();
  if (!item) notFound();
  return (
    <>
      <AdminHeader
        back={{ href: "/admin/books", label: "Books" }}
        title={item.title}
        description={
          <span className="inline-flex items-center gap-2 capitalize">
            <StatusDot tone={STATUS_TONE[item.status]} /> {item.status}
          </span>
        }
        actions={
          <>
            {item.status === "published" ? (
              <Button asChild variant="secondary">
                <Link href={`/read/${item.slug}`} target="_blank">
                  <Eye aria-hidden /> View as agent
                </Link>
              </Button>
            ) : null}
            <MoreMenu remove={{ run: deleteBook.bind(null, item.id), label: "Delete this book", title: `Delete “${item.title}”?`, body: "Its PDF, its cover and the pictures of its pages are deleted too. They cannot be recovered.", after: "/admin/books" }} />
          </>
        }
      />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <ViewOnly>
          <BookForm item={item} />
        </ViewOnly>
      </div>
    </>
  );
}

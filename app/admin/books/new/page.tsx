import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { AdminHeader } from "@/components/admin/ui";
import { BookForm } from "@/components/admin/book-form";

export const metadata: Metadata = { title: "New book" };

export default async function NewBooksPage() {
  await requirePermission("books", "create");
  return (
    <>
      <AdminHeader back={{ href: "/admin/books", label: "Books" }} title="New book" description="It starts as a draft: advisors see it when you publish it." />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <BookForm />
      </div>
    </>
  );
}

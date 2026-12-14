import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { ReportForm } from "@/components/admin/report-form";

export const metadata: Metadata = { title: "New report" };

export default async function NewReportPage() {
  await requirePermission("reports", "create");
  const supabase = await createClient();
  const { data: categories } = await supabase.from("categories").select("id, name").order("sort_order").order("name");
  return (
    <>
      <AdminHeader back={{ href: "/admin/reports", label: "Reports" }} title="New report" description="Choose what it covers, how often it goes out and who gets it. You can preview it and send yourself a test once it is created." />
      <div className="max-w-3xl rounded-lg bg-card p-5 shadow-card md:p-8">
        <ReportForm categories={categories ?? []} />
      </div>
    </>
  );
}

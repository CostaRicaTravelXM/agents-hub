import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader } from "@/components/admin/ui";
import { CourseForm } from "@/components/admin/course-form";

export const metadata: Metadata = { title: "New course" };

export default async function NewCourse() {
  await requirePermission("courses", "create");
  const supabase = await createClient();
  const { data: categories } = await supabase.from("categories").select("id, name").order("sort_order");
  return (
    <>
      <AdminHeader
        back={{ href: "/admin/courses", label: "Courses" }}
        title="New course"
        description="It starts as a draft. Next you add its lessons, then you publish it in Access."
      />
      <div className="rounded-lg bg-card p-5 shadow-card md:p-8">
        <CourseForm categories={categories ?? []} />
      </div>
    </>
  );
}

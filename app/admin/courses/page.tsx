import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { GraduationCap, Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { Can } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { mediaUrl } from "@/lib/media";
import { ListEmpty } from "@/components/admin/list-empty";
import { AdminHeader, Table, Td, TdMain, Th } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { Button } from "@/components/ui/button";
import { Badge, STATUS_TONE, StatusDot } from "@/components/ui/surface";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Courses" };

export default async function AdminCourses() {
  await requirePermission("courses");
  const supabase = await createClient();
  const { data: courses } = await supabase
    .from("courses")
    .select("id, title, slug, status, visibility, cover_key, updated_at, category:categories(name), lessons(count), enrollments(count)")
    .order("sort_order");

  return (
    <>
      <AdminHeader
        title="Courses"
        description="The masterclasses advisors take in Learning."
        actions={
          <Can action="create">
            <Button asChild>
              <Link href="/admin/courses/new">
                <Plus aria-hidden /> New course
              </Link>
            </Button>
          </Can>
        }
      />
      {courses?.length ? (
        <Table>
          <thead>
            <tr>
              <Th>Course</Th>
              <Th>Status</Th>
              <Th>Who sees it</Th>
              <Th className="text-right">Advisors</Th>
              <Th>Updated</Th>
            </tr>
          </thead>
          <tbody>
            {courses.map((c) => {
              const cover = mediaUrl(c.cover_key);
              return (
                <tr key={c.id} className="transition-colors duration-120 hover:bg-page">
                  <TdMain>
                    <Link href={`/admin/courses/${c.id}`} title={c.title} className="group flex items-center gap-3">
                      <span className="relative block h-11 w-16 shrink-0 overflow-hidden rounded-md bg-sunken">
                        {cover ? <Image src={cover} alt="" fill sizes="64px" className="object-cover" /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink group-hover:text-link">{c.title}</span>
                        <span className="block text-[15px] text-muted">
                          {c.category?.name ?? "No category"} · {c.lessons[0]?.count === 1 ? "1 lesson" : `${c.lessons[0]?.count ?? 0} lessons`}
                        </span>
                      </span>
                    </Link>
                  </TdMain>
                  <Td>
                    <span className="inline-flex items-center gap-2 whitespace-nowrap capitalize">
                      <StatusDot tone={STATUS_TONE[c.status]} /> {c.status}
                    </span>
                  </Td>
                  <Td>{c.visibility === "groups" ? <Badge tone="warning">Groups</Badge> : <Badge tone="neutral">Everyone</Badge>}</Td>
                  <Td className="text-right tabular-nums">{c.enrollments[0]?.count ?? 0}</Td>
                  <Td className="whitespace-nowrap text-muted">{formatDate(c.updated_at)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      ) : (
        <ListEmpty
          icon={<GraduationCap aria-hidden />}
          title="No courses yet"
          body="A course is a set of short lessons, with a quiz and a certificate if you want."
          add={{ href: "/admin/courses/new", label: "New course" }}
        />
      )}
      <Tour name="admin.courses" />
    </>
  );
}

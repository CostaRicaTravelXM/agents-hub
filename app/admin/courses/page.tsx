import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { Can } from "@/components/admin/permissions";
import { createClient } from "@/lib/supabase/server";
import { mediaUrl } from "@/lib/media";
import { LEVEL_LABEL } from "@/lib/course";
import { AdminHeader, Table, Td, TdMain, Th } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, StatusDot } from "@/components/ui/surface";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Courses" };

const statusTone = { published: "success", draft: "warning", archived: "muted" } as const;

export default async function AdminCourses() {
  await requirePermission("courses");
  const supabase = await createClient();
  const { data: courses } = await supabase
    .from("courses")
    .select("id, title, slug, status, visibility, level, cover_key, updated_at, category:categories(name), modules(count), lessons(count), enrollments(count)")
    .order("sort_order");

  return (
    <>
      <AdminHeader
        title="Courses"
        description="Create learning paths, organise modules and lessons, and decide who can see each course."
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
              <Th>Access</Th>
              <Th className="text-right">Modules</Th>
              <Th className="text-right">Lessons</Th>
              <Th className="text-right">Enrolled</Th>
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
                        <span className="block truncate font-semibold text-ink group-hover:text-link">{c.title}</span>
                        <span className="block truncate text-[13px] text-muted">
                          {LEVEL_LABEL[c.level]} · {c.category?.name ?? "No category"}
                        </span>
                      </span>
                    </Link>
                  </TdMain>
                  <Td>
                    <span className="inline-flex items-center gap-2 whitespace-nowrap capitalize">
                      <StatusDot tone={statusTone[c.status]} /> {c.status}
                    </span>
                  </Td>
                  <Td>{c.visibility === "groups" ? <Badge tone="warning">Groups</Badge> : <Badge tone="neutral">Everyone</Badge>}</Td>
                  <Td className="text-right tabular-nums">{c.modules[0]?.count ?? 0}</Td>
                  <Td className="text-right tabular-nums">{c.lessons[0]?.count ?? 0}</Td>
                  <Td className="text-right tabular-nums">{c.enrollments[0]?.count ?? 0}</Td>
                  <Td className="whitespace-nowrap text-muted">{formatDate(c.updated_at)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      ) : (
        <EmptyState
          title="No courses yet"
          body="Start with a course, then add modules and lessons."
          action={
            <Can action="create">
              <Button asChild>
                <Link href="/admin/courses/new">Create the first course</Link>
              </Button>
            </Can>
          }
        />
      )}
    </>
  );
}

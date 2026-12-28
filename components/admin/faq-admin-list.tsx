"use client";

import { useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil } from "lucide-react";
import { moveFaq, setFaqPublished } from "@/app/actions/faqs-admin";
import { MoreMenu } from "@/components/admin/editor";
import { MenuItem } from "@/components/ui/overlay";
import { Badge, STATUS_TONE, StatusDot } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { useCan } from "@/components/admin/permissions";
import { keepPage } from "@/lib/keep-page";

export type FaqAdminRow = { id: string; question: string; status: "draft" | "published" | "archived"; category: string; first: boolean; last: boolean };

export const rowButton =
  "inline-flex h-11 items-center gap-1.5 rounded-pill border border-control bg-card px-3.5 font-ui text-[15px] font-semibold text-ink transition-colors duration-120 ease-standard hover:border-ink hover:bg-sunken disabled:opacity-[.42] disabled:hover:border-control disabled:hover:bg-card [&_svg]:size-4 [&_svg]:stroke-[2]";

function Row({ row, canReorder, showCategory }: { row: FaqAdminRow; canReorder: boolean; showCategory: boolean }) {
  const canEdit = useCan("update");
  const [pending, start] = useTransition();
  const run = (action: () => Promise<{ ok: boolean; error?: string }>, done?: string) =>
    start(async () => {
      const r = await keepPage(action)();
      if (!r.ok) return void notify.error("Not saved", { description: r.error });
      if (done) notify.success(done);
    });
  const live = row.status === "published";
  return (
    <li className="flex flex-col gap-3 rounded-lg bg-card p-4 shadow-card lg:flex-row lg:items-center lg:gap-4" aria-busy={pending || undefined}>
      <div className="min-w-0 flex-1">
        <Link href={`/admin/faqs/${row.id}`} className="font-ui text-[16px] font-semibold text-ink hover:text-link">
          {row.question}
        </Link>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 font-ui text-[15px] text-body">
          {showCategory ? <Badge className="min-h-6 px-2.5 text-[15px]">{row.category}</Badge> : null}
          <span className="inline-flex items-center gap-2 font-semibold capitalize">
            <StatusDot tone={STATUS_TONE[row.status]} /> {row.status}
          </span>
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {canEdit && !live ? (
          <button type="button" className={rowButton} disabled={pending} aria-label={`Publish: ${row.question}`} onClick={() => run(() => setFaqPublished(row.id, true), "Published")}>
            <Eye aria-hidden /> Publish
          </button>
        ) : null}
        <Link href={`/admin/faqs/${row.id}`} className={rowButton} aria-label={`${canEdit ? "Edit" : "Open"}: ${row.question}`}>
          <Pencil aria-hidden /> {canEdit ? "Edit" : "Open"}
        </Link>
        {canEdit && (canReorder || live) ? (
          <MoreMenu name={row.question}>
            {canReorder ? (
              <>
                <MenuItem disabled={pending || row.first} onSelect={() => run(() => moveFaq(row.id, "up"))}>
                  <ArrowUp aria-hidden /> Move up
                </MenuItem>
                <MenuItem disabled={pending || row.last} onSelect={() => run(() => moveFaq(row.id, "down"))}>
                  <ArrowDown aria-hidden /> Move down
                </MenuItem>
              </>
            ) : null}
            {live ? (
              <MenuItem disabled={pending} onSelect={() => run(() => setFaqPublished(row.id, false), "Hidden from advisors")}>
                <EyeOff aria-hidden /> Unpublish
              </MenuItem>
            ) : null}
          </MoreMenu>
        ) : null}
      </div>
    </li>
  );
}

/** One page of questions in Admin: reorder inside a category, publish or hide, open to edit. */
export function FaqAdminList({ rows, canReorder, showCategory }: { rows: FaqAdminRow[]; canReorder: boolean; showCategory: boolean }) {
  const canEdit = useCan("update");
  return (
    <div className="space-y-3">
      {canEdit ? (
        <p className="text-[15px] text-muted">{canReorder ? "To change the order advisors see, press More beside a question." : "Clear the search to change the order."}</p>
      ) : null}
      <ul data-tour="list" className="space-y-2">
        {rows.map((r) => (
          <Row key={r.id} row={r} canReorder={canReorder} showCategory={showCategory} />
        ))}
      </ul>
    </div>
  );
}

import Link from "next/link";
import { Eye } from "lucide-react";

/**
 * Shown to staff who open an advisor page from Admin before (or after) advisors
 * can see it. Advisors never get this page: they get not-found.
 */
export function PreviewBanner({ gone = false, editHref }: { /** The item was on show and no longer is (ended, past or archived). */ gone?: boolean; editHref?: string }) {
  return (
    <div role="status" className="bg-ink text-white">
      {/* Clear of the bell that floats top right on phones and tablets. */}
      <div className="xm-container flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 py-2.5 pr-20 font-ui text-[15px] lg:pr-24">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Eye aria-hidden className="size-5 shrink-0 stroke-[2]" />
          {gone ? "Preview. Advisors can no longer see this." : "Preview. Advisors cannot see this yet."}
        </span>
        {editHref ? (
          <Link href={editHref} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4 hover:no-underline">
            Back to editing
          </Link>
        ) : null}
      </div>
    </div>
  );
}

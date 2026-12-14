import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { Page } from "@/components/shell/app-shell";
import { PdfOptimizer } from "@/components/admin/tools/pdf-optimizer";

export const metadata: Metadata = { title: "PDF Optimizer" };

/** Every signed-in agent. The work happens in their browser; this page only checks they are signed in. */
export default async function PdfOptimizerPage() {
  await requireViewer();
  return (
    <Page>
      <Link
        href="/tools"
        className="inline-flex h-11 max-w-full items-center gap-1 rounded-pill bg-sunken pr-4 pl-2.5 font-ui text-[15px] font-semibold text-ink transition-colors duration-120 ease-standard hover:bg-line"
      >
        <ChevronLeft aria-hidden className="size-5 shrink-0 stroke-[2]" />
        Tools
      </Link>
      <header className="xm-reveal mt-5 mb-7 max-w-2xl md:mb-10">
        <h1 className="xm-title">PDF Optimizer</h1>
        <p className="xm-lead mt-3 text-muted">Makes a PDF small enough to email. It comes back looking the same, with text you can still select and search.</p>
      </header>
      <PdfOptimizer />
    </Page>
  );
}

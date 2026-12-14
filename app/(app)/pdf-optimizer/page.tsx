import type { Metadata } from "next";
import { requireViewer } from "@/lib/auth";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { PdfOptimizer } from "@/components/admin/tools/pdf-optimizer";

export const metadata: Metadata = { title: "PDF Optimizer" };

/** Every signed-in agent. The work happens in their browser; this page only checks they are signed in. */
export default async function PdfOptimizerPage() {
  await requireViewer();
  return (
    <Page>
      <PageHeader title="PDF Optimizer" lead="Makes a PDF small enough to email. It comes back looking the same, with text you can still select and search." />
      <PdfOptimizer />
    </Page>
  );
}

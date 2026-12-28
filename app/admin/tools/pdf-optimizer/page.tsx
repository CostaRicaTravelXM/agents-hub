import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { PdfOptimizer } from "@/components/admin/tools/pdf-optimizer";

export const metadata: Metadata = { title: "PDF Optimizer" };

/** Admins only. The work happens in the browser; this page only checks who is asking. */
export default async function PdfOptimizerPage() {
  await requireAdmin();
  return (
    <>
      <AdminHeader title="PDF Optimizer" description="Makes a PDF small enough to email. It comes back looking the same, with text you can still select and search." />
      <PdfOptimizer />
      <Tour name="admin.pdf-optimizer" />
    </>
  );
}

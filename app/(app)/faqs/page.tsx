import type { Metadata } from "next";
import { requireViewer } from "@/lib/auth";
import { listFaqs } from "@/lib/hub/faq-queries";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { Tour } from "@/components/shell/tour";
import { FaqBrowser } from "@/components/hub/faq-browser";

export const metadata: Metadata = { title: "FAQs" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function FaqsPage({ searchParams }: PageProps<"/faqs">) {
  await requireViewer();
  const [sp, { categories, faqs }] = await Promise.all([searchParams, listFaqs()]);
  return (
    <Page>
      <PageHeader title="FAQs" lead="Short answers to the questions advisors and clients ask most. Tap a question to read the answer, then copy it for your client." />
      <FaqBrowser categories={categories} faqs={faqs} initialCategory={one(sp.category)} initialQuery={one(sp.q).slice(0, 80)} initialOpen={one(sp.open).slice(0, 40)} />
      <Tour name="hub.faqs" />
    </Page>
  );
}

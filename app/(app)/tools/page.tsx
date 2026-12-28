import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { Page, PageHeader } from "@/components/shell/app-shell";
import { Tour } from "@/components/shell/tour";
import { HUB_TOOLS } from "@/components/shell/nav-config";

export const metadata: Metadata = { title: "Tools" };

/** The agents' toolbox. Add a tool to HUB_TOOLS and it appears here. */
export default async function ToolsPage() {
  await requireViewer();
  return (
    <Page>
      <PageHeader title="Tools" lead="Small helpers for your day-to-day work with clients." />
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {HUB_TOOLS.map((tool) => {
          const Icon = tool.icon;
          return (
            <li key={tool.href}>
              <Link
                href={tool.href}
                data-tour="tool"
                className="group flex h-full flex-col rounded-lg border border-line bg-card p-5 transition-[border-color,box-shadow] duration-200 ease-standard hover:border-ink"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-md bg-lime/20 text-ink md:size-14">
                  <Icon aria-hidden className="size-6 stroke-[1.75]" />
                </span>
                <span className="mt-4 block font-ui text-[20px] leading-tight font-semibold tracking-[-0.01em] text-ink">{tool.label}</span>
                <span data-tour="tool-about" className="mt-1.5 block text-[16px] leading-snug text-muted">{tool.description}</span>
                <span className="mt-4 inline-flex items-center gap-1.5 font-ui text-[15px] font-semibold text-ink">
                  Open the tool <ArrowRight aria-hidden className="size-4 stroke-[2]" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Tour name="hub.tools" />
    </Page>
  );
}

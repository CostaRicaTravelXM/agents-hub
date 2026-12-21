"use client";

import { useId, useMemo, useState } from "react";
import { Check, ChevronDown, CircleQuestionMark, Copy, Info, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { FaqAnswer, FaqNoteText } from "@/components/hub/faq-answer";
import { answerToPlainText, faqCounts, faqSections, type FaqCategory, type FaqItem } from "@/lib/hub/faqs";
import { cn } from "@/lib/utils";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and pages without clipboard permission.
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

function CopyAnswer({ answer }: { answer: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        if (!(await copyText(answerToPlainText(answer)))) return void notify.error("Not copied", { description: "Select the answer and copy it by hand." });
        setCopied(true);
        notify.success("Answer copied", { description: "Paste it into an email or message to your client." });
        setTimeout(() => setCopied(false), 2400);
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy answer"}
    </Button>
  );
}

function Question({ faq, open, onToggle }: { faq: FaqItem; open: boolean; onToggle: () => void }) {
  const uid = useId();
  const buttonId = `${uid}-q`;
  const panelId = `${uid}-a`;
  return (
    <li className={cn("rounded-lg border bg-card transition-colors duration-120 ease-standard", open ? "border-ink" : "border-line hover:border-ink")}>
      <h3>
        <button
          type="button"
          id={buttonId}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-h-16 w-full items-center gap-3 rounded-lg px-4 py-3 text-left md:px-6"
        >
          <span className="min-w-0 flex-1 font-ui text-[17px] leading-[1.35] font-semibold text-ink md:text-[18px]">{faq.question}</span>
          <span className="grid size-11 shrink-0 place-items-center rounded-pill bg-sunken text-ink">
            <ChevronDown aria-hidden className={cn("size-5 stroke-[2] transition-transform duration-200 ease-standard motion-reduce:transition-none", open && "rotate-180")} />
          </span>
        </button>
      </h3>
      <div id={panelId} role="region" aria-labelledby={buttonId} hidden={!open} className="px-4 pb-5 md:px-6 md:pb-6">
        <FaqAnswer answer={faq.answer} className="max-w-[70ch]" />
        <div className="mt-5">
          <CopyAnswer answer={faq.answer} />
        </div>
      </div>
    </li>
  );
}

const chip = "inline-flex min-h-11 items-center rounded-pill border px-4 font-ui text-[16px] font-semibold transition-colors duration-120 ease-standard";

/** The FAQs page: pick a category, type to search, tap a question to read its answer. */
export function FaqBrowser({ categories, faqs, initialCategory, initialQuery = "" }: { categories: FaqCategory[]; faqs: FaqItem[]; initialCategory?: string; initialQuery?: string }) {
  const tabs = useMemo(() => faqCounts(categories, faqs), [categories, faqs]);
  const [category, setCategory] = useState(() => (initialCategory && tabs.some((t) => t.slug === initialCategory) ? initialCategory : "all"));
  const [query, setQuery] = useState(initialQuery);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const searchId = useId();

  const term = query.trim();
  const sections = useMemo(() => faqSections(categories, faqs, { category, query: term }), [categories, faqs, category, term]);
  const shown = sections.reduce((n, s) => n + s.faqs.length, 0);
  const elsewhere = useMemo(() => (category === "all" || !term ? 0 : faqSections(categories, faqs, { query: term }).reduce((n, s) => n + s.faqs.length, 0)), [categories, faqs, category, term]);
  const categoryName = tabs.find((t) => t.slug === category)?.name;

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (!faqs.length) {
    return <EmptyState icon={<CircleQuestionMark aria-hidden />} title="No questions yet" body="When TravelXM adds questions and answers they appear here." />;
  }

  return (
    <div>
      <div className="max-w-2xl">
        <label htmlFor={searchId} className="block font-ui text-[15px] font-semibold text-ink">
          Search the questions and answers
        </label>
        <div className="relative mt-2">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 stroke-[1.75] text-muted" />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try: rain, passport"
            autoComplete="off"
            enterKeyHint="search"
            className="h-14 w-full rounded-pill border border-control bg-card pr-14 pl-12 text-[17px] text-ink placeholder:text-muted hover:border-ink focus-visible:border-ink focus-visible:shadow-[0_0_0_1px_var(--xm-ink)] focus-visible:outline-none [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute top-1/2 right-1.5 grid size-11 -translate-y-1/2 place-items-center rounded-pill text-ink hover:bg-sunken">
              <X aria-hidden className="size-5 stroke-[2]" />
            </button>
          ) : null}
        </div>
      </div>

      <div role="group" aria-label="Category" className="mt-5 flex flex-wrap gap-2">
        {[{ slug: "all", name: "All questions" }, ...tabs].map((t) => {
          const active = t.slug === category;
          return (
            <button key={t.slug} type="button" aria-pressed={active} onClick={() => setCategory(t.slug)} className={cn(chip, active ? "border-ink bg-ink text-white" : "border-control bg-card text-ink hover:border-ink hover:bg-sunken")}>
              {t.name}
            </button>
          );
        })}
      </div>

      <p role="status" className={cn("mt-5 text-[15px] text-muted", !term && "sr-only")}>
        {term ? (shown ? `${shown} ${shown === 1 ? "question matches" : "questions match"} “${term}”${categoryName ? ` in ${categoryName}` : ""}.` : "") : `${shown} ${shown === 1 ? "question" : "questions"}.`}
      </p>

      {sections.length ? (
        <div className="mt-6 space-y-10">
          {sections.map((s) => (
            <section key={s.category.id} aria-labelledby={`faq-cat-${s.category.slug}`}>
              <h2 id={`faq-cat-${s.category.slug}`} className="xm-title-sm">
                {s.category.name}
              </h2>
              {s.note ? (
                <p role="note" className="mt-4 flex max-w-3xl items-start gap-3 rounded-md bg-sunken p-4 text-[15px] leading-[1.55] text-ink">
                  <Info aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-muted" />
                  <span>
                    <FaqNoteText text={s.note} />
                  </span>
                </p>
              ) : null}
              <ul className="mt-4 max-w-3xl space-y-3">
                {s.faqs.map((f) => (
                  <Question key={f.id} faq={f} open={open.has(f.id)} onToggle={() => toggle(f.id)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <EmptyState
          className="mt-6 max-w-3xl"
          icon={<Search aria-hidden />}
          title={term ? `No questions match “${term}”${categoryName ? ` in ${categoryName}` : ""}` : "No questions here yet"}
          body={term ? (elsewhere ? `${elsewhere} ${elsewhere === 1 ? "question matches" : "questions match"} in the other categories.` : "Try one shorter word, such as “rain” or “passport”.") : undefined}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              {elsewhere ? (
                <Button type="button" variant="ink" onClick={() => setCategory("all")}>
                  Search all questions
                </Button>
              ) : null}
              {term ? (
                <Button type="button" variant="secondary" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              ) : (
                <Button type="button" variant="secondary" onClick={() => setCategory("all")}>
                  Show all questions
                </Button>
              )}
            </div>
          }
        />
      )}
    </div>
  );
}

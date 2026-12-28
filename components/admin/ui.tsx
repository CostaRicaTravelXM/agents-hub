import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

export function AdminHeader({
  title,
  description,
  actions,
  back,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div data-tour="page-title" className="min-w-0 md:min-w-[280px] md:flex-1">
        {back ? (
          <Link href={back.href} className="mb-3 inline-flex items-center gap-1 font-ui text-[15px] font-semibold text-link hover:text-link-hover">
            <ChevronLeft aria-hidden className="size-4 stroke-[2]" /> {back.label}
          </Link>
        ) : null}
        <h1 className="xm-title-sm break-words">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-[15px] text-muted">{description}</p> : null}
      </div>
      {actions ? <div data-tour="page-actions" className="flex flex-wrap gap-2 md:justify-end">{actions}</div> : null}
    </header>
  );
}

/** Dense data tables use Be Vietnam Pro (branding: alternate body face for dense UI). */
export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div data-tour="list" className={cn("relative overflow-x-auto rounded-lg bg-card shadow-card", className)}>
      <table className="w-full min-w-[640px] border-collapse font-alt text-[15px] text-body">{children}</table>
    </div>
  );
}
export function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <th scope="col" className={cn("border-b border-line px-3 py-3 text-left font-ui text-[15px] font-semibold whitespace-nowrap text-muted first:pl-4 last:pr-4", className)}>
      {children}
    </th>
  );
}
export function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={cn("border-b border-line px-3 py-3 align-middle first:pl-4 last:pr-4", className)}>{children}</td>;
}

/**
 * The column that names the row. It takes the width the other columns leave and cuts long text
 * with "…", so the last column is never pushed out of the card on a laptop. Give the text inside
 * `truncate` and a `title`.
 */
export function TdMain({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <Td className={cn("w-full max-w-0 min-w-[200px]", className)}>{children}</Td>;
}

export function Panel({ title, description, actions, children, className, tour }: { title?: string; description?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string; tour?: string }) {
  return (
    <section data-tour={tour} className={cn("rounded-lg bg-card p-5 shadow-card md:p-6", className)}>
      {title ? (
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-ui text-[18px] font-semibold text-ink">{title}</h2>
            {description ? <p className="mt-1 text-[15px] text-muted">{description}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Kpi({ label, value, detail, className }: { label: string; value: string | number; detail?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg bg-card p-5 shadow-card", className)}>
      <p className="xm-micro text-muted">{label}</p>
      <p className="mt-2.5 font-display font-bold text-[36px] leading-none text-ink md:text-[40px]">{value}</p>
      {detail ? <p className="mt-2 text-[15px] text-muted">{detail}</p> : null}
    </div>
  );
}

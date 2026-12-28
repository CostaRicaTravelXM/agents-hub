"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronDown, CloudUpload, Ellipsis, PencilLine, Trash2, TriangleAlert } from "lucide-react";
import { LeaveGuard, reloadPage } from "@/components/admin/leave-guard";
import { useCan } from "@/components/admin/permissions";
import { UPLOAD_WAIT, UploadsProvider, useUploads } from "@/components/admin/uploader";
import { Button } from "@/components/ui/button";
import { FieldProblem } from "@/components/ui/form";
import { Confirm, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import type { Saved } from "@/lib/hub/stale-save";
import { keepPage } from "@/lib/keep-page";
import { cn } from "@/lib/utils";

/*
 * The one pattern for every "add or edit" screen of Admin:
 *   <Editor>        the form: what must be filled in first, then
 *   <MoreOptions>   the rest, closed, saying what is inside and what is filled in,
 * with one Save always in sight at the bottom, and <MoreMenu> in the page header.
 */

type Answer<T> = Saved<T> & { /** Something to know although it worked. */ note?: string };
// An action that ends in redirect() answers nothing: the page is already changing.
type MaybeAnswer<T> = Answer<T> | undefined;
type Problem = { text: string; id: string | null };

/** The first thing the browser can tell is wrong, in plain words and before asking the server. */
function firstInvalid(form: HTMLFormElement): Problem | null {
  const el = form.querySelector<HTMLInputElement>("input:invalid, textarea:invalid, select:invalid");
  if (!el?.id) return null;
  const name = `“${el.labels?.[0]?.firstChild?.textContent ?? el.getAttribute("aria-label") ?? "this field"}”`;
  const v = el.validity;
  if (v.valueMissing) return { id: el.id, text: `Fill in ${name}.` };
  if (el.type === "url") return { id: el.id, text: `${name} must be a full link that starts with https://` };
  if (el.type === "number" && el.min && el.max) return { id: el.id, text: `${name} must be a number from ${el.min} to ${el.max}.` };
  return { id: el.id, text: `Check ${name}.` };
}

/**
 * `values`: exactly what Save sends, so the bar knows whether anything changed.
 * `openedAt`: the updated_at of the record this form shows. `save` is given it back, or the one
 * of this form's own last save, so an old form never writes over somebody's newer work. A fresh
 * one that arrives with the page is not taken over: what is typed here still comes from the old.
 * `idOf`: the id of the field for a name in the server's answer, when they differ.
 */
export function Editor<V, T>({
  values,
  openedAt = null,
  save,
  saveLabel,
  done,
  onSaved,
  idOf = (name) => name,
  isNew,
  className,
  children,
}: {
  values: V;
  openedAt?: string | null;
  save: (values: V, openedAt: string | null) => Promise<Answer<T>>;
  saveLabel: string;
  /** What the note says once it is saved. */
  done: string;
  onSaved?: (data: T | undefined) => void;
  idOf?: (name: string) => string;
  /** Nothing is stored yet. By default, any address that ends in /new. */
  isNew?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const creating = pathname.endsWith("/new") || Boolean(isNew);
  const canSave = useCan(creating ? "create" : "update");
  const viewOnly = !useCan(["create", "update", "delete"]);
  const form = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<Problem | null>(null);
  const now = JSON.stringify(values);
  const [stored, setStored] = useState(now);
  const changed = now !== stored;
  const version = useRef(openedAt);
  const [stale, setStale] = useState<Saved["stale"]>();
  const { uploading, change } = useUploads();

  // Takes the person to what has to be fixed, opening whatever hides it.
  useEffect(() => {
    const el = problem?.id ? document.getElementById(problem.id) : null;
    if (!el) return;
    for (let box = el.closest("details"); box; box = box.parentElement?.closest("details") ?? null) box.open = true;
    el.setAttribute("aria-invalid", "true");
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
    return () => el.removeAttribute("aria-invalid");
  }, [problem]);

  const submit = () => {
    if (uploading) return;
    const first = form.current ? firstInvalid(form.current) : null;
    setProblem(first);
    if (first) return;
    start(async () => {
      const r = (await keepPage(save)(values, version.current)) as MaybeAnswer<T>;
      if (r?.updatedAt) version.current = r.updatedAt;
      if (r && !r.ok) {
        setStale(r.stale);
        return setProblem({ text: r.error, id: r.field ? idOf(r.field) : null });
      }
      setStored(now);
      notify.success(done);
      onSaved?.(r?.data);
    });
  };

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onInput={(e) => (e.target as Element).id === problem?.id && setProblem(null)}
    >
      <FieldProblem.Provider value={problem}>
        <UploadsProvider value={change}>
          <div className={className}>{children}</div>
        </UploadsProvider>
      </FieldProblem.Provider>
      <LeaveGuard on={(changed || uploading) && canSave} uploading={uploading} />
      <Confirm
        open={Boolean(stale)}
        onOpenChange={(open) => !open && setStale(undefined)}
        title={stale === "gone" ? "This was deleted" : "Someone else changed this"}
        body={
          stale === "gone"
            ? "Someone else, or you in another tab, deleted this while you had it open. Your changes are not saved. If you need something you wrote, stay here and copy it first."
            : "Someone else, or you in another tab, saved this while you had it open. Your changes are not saved. If you need something you wrote, stay here and copy it. Then reload to see the newest version."
        }
        cancelLabel="Stay here"
        confirmLabel={stale === "gone" ? "Leave this page" : "Reload"}
        // A lesson has no list of its own; everything else goes back to its list.
        onConfirm={() => (stale === "gone" ? router.push(pathname.startsWith("/admin/lessons/") ? "/admin/courses" : pathname.slice(0, pathname.lastIndexOf("/"))) : reloadPage())}
      />
      {viewOnly ? null : (
        <SaveBar problem={problem?.text} changed={changed} uploading={uploading} stored={!creating}>
          {canSave ? (
            <Button type="submit" size="lg" loading={pending} disabled={uploading} className="max-sm:px-6">
              {saveLabel}
            </Button>
          ) : (
            <p className="text-[15px] text-muted">Your role cannot save changes here.</p>
          )}
        </SaveBar>
      )}
    </form>
  );
}

/** The bar with Save, fixed at the bottom of the screen: what is wrong, or whether everything is saved. */
function SaveBar({ problem, changed, uploading, stored, children }: { problem?: string | null; changed: boolean; uploading: boolean; stored: boolean; children: React.ReactNode }) {
  return (
    <div data-bottom-bar data-save-bar className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] md:px-8 lg:left-[264px] xl:px-12">
      <div className={cn("mx-auto flex max-w-[1280px] items-center justify-between gap-x-4 gap-y-2", (problem || uploading) && "max-sm:flex-col max-sm:items-stretch")}>
        {problem && !uploading ? (
          <p role="alert" className="flex min-w-0 items-start gap-2 text-[16px] leading-snug font-semibold text-danger">
            <TriangleAlert aria-hidden className="size-5 shrink-0 stroke-[1.75]" /> <span className="min-w-0 break-words">Not saved. {problem}</span>
          </p>
        ) : (
          <p role="status" className="flex min-w-0 items-center gap-2 text-[16px] leading-snug text-body">
            {uploading ? (
              <>
                <CloudUpload aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" /> {UPLOAD_WAIT}
              </>
            ) : changed ? (
              <>
                <PencilLine aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted" /> Not saved yet
              </>
            ) : stored ? (
              <>
                <Check aria-hidden className="size-5 shrink-0 stroke-[1.75] text-primary" /> All saved
              </>
            ) : null}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

/** A closed line that opens in place. `note`: what it holds, readable while it is closed. */
export function Fold({ label, note, open, className, children, ...rest }: { label: React.ReactNode; note?: React.ReactNode; open?: boolean; className?: string; children: React.ReactNode } & Omit<React.ComponentProps<"details">, "open">) {
  return (
    <details open={open} className={cn("rounded-lg border border-line", className)} {...rest}>
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-lg px-4 py-3 transition-colors duration-120 ease-standard hover:bg-page md:px-5 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">
          <div className="font-ui text-[17px] leading-snug font-semibold text-ink">{label}</div>
          {note ? <div className="mt-0.5 text-[15px] text-muted">{note}</div> : null}
        </div>
        <ChevronDown aria-hidden className="size-5 shrink-0 stroke-[1.75] text-muted transition-[rotate] duration-200 ease-standard [[open]>summary>&]:rotate-180" />
      </summary>
      <div className="space-y-5 px-4 pt-3 pb-5 md:px-5">{children}</div>
    </details>
  );
}

/**
 * What most people never need, closed under the main fields. `inside`: the name
 * of each part and whether it holds something, so nothing filled in is hidden.
 */
export function MoreOptions({ inside, children }: { inside: Record<string, boolean>; children: React.ReactNode }) {
  return (
    <Fold
      data-more-options
      label="More options"
      note={
        <span className="flex flex-wrap gap-x-4 gap-y-0.5">
          {Object.entries(inside).map(([name, filled]) => (
            <span key={name} className={cn("inline-flex items-center gap-1", filled && "font-semibold text-ink")}>
              {filled ? <Check aria-hidden className="size-4 stroke-[2.5] text-primary" /> : null}
              {name}
              {filled ? <span className="sr-only">(filled in)</span> : null}
            </span>
          ))}
        </span>
      }
    >
      {children}
    </Fold>
  );
}

/**
 * "More" in a page header or a row: `children` are MenuItems for what is done
 * rarely; `remove` adds the deletion, which always asks first. `name`: of what,
 * for a list with several of these. `allowed`: when deleting here does not follow
 * the area’s Delete permission.
 */
export function MoreMenu({ name, remove, children }: { name?: string; remove?: { run: () => Promise<Answer<unknown>>; label: string; title: string; body?: string; after?: string; allowed?: boolean }; children?: React.ReactNode }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const canDelete = useCan("delete");
  const deletes = (remove?.allowed ?? canDelete) && remove;
  if (!children && !deletes) return null;
  return (
    <>
      <Menu modal={false}>
        <MenuTrigger asChild>
          <Button type="button" variant="secondary" size={name ? "sm" : "md"} className="max-sm:px-4" aria-label={name ? `More: ${name}` : undefined}>
            <Ellipsis aria-hidden /> More
          </Button>
        </MenuTrigger>
        <MenuContent>
          {children}
          {children && deletes ? <MenuSeparator /> : null}
          {deletes ? (
            <MenuItem onSelect={() => setAsking(true)} className="text-danger [&_svg]:text-danger">
              <Trash2 aria-hidden /> {deletes.label}
            </MenuItem>
          ) : null}
        </MenuContent>
      </Menu>
      {deletes ? (
        <Confirm
          open={asking}
          onOpenChange={setAsking}
          title={deletes.title}
          body={deletes.body ?? "Advisors will no longer see it. This cannot be undone."}
          confirmLabel="Delete"
          destructive
          onConfirm={async () => {
            const r = (await keepPage(deletes.run)()) as MaybeAnswer<unknown>;
            if (r && !r.ok) return void notify.error("Not deleted", { description: r.error });
            notify.success("Deleted", { description: r?.note });
            if (deletes.after) router.push(deletes.after);
          }}
        />
      ) : null}
    </>
  );
}

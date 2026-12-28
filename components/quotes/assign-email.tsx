"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Archive, FolderInput, Plus, Search } from "lucide-react";
import { assignEmail, dismissEmail, findRequests, type RequestChoice } from "@/app/actions/inbound";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";

/** What an email is about: a new request, one that exists, or neither. */
export function AssignButtons({ emailId, sender, suggested }: { emailId: number; sender: string; suggested: { id: number; ref: string; title: string } | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<RequestChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const search = (text: string) =>
    startTransition(async () => {
      setError(null);
      const res = await keepPage(findRequests)(text);
      if (!res.ok) return setError(res.error);
      setFound(res.data ?? []);
    });
  const assign = (quoteId: number, ref: string) =>
    startTransition(async () => {
      const res = await keepPage(assignEmail)(emailId, quoteId);
      if (!res.ok) {
        notify.error("The email was not added", { description: res.error });
        return router.refresh();
      }
      setOpen(false);
      const go = { label: "Open", onClick: () => router.push(`/admin/quotes/${quoteId}`) };
      if (res.data === "note") notify.success(`Added to ${ref} as a private note`, { description: `${sender} is not the advisor or in copy, so only the team sees it.`, action: go });
      else notify.success(`Added to the conversation of ${ref}`, { action: go });
      router.refresh();
    });
  const dismiss = (undo = false) =>
    startTransition(async () => {
      const res = await keepPage(dismissEmail)(emailId, undo);
      if (!res.ok) notify.error("That did not work", { description: res.error });
      else if (!undo) notify.success("Taken off the list", { description: "The email is still in the mailbox.", action: { label: "Undo", onClick: () => dismiss(true) } });
      router.refresh();
    });

  return (
    <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-5 max-sm:[&>*]:w-full">
      {suggested ? (
        <Button loading={pending} onClick={() => assign(suggested.id, suggested.ref)}>
          <FolderInput aria-hidden /> Add to {suggested.ref}
        </Button>
      ) : null}
      <Button asChild variant={suggested ? "secondary" : "solid"}>
        <Link href={`/admin/quotes/new?from=${emailId}`}>
          <Plus aria-hidden /> Create a request
        </Link>
      </Button>
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() => {
          setOpen(true);
          if (!found) search("");
        }}
      >
        <FolderInput aria-hidden /> {suggested ? "Add to another request" : "Add to a request"}
      </Button>
      <Button variant="ghost" disabled={pending} onClick={() => dismiss()}>
        <Archive aria-hidden /> Not about a request
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side="sheet" title="Add to a request" description="From the advisor or someone in copy, it joins the conversation. From anyone else, it becomes a private note only the team sees.">
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              search(q);
            }}
          >
            <Field label="Find the request" htmlFor={`find-${emailId}`} className="min-w-0 flex-1" error={error}>
              <Input id={`find-${emailId}`} type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Trip, advisor or Booking number" />
            </Field>
            <Button type="submit" variant="secondary" loading={pending} className="h-13">
              <Search aria-hidden /> Search
            </Button>
          </form>
          <ul className="mt-4 divide-y divide-line border-y border-line" aria-label="Requests" aria-busy={pending}>
            {(found ?? []).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-ui text-[16px] font-semibold text-ink">{r.title}</span>
                  <span className="block truncate text-[15px] text-muted">{[r.ref, r.advisor].filter(Boolean).join(" · ")}</span>
                </span>
                <Button variant="secondary" disabled={pending} onClick={() => assign(r.id, r.ref)} aria-label={`Add to ${r.ref}, ${r.title}`}>
                  Add
                </Button>
              </li>
            ))}
          </ul>
          {found && !found.length ? <p className="py-4 text-[16px] text-muted">No request matches. Try the advisor’s name or the Booking number.</p> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Check, LogIn, MailCheck, PencilLine, Send, ShieldCheck } from "lucide-react";
import { confirmLinkCode, requestFreshLink, requestLinkCode, type LinkStep } from "@/app/actions/quote-link";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { LINK_CHOOSE_EVENT, type LinkChoice } from "@/components/quotes/quote-options";
import { keepPage } from "@/lib/keep-page";

/** Where a reply typed on the link page is kept until it is sent, so a reload or a wrong code never loses it. */
export const draftKey = (quoteId: number) => `hub-quote-draft-${quoteId}`;

/**
 * What a visitor can do from the page behind an email link: write to the team,
 * accept the quote, ask for changes, or go on into the Hub. Each of these first
 * asks for the 6-digit code sent to the advisor's own address, once. The step
 * is then done on the server together with the sign-in.
 */
export function LinkActions({ quoteId, can, canWrite, proposalId, hasOptions = false }: { quoteId: number; can: { accept: boolean; requestChanges: boolean }; canWrite: boolean; /** The version on the page: accepting names it. */ proposalId?: number; /** The quote has options: accepting starts on the option itself. */ hasOptions?: boolean }) {
  const [reply, setReply] = useState("");
  const [changes, setChanges] = useState("");
  const [askChanges, setAskChanges] = useState(false);
  const [step, setStep] = useState<LinkStep | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const codeBox = useRef<HTMLInputElement>(null);

  // A reply typed before a reload is put back.
  useEffect(() => {
    try {
      const kept = window.sessionStorage.getItem(draftKey(quoteId));
      // After the first paint, so the server's empty box and the browser's first draw agree.
      if (kept) requestAnimationFrame(() => setReply(kept));
    } catch {}
  }, [quoteId]);
  const keep = (text: string) => {
    setReply(text);
    try {
      if (text) window.sessionStorage.setItem(draftKey(quoteId), text);
      else window.sessionStorage.removeItem(draftKey(quoteId));
    } catch {}
  };

  const sendCode = (next: LinkStep, again = false) => {
    setError(null);
    setNotice(null);
    setStep(next);
    startTransition(async () => {
      const res = await keepPage(requestLinkCode)();
      if (!res.ok) {
        if ("expired" in res && res.expired) return window.location.reload();
        setError(res.error);
        return;
      }
      setSentTo(res.data?.sentTo ?? "your email address");
      setCode("");
      if (again) setNotice("We sent a new code. The earlier one no longer works.");
    });
  };

  const confirm = () => {
    if (!step) return;
    setError(null);
    setNotice(null);
    // Kept like a typed reply: if the step fails after the sign-in, the request page puts it back in its message box.
    if (step.kind === "request_changes") {
      try {
        window.sessionStorage.setItem(draftKey(quoteId), [reply.trim(), step.message].filter(Boolean).join("\n\n"));
      } catch {}
    }
    startTransition(async () => {
      // On success the server signs the advisor in, does the step and opens the request in the Hub.
      const res = await keepPage(confirmLinkCode)(code, step);
      if (res && !res.ok) {
        if ("expired" in res && res.expired) return window.location.reload();
        setError(res.error);
        codeBox.current?.focus();
      }
    });
  };

  // An option chosen on its card ("Choose this option", then "Yes, accept"): the choice goes through the code step with it.
  const sendCodeRef = useRef(sendCode);
  useEffect(() => {
    sendCodeRef.current = sendCode;
  });
  useEffect(() => {
    const onChoose = (e: Event) => {
      const d = (e as CustomEvent<LinkChoice>).detail;
      if (d?.proposalId && d.optionId) sendCodeRef.current({ kind: "accept", proposal: d.proposalId, option: d.optionId, label: d.label });
    };
    window.addEventListener(LINK_CHOOSE_EVENT, onChoose);
    return () => window.removeEventListener(LINK_CHOOSE_EVENT, onChoose);
  }, []);

  const open = Boolean(step && sentTo);
  const doing = step?.kind === "reply" ? "send your message" : step?.kind === "accept" ? (step.label ? `accept ${step.label}` : "accept the quote") : step?.kind === "request_changes" ? "send your changes" : "open your account";

  return (
    <div className="space-y-6">
      {pending && step?.kind === "accept" && step.option && !open ? (
        <p role="status" className="rounded-md bg-sunken p-4 text-[16px] text-ink">
          Sending a code to your email, to confirm {step.label ?? "your choice"}…
        </p>
      ) : null}
      {(can.accept && !hasOptions) || can.requestChanges ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          {can.accept && !hasOptions && proposalId ? (
            <Button size="lg" className="w-full sm:w-auto" loading={pending && step?.kind === "accept" && !open} onClick={() => sendCode({ kind: "accept", proposal: proposalId })}>
              <Check aria-hidden /> Accept quote
            </Button>
          ) : null}
          {can.requestChanges ? (
            <Button variant="secondary" size="lg" className="w-full sm:w-auto" onClick={() => setAskChanges((v) => !v)} aria-expanded={askChanges}>
              <PencilLine aria-hidden /> Request changes
            </Button>
          ) : null}
        </div>
      ) : null}

      {askChanges && can.requestChanges ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (changes.trim()) sendCode({ kind: "request_changes", message: changes.trim() });
          }}
        >
          <label htmlFor="quote-changes" className="mb-2 block font-ui text-[15px] font-semibold text-ink">
            What should we change?
          </label>
          <Textarea id="quote-changes" value={changes} onChange={(e) => setChanges(e.target.value)} rows={4} maxLength={4000} placeholder="For example: one room less, and a hotel closer to the beach." />
          <Button type="submit" className="mt-3" loading={pending && step?.kind === "request_changes" && !open} disabled={!changes.trim()}>
            <Send aria-hidden /> Send to TravelXM
          </Button>
        </form>
      ) : null}

      {canWrite ? (
        <form
          className={can.accept || can.requestChanges ? "border-t border-line pt-6" : undefined}
          onSubmit={(e) => {
            e.preventDefault();
            if (reply.trim()) sendCode({ kind: "reply", body: reply.trim() });
          }}
        >
          <label htmlFor="quote-message" className="mb-2 block font-ui text-[15px] font-semibold text-ink">
            Write to TravelXM
          </label>
          <Textarea id="quote-message" value={reply} onChange={(e) => keep(e.target.value)} rows={3} maxLength={4000} placeholder="Write your message" />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-muted">Our team is told at once and answers by email and here.</p>
            <Button type="submit" loading={pending && step?.kind === "reply" && !open} disabled={!reply.trim()}>
              <Send aria-hidden /> Send
            </Button>
          </div>
        </form>
      ) : null}

      {error && !open ? (
        <p role="alert" className="rounded-md border border-danger bg-card p-4 text-[16px] text-danger">
          {error}
        </p>
      ) : null}

      <p className="border-t border-line pt-5 text-[15px] text-muted">
        <button type="button" onClick={() => sendCode({ kind: "open" })} className="xm-link inline-flex min-h-11 items-center gap-1.5 font-semibold">
          <LogIn aria-hidden className="size-4 stroke-[2]" /> Open the Agents Hub
        </button>
        <span className="block">Courses, offers, FAM trips and all your quotes. We ask you for a code first, to keep your account safe.</span>
      </p>

      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!v) {
            setSentTo(null);
            setStep(null);
            setError(null);
          }
        }}
      >
        <DialogContent title="Check your email">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              confirm();
            }}
          >
            <p className="flex items-start gap-3 text-[16px] leading-relaxed text-ink">
              <ShieldCheck aria-hidden className="mt-0.5 size-6 shrink-0 stroke-[1.75] text-success" />
              <span>
                To keep your account safe, we sent a 6-digit code to <strong className="font-semibold break-all">{sentTo}</strong>. Type it here to {doing}.
              </span>
            </p>
            <Field label="6-digit code" htmlFor="link-code" className="mt-5" error={error} hint="It works for 10 minutes. Not there? Look in your spam folder.">
              <Input
                ref={codeBox}
                id="link-code"
                name="code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 8))}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                aria-invalid={Boolean(error)}
                className="text-center font-ui text-[24px] tracking-[0.3em] tabular-nums"
              />
            </Field>
            {notice ? (
              <p role="status" className="mt-3 flex items-start gap-2 text-[15px] text-ink">
                <MailCheck aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-success" /> {notice}
              </p>
            ) : null}
            <Button type="submit" size="lg" block className="mt-5" loading={pending} disabled={code.replace(/\D/g, "").length !== 6}>
              Continue
            </Button>
            <button type="button" disabled={pending} onClick={() => step && sendCode(step, true)} className="xm-link mx-auto mt-3 flex min-h-11 items-center font-semibold disabled:opacity-50">
              Send me a new code
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** "This link has expired": type the email, get a new link. The answer never says whether the address is known. */
export function FreshLinkForm() {
  const [state, action, pending] = useActionState(keepPage(requestFreshLink), undefined);
  if (state?.message) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-lg bg-card p-5 shadow-card">
        <MailCheck aria-hidden className="mt-0.5 size-6 shrink-0 stroke-[1.75] text-success" />
        <p className="text-[16px] leading-relaxed text-ink">{state.message}</p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      {state?.error ? (
        <p role="alert" className="rounded-md border border-danger bg-card p-4 text-[16px] text-danger">
          {state.error}
        </p>
      ) : null}
      <Field label="Your email address" htmlFor="fresh-email" error={state?.fieldErrors?.email} hint="The one our email arrived at.">
        <Input id="fresh-email" name="email" type="email" inputMode="email" autoComplete="email" required aria-invalid={Boolean(state?.fieldErrors?.email)} />
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
        <Send aria-hidden /> Send me a new link
      </Button>
    </form>
  );
}

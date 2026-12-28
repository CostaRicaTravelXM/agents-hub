"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CircleCheck, MailCheck, Plus, Search, Send, TriangleAlert, UserRoundCheck, UserRoundPlus, UserRoundX, Users, X } from "lucide-react";
import { createQuoteForAdvisor, lookupAdvisorForQuote, type LookupAnswer, type StaffQuoteResult } from "@/app/actions/quote-staff";
import { ItineraryFields } from "@/components/quotes/itinerary-form";
import { TripFields } from "@/components/quotes/quote-form";
import { SendButtons } from "@/components/quotes/send-buttons";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { cn } from "@/lib/utils";
import { QUOTE_STAGES, isQuoteStatus } from "@/lib/hub/quote-stages";
import { MAX_COLLEAGUES } from "@/lib/hub/quote-colleagues";
import { emptyQuote, quoteProblem, quoteToSend } from "@/lib/hub/quote-draft";
import { costaRicaWhen } from "@/lib/hub/quote-held";
import { keepPage } from "@/lib/keep-page";

const card = "rounded-lg bg-card p-5 shadow-card md:p-6";
const stepTitle = "font-ui text-[18px] font-semibold text-ink";
const choice = "flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-line p-4 text-[16px] text-ink has-checked:border-ink has-checked:bg-sunken";

/** The email in the reservations mailbox the request is made from: its sender already looked up, its text for the notes. */
export type EmailSource = { id: number; found: LookupAnswer | null; firstName: string; lastName: string; notes: string; files: string[] };

type Done = Extract<StaffQuoteResult, { ok: true }> & { email: string; withQuote: boolean; sendAt: string | null };

/**
 * Admin → Quotes → New request for an advisor. Three steps on one screen:
 * who it is for (the Hub says in plain words whether it knows the address),
 * the trip (the same questions the advisor's own form asks), and the quote,
 * now or later. One button creates it all and sends the advisor one email.
 */
export function StaffNewRequest({ clientKey: givenKey, minDate, email: givenEmail, from: givenFrom = null, taken: givenTaken = false }: { clientKey: string; minDate: string; email: string; from?: EmailSource | null; taken?: boolean }) {
  // As they were when the page opened: creating the request takes the email off the list, and the page then draws again without it.
  const [from] = useState(givenFrom);
  const [taken] = useState(givenTaken);
  // One key per form: a double click, or a second try after a slow answer, is still one request.
  const [clientKey, setClientKey] = useState(givenKey);
  const [email, setEmail] = useState(givenEmail);
  const [found, setFound] = useState<LookupAnswer | null>(from?.found ?? null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [looking, startLookup] = useTransition();
  const [verify, setVerify] = useState<"now" | "later">("later");
  const [withQuote, setWithQuote] = useState(false);
  const [quote, setQuote] = useState(emptyQuote);
  // The moment chosen in "Send later", for the submit that follows it.
  const later = useRef<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [done, setDone] = useState<Done | null>(null);
  // People in copy from the start. Lines left empty are not sent.
  const [copies, setCopies] = useState<{ email: string; name: string }[]>([]);
  const errorBox = useRef<HTMLParagraphElement>(null);

  const lookUp = () => {
    setLookupError(null);
    setFound(null);
    setFe({});
    setError(null);
    startLookup(async () => {
      const res = await keepPage(lookupAdvisorForQuote)(email);
      if (!res.ok) return setLookupError(res.error);
      setFound(res.data ?? null);
    });
  };

  const usable = found && (found.kind === "hub" || found.kind === "zoho" || found.kind === "none") ? found : null;
  const account = usable?.kind === "hub" ? usable.account : null;
  const person = usable?.kind === "zoho" ? usable.person : null;
  const needsName = usable && !account;
  const canVerify = usable && !account?.verified;

  if (done) {
    return (
      <div className={cn(card, "max-w-[760px]")} role="status">
        <p className="flex items-start gap-3 font-ui text-[20px] font-semibold text-ink">
          <CircleCheck aria-hidden className="mt-0.5 size-7 shrink-0 stroke-[1.75] text-success" /> The request was created
        </p>
        <ul className="mt-5 space-y-3 text-[16px] text-body">
          <li className="flex items-start gap-3">
            <MailCheck aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-muted" />
            <span>
              One email leaves in a few minutes for <strong className="font-semibold break-all text-ink">{done.email}</strong>: {done.withQuote && !done.sendAt ? "“Your quote is ready”" : "“We are working on your quote”"}, with a button that opens it for 5 days. {done.sendAt ? `The quote itself is planned for ${costaRicaWhen(done.sendAt)}, Costa Rica time.` : done.withQuote ? "Open the request to undo it or send it now." : "The request page shows whether it was sent."}
            </span>
          </li>
          <li className="flex items-start gap-3">
            <UserRoundPlus aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-muted" />
            <span>
              {done.accountCreated ? "A Hub account was created for them, without a password. " : "It was added to their Hub account. "}
              {done.verified ? "They are verified." : "They are not verified yet: they can read and answer this quote, and the Hub asks them for the rest of their details with a banner."}
            </span>
          </li>
          {done.inCopy.length ? (
            <li className="flex items-start gap-3">
              <Users aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-muted" />
              <span>
                In copy: <strong className="font-semibold break-all text-ink">{done.inCopy.join(", ")}</strong>. Each got an email of their own with a link that only reads this quote.
              </span>
            </li>
          ) : null}
          {done.notInCopy.map((p) => (
            <li key={p.email} className="flex items-start gap-3">
              <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-danger" />
              <span>
                <strong className="font-semibold break-all text-ink">{p.email}</strong> was not put in copy. {p.error}
              </span>
            </li>
          ))}
          {done.crm === "queued" ? (
            <li className="flex items-start gap-3">
              <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-muted" />
              <span>Zoho CRM: the new person is in the queue and is sent by itself. If Zoho is off or does not answer, the Hub keeps trying every hour; nothing has to be typed again. Their page under Agents shows when it is done.</span>
            </li>
          ) : null}
        </ul>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link href={`/admin/quotes/${done.quoteId}`}>Open the request</Link>
          </Button>
          {from ? (
            <Button asChild variant="secondary" size="lg">
              <Link href="/admin/quotes/emails">Back to the emails</Link>
            </Button>
          ) : (
          <Button
            variant="secondary"
            size="lg"
            onClick={() => {
              setClientKey(crypto.randomUUID());
              setDone(null);
              setFound(null);
              setEmail("");
              setQuote(emptyQuote());
              setWithQuote(false);
              setVerify("later");
              setCopies([]);
            }}
          >
            Create another
          </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[860px] space-y-6">
      {taken ? <p role="status" className="rounded-md bg-sunken p-4 text-[16px] text-ink">Someone already took care of that email. You can still create a request here by hand.</p> : null}
      {/* ---------- 1. Who ---------- */}
      <section className={card} aria-labelledby="step-who">
        <h2 id="step-who" className={stepTitle}>
          1. Who is it for?
        </h2>
        <form
          className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            lookUp();
          }}
          noValidate
        >
          <Field label="The advisor’s email address" htmlFor="advisor-email" className="min-w-0 flex-1" hint="Copy it from their email. Capital letters and spaces do not matter.">
            <Input
              id="advisor-email"
              name="advisor_email"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (found) setFound(null);
              }}
              aria-invalid={Boolean(lookupError || fe.email)}
            />
          </Field>
          <Button type="submit" variant={usable ? "secondary" : "solid"} loading={looking} disabled={!email.trim()} className="h-13 sm:mb-[30px]">
            <Search aria-hidden /> Look up
          </Button>
        </form>
        {lookupError ? (
          <p role="alert" className="mt-3 text-[15px] text-danger">
            {lookupError}
          </p>
        ) : null}

        {found ? (
          <div role="status" data-lookup={found.kind} className="mt-4 flex items-start gap-3 rounded-md bg-sunken p-4">
            {usable ? account ? <UserRoundCheck aria-hidden className="mt-0.5 size-6 shrink-0 stroke-[1.75] text-success" /> : <UserRoundPlus aria-hidden className="mt-0.5 size-6 shrink-0 stroke-[1.75] text-ink" /> : <UserRoundX aria-hidden className="mt-0.5 size-6 shrink-0 stroke-[1.75] text-danger" />}
            <div className="min-w-0 text-[16px] text-ink">
              <p>{found.summary}</p>
              {account ? (
                <p className="mt-2 text-[15px] break-words text-body">
                  <strong className="font-semibold text-ink">{[account.firstName, account.lastName].filter(Boolean).join(" ") || "No name yet"}</strong>
                  {account.company ? `, ${account.company}` : ""} · {account.email} · {account.verified ? "Verified" : "Not verified yet"}
                </p>
              ) : null}
              {account?.openRequests.length ? (
                <div className="mt-3 border-t border-line pt-3">
                  <p className="text-[15px] font-semibold">
                    They already have {account.openRequests.length === 1 ? "a request" : `${account.openRequests.length} requests`} in progress. Open it, or carry on below to create another.
                  </p>
                  <ul className="mt-1">
                    {account.openRequests.map((r) => (
                      <li key={r.id}>
                        <Link href={`/admin/quotes/${r.id}`} className="xm-link inline-flex min-h-11 items-center font-semibold break-words">
                          #{r.id} {r.title}
                        </Link>
                        <span className="text-[15px] text-muted"> · {isQuoteStatus(r.status) ? QUOTE_STAGES[r.status].label : r.status}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {usable ? (
        <form
          key={usable.email}
          ref={form}
          noValidate
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            const sendAt = later.current;
            later.current = null;
            const data = new FormData(e.currentTarget);
            const text = (k: string) => String(data.get(k) ?? "");
            const trip: Record<string, string> = { client_key: clientKey };
            for (const [k, v] of data) if (typeof v === "string" && !k.startsWith("copy_") && !["first_name", "last_name", "company", "verify", "quote_when"].includes(k)) trip[k] = v;
            setError(null);
            setFe({});
            const missing = withQuote ? quoteProblem(quote) : null;
            if (missing) return setFe({ quote: missing });
            startSave(async () => {
              const res = await keepPage(createQuoteForAdvisor)({
                email: usable.email,
                fromEmail: from?.id,
                first_name: text("first_name"),
                last_name: text("last_name"),
                company: text("company"),
                verify: Boolean(canVerify) && verify === "now",
                trip,
                colleagues: copies,
                quote: withQuote ? quoteToSend(quote) : null,
                sendAt: withQuote ? sendAt : null,
              });
              if (!res.ok) {
                setError(res.error);
                setFe(res.fieldErrors ?? {});
                requestAnimationFrame(() => errorBox.current?.focus());
                return;
              }
              setDone({ ...res, email: account?.email ?? usable.email, withQuote, sendAt });
              window.scrollTo({ top: 0 });
            });
          }}
        >
          {needsName || canVerify ? (
            <section className={card} aria-labelledby="step-person">
              <h2 id="step-person" className={stepTitle}>
                {needsName ? "Their name" : "Their account"}
              </h2>
              {needsName ? (
                <div className="mt-4 grid gap-5 md:grid-cols-2">
                  <Field label="First name" htmlFor="first_name" error={fe.first_name}>
                    <Input id="first_name" name="first_name" maxLength={60} autoComplete="off" defaultValue={person?.firstName || from?.firstName || ""} required aria-invalid={Boolean(fe.first_name)} />
                  </Field>
                  <Field label="Last name" htmlFor="last_name" error={fe.last_name}>
                    <Input id="last_name" name="last_name" maxLength={60} autoComplete="off" defaultValue={person?.lastName || from?.lastName || ""} required aria-invalid={Boolean(fe.last_name)} />
                  </Field>
                  <Field label="Agency" htmlFor="company" optional error={fe.company} hint="Leave it empty if you do not know it. The Hub asks them later." className="md:col-span-2">
                    <Input id="company" name="company" maxLength={160} autoComplete="off" defaultValue={person?.company ?? ""} />
                  </Field>
                </div>
              ) : null}
              {canVerify ? (
                <fieldset className={needsName ? "mt-6 border-t border-line pt-5" : "mt-4"}>
                  <legend className="font-ui text-[16px] font-semibold text-ink">Verify this advisor?</legend>
                  <p className="mt-1 mb-3 text-[15px] text-muted">Either way they can read and answer this quote. Verified advisors can also ask for new quotes and see the rest of the Hub that needs a complete profile.</p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className={choice}>
                      <input type="radio" name="verify" value="later" checked={verify === "later"} onChange={() => setVerify("later")} className="mt-1 size-5 accent-(--xm-primary)" />
                      <span>
                        <span className="font-semibold">Leave it for later</span>
                        <span className="block text-[15px] text-body">The Hub asks them for their details with a banner. You can verify them later from their page under Agents.</span>
                      </span>
                    </label>
                    <label className={choice}>
                      <input type="radio" name="verify" value="now" checked={verify === "now"} onChange={() => setVerify("now")} className="mt-1 size-5 accent-(--xm-primary)" />
                      <span>
                        <span className="font-semibold">Verify now</span>
                        <span className="block text-[15px] text-body">You know this advisor. They get the whole Hub at once; the banner still asks for missing details.</span>
                      </span>
                    </label>
                  </div>
                </fieldset>
              ) : null}
            </section>
          ) : null}

          {/* ---------- 2. The trip ---------- */}
          <section className={card} aria-labelledby="step-trip">
            <h2 id="step-trip" className={stepTitle}>
              2. The trip
            </h2>
            <p className="mt-1 mb-5 text-[15px] text-muted">What their email says. Leave open what they did not say. With no dates, write roughly when under “Anything else”.</p>
            <div className="grid gap-6 md:grid-cols-2">
              {from ? <p className="text-[16px] text-body md:col-span-2">The text of their email is in the notes at the end.{from.files.length ? ` Its files go with the request: ${from.files.join(", ")}.` : ""}</p> : null}
              <TripFields fe={fe} today={minDate} staff prefill={from ? { nights: null, interests: null, notes: from.notes } : null} />
            </div>
          </section>

          {/* ---------- People in copy ---------- */}
          <section className={card} aria-labelledby="step-copy">
            <h2 id="step-copy" className={stepTitle}>
              People in copy <span className="ml-1 text-[15px] font-normal text-muted">optional</span>
            </h2>
            <p className="mt-1 text-[15px] text-muted">Was the agency owner, an assistant or a sales rep in copy on their email? Add them here, up to {MAX_COLLEAGUES}. Each gets the advisor’s emails about this request with a link that only reads it. They can answer by email; only the advisor can accept.</p>
            {copies.map((c, i) => (
              <div key={i} className="mt-4 grid gap-4 border-t border-line pt-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-start">
                <Field label={`Email of person ${i + 1}`} htmlFor={`copy_email_${i}`} error={fe[`colleague_${i}`]}>
                  <Input id={`copy_email_${i}`} name={`copy_email_${i}`} type="email" inputMode="email" autoComplete="off" value={c.email} onChange={(e) => setCopies((v) => v.map((x, k) => (k === i ? { ...x, email: e.target.value } : x)))} aria-invalid={Boolean(fe[`colleague_${i}`])} />
                </Field>
                <Field label={`Name of person ${i + 1}`} htmlFor={`copy_name_${i}`} optional>
                  <Input id={`copy_name_${i}`} name={`copy_name_${i}`} maxLength={80} autoComplete="off" value={c.name} onChange={(e) => setCopies((v) => v.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
                </Field>
                <button type="button" onClick={() => (setCopies((v) => v.filter((_, k) => k !== i)), setFe({}))} aria-label={`Remove person ${i + 1}`} className="grid size-11 place-items-center rounded-pill text-body hover:bg-sunken hover:text-ink md:mt-8">
                  <X aria-hidden className="size-5 stroke-[2]" />
                </button>
              </div>
            ))}
            {copies.length < MAX_COLLEAGUES ? (
              <Button type="button" variant="secondary" className="mt-4" onClick={() => setCopies((v) => [...v, { email: "", name: "" }])}>
                <Plus aria-hidden /> {copies.length ? "Add another person" : "Add a person in copy"}
              </Button>
            ) : null}
          </section>

          {/* ---------- 3. The quote ---------- */}
          <section className={card} aria-labelledby="step-quote">
            <h2 id="step-quote" className={stepTitle}>
              3. The quote
            </h2>
            <fieldset className="mt-4">
              <legend className="sr-only">When to send the quote</legend>
              <div className="grid gap-3 md:grid-cols-2">
                <label className={choice}>
                  <input type="radio" name="quote_when" value="later" checked={!withQuote} onChange={() => setWithQuote(false)} className="mt-1 size-5 accent-(--xm-primary)" />
                  <span>
                    <span className="font-semibold">Add the quote later</span>
                    <span className="block text-[15px] text-body">The advisor is told “We are working on your quote”. The request shows as waiting for us.</span>
                  </span>
                </label>
                <label className={choice}>
                  <input type="radio" name="quote_when" value="now" checked={withQuote} onChange={() => setWithQuote(true)} className="mt-1 size-5 accent-(--xm-primary)" />
                  <span>
                    <span className="font-semibold">Attach the quote now</span>
                    <span className="block text-[15px] text-body">The advisor is told “Your quote is ready” and can accept it or ask for changes.</span>
                  </span>
                </label>
              </div>
            </fieldset>

            {withQuote ? (
              <div className="mt-5 border-t border-line pt-5">
                <ItineraryFields value={quote} onChange={(change) => (setQuote(change), setFe((v) => ({ ...v, quote: "" })))} scope={`new-${clientKey.slice(0, 8)}`} minDate={minDate} />
                {fe.quote ? (
                  <p role="alert" className="mt-4 text-[16px] text-danger">
                    {fe.quote}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>

          <div>
            {error ? (
              <p ref={errorBox} tabIndex={-1} role="alert" className="mb-4 rounded-md border border-danger bg-card p-4 text-[16px] text-danger">
                {error}
              </p>
            ) : null}
            {withQuote ? (
              <SendButtons
                label="Create and email the advisor"
                size="lg"
                pending={saving}
                onLater={(at) => {
                  later.current = at;
                  form.current?.requestSubmit();
                }}
              />
            ) : (
              <Button type="submit" size="lg" loading={saving} className="w-full sm:w-auto">
                <Send aria-hidden /> Create and email the advisor
              </Button>
            )}
            <p className="mt-3 text-[15px] text-muted">
              One email goes to <span className="break-all">{account?.email ?? usable.email}</span>. Nothing else is sent to them.
            </p>
          </div>
        </form>
      ) : null}
    </div>
  );
}

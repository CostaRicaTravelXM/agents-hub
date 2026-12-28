"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { CircleAlert, Eye, EyeOff, MailCheck, Send } from "lucide-react";
import {
  completeAccount,
  requestPasswordReset,
  sendMagicLink,
  sendMyPasswordResetLink,
  signIn,
  signInWithGoogle,
  signUp,
  signUpWithLink,
  updatePassword,
  type FormState,
} from "@/app/actions/auth";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, keepValues } from "@/components/ui/form";
import { TurnstileBox } from "@/components/turnstile";
import { HostAgencyInput } from "@/components/host-agency-input";
import { HOST_OPTIONS, HOST_QUESTION, isHostAnswer, type HostAnswer } from "@/lib/hub/intake";
import { keepPage } from "@/lib/keep-page";
import { cn } from "@/lib/utils";

export function FormError({ state }: { state: FormState }) {
  if (!state?.error) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-md bg-card p-4 text-[15px] text-ink shadow-card">
      <CircleAlert aria-hidden className="mt-px size-5 shrink-0 stroke-[1.75] text-danger" />
      <span>{state.error}</span>
    </div>
  );
}

export function SentNotice({
  message,
  title = "Check your inbox",
  icon = <MailCheck className="size-5 stroke-[1.75]" aria-hidden />,
  children,
}: {
  message: string;
  title?: string;
  icon?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div role="status" className="xm-reveal flex flex-col items-start gap-3 rounded-lg bg-card p-6 shadow-card">
      <span className="grid size-11 place-items-center rounded-pill bg-olive text-white">
        {icon}
      </span>
      <p className="xm-subtitle-sm mt-1">{title}</p>
      <p className="text-[15px] text-body">{message}</p>
      {children}
    </div>
  );
}

const inboxTip = "Not there after a few minutes? Look in your spam or promotions folder.";

/** Shown on every way of creating an account: password, email link, Google and the "finish your account" page. */
export function ConsentNote({ className }: { className?: string }) {
  return (
    <p className={cn("text-[15px] text-muted", className)}>
      By creating an account you agree to receive emails from TravelXM about courses, trips and offers for advisors.
    </p>
  );
}

/** The profile page: business name (optional) with the "I work on my own" box that clears and disables it. */
export function AgencyFields({ company, isIndependent, error }: { company?: string | null; isIndependent?: boolean; error?: string }) {
  const [independent, setIndependent] = useState(Boolean(isIndependent));
  const [value, setValue] = useState(company ?? "");
  return (
    <div className="space-y-3">
      <Field
        label="Your business name"
        htmlFor="company"
        error={error}
        optional
        hint={independent ? "Not needed: you told us you work on your own." : BUSINESS_NAME_HINT}
      >
        <Input
          id="company"
          name="company"
          value={independent ? "" : value}
          onChange={(e) => setValue(e.target.value)}
          disabled={independent}
          autoComplete="organization"
          aria-invalid={!!error}
        />
      </Field>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-line bg-card px-4 py-3">
        <Checkbox
          name="is_independent"
          checked={independent}
          onCheckedChange={(c) => {
            const on = c === true;
            setIndependent(on);
            if (on) setValue("");
          }}
        />
        <span className="font-ui text-[16px] font-semibold text-ink">I am a solo or independent agent</span>
      </label>
    </div>
  );
}

const BUSINESS_NAME_HINT = "Your own business, not your host agency. If you trade under your own name, write that.";

/** What sign-up already knows about the host agency question, to start the form with. */
export type HostDefaults = { answer?: string | null; hostAgency?: string | null };

/**
 * Sign-up: "Do you book through a host agency?" (Yes / No / Not sure), the host
 * agency's name when the answer is yes, and the advisor's own business name.
 * Replaces the old "Agency or company" box and its "solo or independent" tick,
 * which people who book through a host filled in with the host's name.
 */
export function HostFields({
  company,
  host,
  keepIndependent,
  errors,
}: {
  company?: string | null;
  host?: HostDefaults;
  /** The profile already says "I work on my own": kept unless a business name is typed here. */
  keepIndependent?: boolean;
  errors: Record<string, string>;
}) {
  const [answer, setAnswer] = useState<HostAnswer | "">(isHostAnswer(host?.answer) ? host.answer : "");
  const [hostAgency, setHostAgency] = useState(host?.hostAgency ?? "");
  const error = answer ? undefined : errors.host_answer;
  return (
    <div className="space-y-5">
      <fieldset className="space-y-2" aria-invalid={!!error} aria-describedby={error ? "host_answer-error" : undefined}>
        <legend className="block font-ui text-[15px] font-semibold text-ink">{HOST_QUESTION}</legend>
        <div className="space-y-2">
          {HOST_OPTIONS.map((o) => (
            <label
              key={o.value}
              className="flex min-h-12 cursor-pointer items-start gap-3 rounded-md border border-control bg-card px-4 py-3 has-checked:border-ink has-checked:shadow-[0_0_0_1px_var(--xm-ink)]"
            >
              <input
                type="radio"
                name="host_answer"
                value={o.value}
                checked={answer === o.value}
                onChange={() => setAnswer(o.value)}
                aria-describedby={`host_answer-${o.value}`}
                className="mt-0.5 size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span className="block font-ui text-[16px] font-semibold text-ink">{o.label}</span>
                <span id={`host_answer-${o.value}`} className="block text-[15px] text-muted">
                  {o.explain}
                </span>
              </span>
            </label>
          ))}
        </div>
        {error ? (
          <p id="host_answer-error" className="text-[15px] text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </fieldset>
      {answer === "yes" ? (
        <Field label="Your host agency’s name" htmlFor="host_agency" error={errors.host_agency} hint="Start typing and pick it from the list. Not there? Type its full name.">
          <HostAgencyInput id="host_agency" name="host_agency" value={hostAgency} onChange={setHostAgency} invalid={!!errors.host_agency} />
        </Field>
      ) : null}
      <Field label="Your business name" htmlFor="company" error={errors.company} optional hint={BUSINESS_NAME_HINT}>
        <Input id="company" name="company" defaultValue={company ?? ""} autoComplete="organization" maxLength={160} aria-invalid={!!errors.company} />
      </Field>
      {keepIndependent ? <input type="hidden" name="is_independent" value="on" /> : null}
    </div>
  );
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? "text" : "password"} className="pr-12" />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Hide password" : "Show password"}
        className="absolute top-1/2 right-1 grid size-11 -translate-y-1/2 place-items-center rounded-pill text-muted transition-colors duration-120 hover:bg-sunken hover:text-ink"
      >
        {show ? <EyeOff className="size-5 stroke-[1.75]" aria-hidden /> : <Eye className="size-5 stroke-[1.75]" aria-hidden />}
      </button>
    </div>
  );
}

function GoogleButton({ next, consent }: { next?: string; consent?: boolean }) {
  return (
    <ActionForm action={signInWithGoogle} className={consent ? "space-y-3" : undefined}>
      <input type="hidden" name="next" value={next ?? ""} />
      <Button type="submit" variant="secondary" block size="lg">
        <svg viewBox="0 0 24 24" aria-hidden className="size-5">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.09A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.43.34-2.09V7.07H2.18a11 11 0 0 0 0 9.86l3.66-2.84z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.94 10.94 0 0 0 12 1 11 11 0 0 0 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
        </svg>
        Continue with Google
      </Button>
      {consent ? <ConsentNote /> : null}
    </ActionForm>
  );
}

function OrDivider() {
  return (
    <div className="flex items-center gap-4 text-[15px] text-muted">
      <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
    </div>
  );
}

function MagicLinkForm({ next, onBack }: { next?: string; onBack: () => void }) {
  const [state, action, pending] = useActionState(keepPage(sendMagicLink), undefined);
  if (state?.message)
    return (
      <SentNotice message={state.message}>
        <p className="text-[15px] text-muted">{inboxTip}</p>
      </SentNotice>
    );
  return (
    <form action={action} onSubmit={keepValues(action)} className="space-y-5" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <FormError state={state} />
      <Field label="Email" htmlFor="email" error={state?.fieldErrors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required aria-invalid={!!state?.fieldErrors?.email} />
      </Field>
      <Button type="submit" block size="lg" loading={pending}>
        <Send aria-hidden /> Email me a sign-in link
      </Button>
      <button type="button" onClick={onBack} className="xm-link block text-[15px]">
        Use my password instead
      </button>
    </form>
  );
}

export function LoginForm({ next, google }: { next?: string; google: boolean }) {
  const [state, action, pending] = useActionState(keepPage(signIn), undefined);
  const [useLink, setUseLink] = useState(false);
  if (useLink) return <MagicLinkForm next={next} onBack={() => setUseLink(false)} />;
  return (
    <div className="space-y-6">
      {google ? (
        <>
          <GoogleButton next={next} />
          <OrDivider />
        </>
      ) : null}
      <form action={action} onSubmit={keepValues(action)} className="space-y-5" noValidate>
        <input type="hidden" name="next" value={next ?? ""} />
        <FormError state={state} />
        <Field label="Email" htmlFor="email" error={state?.fieldErrors?.email}>
          <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required aria-invalid={!!state?.fieldErrors?.email} />
        </Field>
        <Field
          label="Password"
          htmlFor="password"
          error={state?.fieldErrors?.password}
          hint={
            <Link href="/forgot-password" className="xm-link">
              Forgot your password?
            </Link>
          }
        >
          <PasswordInput id="password" name="password" autoComplete="current-password" required aria-invalid={!!state?.fieldErrors?.password} />
        </Field>
        <Button type="submit" block size="lg" loading={pending}>
          Sign in
        </Button>
        <button type="button" onClick={() => setUseLink(true)} className="xm-link block text-[15px]">
          Email me a sign-in link instead
        </button>
      </form>
    </div>
  );
}

function RegisterWithLinkForm({ next, onBack, turnstileSiteKey }: { next?: string; onBack: () => void; turnstileSiteKey?: string }) {
  const [state, action, pending] = useActionState(keepPage(signUpWithLink), undefined);
  if (state?.message) return <SentNotice message={state.message} />;
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} onSubmit={keepValues(action)} className="space-y-5" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <FormError state={state} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="First name" htmlFor="first_name" error={fe.first_name}>
          <Input id="first_name" name="first_name" autoComplete="given-name" required aria-invalid={!!fe.first_name} />
        </Field>
        <Field label="Last name" htmlFor="last_name" error={fe.last_name}>
          <Input id="last_name" name="last_name" autoComplete="family-name" required aria-invalid={!!fe.last_name} />
        </Field>
      </div>
      <Field label="Email" htmlFor="email" error={fe.email}>
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required aria-invalid={!!fe.email} />
      </Field>
      <HostFields errors={fe} />
      <TurnstileBox siteKey={turnstileSiteKey} resetOn={state} />
      <Button type="submit" block size="lg" loading={pending}>
        <Send aria-hidden /> Email me a link
      </Button>
      <button type="button" onClick={onBack} className="xm-link block text-[15px]">
        Use a password instead
      </button>
      <ConsentNote />
    </form>
  );
}

/** Shown only when Google or a sign-in link did not give us a full name. */
export function NameForm({
  firstName,
  lastName,
  company,
  isIndependent,
  host,
  more,
  next,
}: {
  firstName?: string | null;
  lastName?: string | null;
  company?: string | null;
  isIndependent?: boolean;
  host?: HostDefaults;
  /** Two short questions follow this form, so its button says "Continue". */
  more?: boolean;
  next?: string;
}) {
  const [state, action, pending] = useActionState(keepPage(completeAccount), undefined);
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} onSubmit={keepValues(action)} className="space-y-5" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <FormError state={state} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="First name" htmlFor="first_name" error={fe.first_name}>
          <Input id="first_name" name="first_name" defaultValue={firstName ?? ""} autoComplete="given-name" required aria-invalid={!!fe.first_name} />
        </Field>
        <Field label="Last name" htmlFor="last_name" error={fe.last_name}>
          <Input id="last_name" name="last_name" defaultValue={lastName ?? ""} autoComplete="family-name" required aria-invalid={!!fe.last_name} />
        </Field>
      </div>
      <HostFields company={company} host={host} keepIndependent={isIndependent} errors={fe} />
      <Button type="submit" block size="lg" loading={pending}>
        {more ? "Continue" : "Finish creating my account"}
      </Button>
      <ConsentNote />
    </form>
  );
}

export function RegisterForm({
  next,
  google,
  turnstileSiteKey,
}: {
  next?: string;
  google: boolean;
  /** Set: both ways of registering by email run the bot check. */
  turnstileSiteKey?: string;
}) {
  const [state, action, pending] = useActionState(keepPage(signUp), undefined);
  const [useLink, setUseLink] = useState(false);
  if (useLink) return <RegisterWithLinkForm next={next} onBack={() => setUseLink(false)} turnstileSiteKey={turnstileSiteKey} />;
  if (state?.message) return <SentNotice message={state.message} />;
  const fe = state?.fieldErrors ?? {};
  return (
    <div className="space-y-6">
      {google ? (
        <>
          <GoogleButton next={next} consent />
          <OrDivider />
        </>
      ) : null}
      <form action={action} onSubmit={keepValues(action)} className="space-y-5" noValidate>
        <input type="hidden" name="next" value={next ?? ""} />
        <FormError state={state} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="First name" htmlFor="first_name" error={fe.first_name}>
            <Input id="first_name" name="first_name" autoComplete="given-name" required aria-invalid={!!fe.first_name} />
          </Field>
          <Field label="Last name" htmlFor="last_name" error={fe.last_name}>
            <Input id="last_name" name="last_name" autoComplete="family-name" required aria-invalid={!!fe.last_name} />
          </Field>
        </div>
        <Field label="Email" htmlFor="email" error={fe.email}>
          <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required aria-invalid={!!fe.email} />
        </Field>
        <Field label="Password" htmlFor="password" error={fe.password} hint="At least 8 characters.">
          <PasswordInput id="password" name="password" autoComplete="new-password" required aria-invalid={!!fe.password} />
        </Field>
        <HostFields errors={fe} />
        <TurnstileBox siteKey={turnstileSiteKey} resetOn={state} />
        <Button type="submit" block size="lg" loading={pending}>
          Create account
        </Button>
        <button type="button" onClick={() => setUseLink(true)} className="xm-link block text-[15px]">
          Use an email link instead of a password
        </button>
        <ConsentNote />
      </form>
    </div>
  );
}

export function ForgotForm({ defaultEmail }: { defaultEmail?: string }) {
  const [state, action, pending] = useActionState(keepPage(requestPasswordReset), undefined);
  if (state?.message)
    return (
      <SentNotice message={state.message}>
        <p className="text-[15px] text-muted">{inboxTip}</p>
      </SentNotice>
    );
  return (
    <form action={action} onSubmit={keepValues(action)} className="space-y-5" noValidate>
      <FormError state={state} />
      <Field label="Email" htmlFor="email" error={state?.fieldErrors?.email}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          defaultValue={defaultEmail}
          required
          aria-invalid={!!state?.fieldErrors?.email}
        />
      </Field>
      <Button type="submit" block size="lg" loading={pending}>
        <Send aria-hidden /> Email me a reset link
      </Button>
    </form>
  );
}

/** Profile: the signed-in agent asks for a reset link at their own address. */
export function SendMyResetLink({ email }: { email: string }) {
  const [state, action, pending] = useActionState(keepPage(sendMyPasswordResetLink), undefined);
  if (state?.message)
    return (
      <SentNotice message={state.message}>
        <p className="text-[15px] text-muted">{inboxTip}</p>
      </SentNotice>
    );
  return (
    <form action={action} className="space-y-4">
      <FormError state={state} />
      <p className="text-[15px] text-body">
        We will send a link to <span className="font-semibold text-ink">{email}</span>. Open it, then choose your password.
      </p>
      <Button type="submit" variant="secondary" size="lg" loading={pending}>
        <Send aria-hidden /> Email me the password link
      </Button>
    </form>
  );
}

export function ResetForm() {
  // On success the action redirects to /reset-password?done=1.
  const [state, action, pending] = useActionState(keepPage(updatePassword), undefined);
  return (
    <form action={action} onSubmit={keepValues(action)} className="space-y-5" noValidate>
      <FormError state={state} />
      <Field label="New password" htmlFor="password" error={state?.fieldErrors?.password} hint="At least 8 characters.">
        <PasswordInput id="password" name="password" autoComplete="new-password" required aria-invalid={!!state?.fieldErrors?.password} />
      </Field>
      <Field label="Type it again" htmlFor="confirm" error={state?.fieldErrors?.confirm}>
        <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required aria-invalid={!!state?.fieldErrors?.confirm} />
      </Field>
      <Button type="submit" block size="lg" loading={pending}>
        Save new password
      </Button>
    </form>
  );
}

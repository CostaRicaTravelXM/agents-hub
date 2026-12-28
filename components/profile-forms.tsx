"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { saveProfile } from "@/app/actions/profile";
import { joinGroup } from "@/app/actions/learning";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, keepValues } from "@/components/ui/form";
import { AgencyFields } from "@/components/auth-forms";
import { HostAgencyInput } from "@/components/host-agency-input";
import { notify } from "@/components/ui/toast";
import { COUNTRIES } from "@/lib/countries";
import { keepPage } from "@/lib/keep-page";
import type { Profile } from "@/lib/auth";

/** `hostAgency`: the one they gave ("" for none), or undefined when the question is not for them. */
export function ProfileForm({ profile, hostAgency, next, submitLabel = "Save changes" }: { profile: Profile; hostAgency?: string; next?: string; submitLabel?: string }) {
  const [state, action, pending] = useActionState(keepPage(saveProfile), undefined);
  const [host, setHost] = useState(hostAgency ?? "");
  const fe = state?.fieldErrors ?? {};
  useEffect(() => {
    if (state?.message) notify.success(state.message);
    if (state?.error) notify.error("Your profile was not saved", { description: state.error });
  }, [state]);
  return (
    <form
      action={action}
      onSubmit={keepValues(action)}
      className="grid gap-5 md:grid-cols-2"
      noValidate
    >
      {next !== undefined ? <input type="hidden" name="next" value={next} /> : null}
      <Field label="First name" htmlFor="first_name" error={fe.first_name}>
        <Input id="first_name" name="first_name" defaultValue={profile.first_name ?? ""} autoComplete="given-name" required aria-invalid={!!fe.first_name} />
      </Field>
      <Field label="Last name" htmlFor="last_name" error={fe.last_name}>
        <Input id="last_name" name="last_name" defaultValue={profile.last_name ?? ""} autoComplete="family-name" required aria-invalid={!!fe.last_name} />
      </Field>
      <div className="md:col-span-2">
        <AgencyFields company={profile.company} isIndependent={profile.is_independent} error={fe.company} />
      </div>
      {hostAgency !== undefined ? (
        <div className="md:col-span-2">
          <Field label="Host agency" htmlFor="host_agency" optional hint="Start typing and pick yours from the list. Not there? Type its full name and we add it. No host agency? Leave it empty.">
            <HostAgencyInput id="host_agency" name="host_agency" value={host} onChange={setHost} />
          </Field>
        </div>
      ) : null}
      <Field label="Job title" htmlFor="job_title" error={fe.job_title} optional>
        <Input id="job_title" name="job_title" defaultValue={profile.job_title ?? ""} autoComplete="organization-title" />
      </Field>
      <Field label="Country" htmlFor="country" error={fe.country} optional>
        <NativeSelect id="country" name="country" defaultValue={profile.country ?? ""}>
          <option value="">Choose a country</option>
          {COUNTRIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Phone" htmlFor="phone" error={fe.phone} optional hint="With country code, for urgent booking questions.">
        <Input id="phone" name="phone" type="tel" defaultValue={profile.phone ?? ""} autoComplete="tel" inputMode="tel" aria-invalid={!!fe.phone} />
      </Field>
      <div className="md:col-span-2">
        <Button type="submit" size="lg" loading={pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function JoinGroupForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await keepPage(joinGroup)(code);
          if (!res.ok) return void notify.error("Could not join", { description: res.error });
          notify.success(res.data!.alreadyMember ? `You are already in ${res.data!.name}` : `You joined ${res.data!.name}`, {
            description: "Courses for this group now appear in your catalog.",
            action: { label: "View courses", onClick: () => router.push("/courses") },
          });
          setCode("");
        });
      }}
    >
      <label className="sr-only" htmlFor="join-code">
        Invite code
      </label>
      <Input
        id="join-code"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        placeholder="Invite code, e.g. PARTNER27"
        autoCapitalize="characters"
        autoComplete="off"
        className="font-ui font-semibold tracking-[0.12em] uppercase placeholder:font-normal placeholder:tracking-normal placeholder:normal-case sm:max-w-xs"
      />
      <Button type="submit" variant="secondary" size="lg" loading={pending} disabled={code.trim().length < 4}>
        <Users aria-hidden /> Join group
      </Button>
    </form>
  );
}

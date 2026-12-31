"use client";

import { useActionState, useEffect, useState } from "react";
import { completeProfile } from "@/app/actions/profile";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, keepValues } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { HostAgencyInput } from "@/components/host-agency-input";
import { keepPage } from "@/lib/keep-page";
import { PICTURE_MAX_BYTES } from "@/lib/media";
import { AGENCY_MODELS, CONSORTIA, HOST_AGENCY_TYPE, OTHER, PARTNER_TYPES, type AnswerKey, type ProfileAnswers } from "@/lib/hub/profile-requirements";

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

function YesNo({ name, label, value, onChange, error }: { name: string; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <fieldset className="space-y-2" aria-invalid={!!error}>
      <legend className="block font-ui text-[15px] font-semibold text-ink">{label}</legend>
      <div className="flex gap-3">
        {(["yes", "no"] as const).map((v) => (
          <label
            key={v}
            className="flex min-h-12 flex-1 cursor-pointer items-center gap-3 rounded-md border border-control bg-card px-4 has-checked:border-ink has-checked:shadow-[0_0_0_1px_var(--xm-ink)] sm:flex-none sm:min-w-32"
          >
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="size-5 accent-primary" />
            <span className="font-ui text-[16px] font-semibold text-ink">{v === "yes" ? "Yes" : "No"}</span>
          </label>
        ))}
      </div>
      {error ? (
        <p className="text-[15px] text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-7 first:border-t-0 first:pt-0">
      <h2 className="mb-5 font-ui text-[18px] font-semibold text-ink">{title}</h2>
      <div className="grid gap-5 md:grid-cols-2">{children}</div>
    </section>
  );
}

export function ProfileCompleteForm({
  ask,
  draft,
  hostAgencies,
  next,
  userId,
  hostUnsure,
}: {
  ask: AnswerKey[];
  draft: ProfileAnswers;
  hostAgencies: string[];
  next: string;
  userId: string;
  /** At sign-up the advisor answered "Not sure" to the host agency question: it is asked again here, with a word of help. */
  hostUnsure?: boolean;
}) {
  const [state, action, pending] = useActionState(keepPage(completeProfile), undefined);
  // An error stays until its question is answered again, not until the next send.
  const [edited, setEdited] = useState<{ since: typeof state; keys: string[] }>({ since: state, keys: [] });
  const editedKeys = edited.since === state ? edited.keys : [];
  const fe = Object.fromEntries(Object.entries(state?.fieldErrors ?? {}).filter(([k]) => !editedKeys.includes(k)));
  const markEdited = (name: string) => {
    const key = name === "consortium_other" ? "consortium" : name;
    if (key && !editedKeys.includes(key)) setEdited({ since: state, keys: [...editedKeys, key] });
  };
  const has = (k: AnswerKey) => ask.includes(k);
  // A host agency registering as itself is not asked which host agency it belongs to.
  const [partner, setPartner] = useState(draft.partner_type ?? "");
  const isHostAgency = partner === HOST_AGENCY_TYPE;
  const [host, setHost] = useState(draft.host_affiliated ?? "");
  const [hostName, setHostName] = useState(draft.host_agency ?? "");
  const [cons, setCons] = useState(draft.consortium_affiliated ?? "");
  const [lic, setLic] = useState(draft.seller_license_required ?? "");
  const knownConsortium = draft.consortium && (CONSORTIA as readonly string[]).includes(draft.consortium);
  const [consortium, setConsortium] = useState(draft.consortium ? (knownConsortium ? draft.consortium : OTHER) : "");
  const [logo, setLogo] = useState<{ path: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (state?.error) notify.error("Your profile is not complete yet", { description: state.error });
  }, [state]);

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) return void notify.error("Use a PNG, JPG or WebP image");
    if (file.size > PICTURE_MAX_BYTES) return void notify.error(`The logo must be under ${PICTURE_MAX_BYTES / 1024 ** 2} MB`);
    setUploading(true);
    try {
      const webp = await (await import("@/lib/to-webp")).toWebp(file);
      const path = `${userId}/logo-${Date.now()}.webp`;
      const { error } = await createClient().storage.from("agent-logos").upload(path, webp, { contentType: webp.type });
      if (error) throw error;
      setLogo({ path, name: file.name });
    } catch {
      notify.error("The logo was not uploaded", { description: "You can send the form without it." });
    } finally {
      setUploading(false);
    }
  }

  const about = (["partner_type", "company", "job_title", "agency_model"] as const).some(has);
  const contact = (["phone", "mobile", "website", "linkedin"] as const).some(has);
  const affiliations = (["host_affiliated", "host_agency", "consortium_affiliated", "consortium"] as const).some(has);
  const credentials = (["iata", "true_number", "clia", "arc", "seller_license_required", "license_number"] as const).some(has);

  return (
    <form action={action} onSubmit={keepValues(action)} onChange={(e) => markEdited((e.target as unknown as { name?: string }).name ?? "")} noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {/* The questions on this page, so the server knows what it may require if Zoho cannot be read when the form is sent. */}
      <input type="hidden" name="asked" value={ask.join(",")} />
      {logo ? <input type="hidden" name="logo_path" value={logo.path} /> : null}

      {about ? (
        <Group title="About your business">
          {has("partner_type") ? (
            <Field label="What best describes you?" htmlFor="partner_type" error={fe.partner_type}>
              <NativeSelect id="partner_type" name="partner_type" value={partner} onChange={(e) => setPartner(e.target.value)} aria-invalid={!!fe.partner_type}>
                <option value="">Choose one</option>
                {PARTNER_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          {has("agency_model") ? (
            <Field label="Where do you work from?" htmlFor="agency_model" error={fe.agency_model}>
              <NativeSelect id="agency_model" name="agency_model" defaultValue={draft.agency_model ?? ""} aria-invalid={!!fe.agency_model}>
                <option value="">Choose one</option>
                {AGENCY_MODELS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          {has("company") ? (
            <Field label="Company name" htmlFor="company" error={fe.company} hint="Your own agency or business name, as on your invoices.">
              <Input id="company" name="company" defaultValue={draft.company ?? ""} autoComplete="organization" maxLength={200} aria-invalid={!!fe.company} />
            </Field>
          ) : null}
          {has("job_title") ? (
            <Field label="Job title" htmlFor="job_title" error={fe.job_title} optional>
              <Input id="job_title" name="job_title" defaultValue={draft.job_title ?? ""} autoComplete="organization-title" maxLength={100} />
            </Field>
          ) : null}
        </Group>
      ) : null}

      {contact ? (
        <Group title="How to reach you">
          {has("phone") ? (
            <Field label="Phone" htmlFor="phone" error={fe.phone} hint="With country code, like +1 305 555 0100.">
              <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={draft.phone ?? ""} autoComplete="tel" aria-invalid={!!fe.phone} />
            </Field>
          ) : null}
          {has("mobile") ? (
            <Field label="Mobile" htmlFor="mobile" error={fe.mobile} optional hint="Only if it is different from your phone.">
              <Input id="mobile" name="mobile" type="tel" inputMode="tel" defaultValue={draft.mobile ?? ""} autoComplete="mobile tel" aria-invalid={!!fe.mobile} />
            </Field>
          ) : null}
          {has("website") ? (
            <Field label="Website or social page" htmlFor="website" error={fe.website} optional hint="Your site, Instagram or Facebook page.">
              <Input id="website" name="website" inputMode="url" defaultValue={draft.website ?? ""} placeholder="youragency.com" autoComplete="url" aria-invalid={!!fe.website} />
            </Field>
          ) : null}
          {has("linkedin") ? (
            <Field label="LinkedIn" htmlFor="linkedin" error={fe.linkedin} optional hint="The link to your page. Leave it empty if you have none.">
              <Input id="linkedin" name="linkedin" inputMode="url" defaultValue={draft.linkedin ?? ""} placeholder="linkedin.com/in/yourname" aria-invalid={!!fe.linkedin} />
            </Field>
          ) : null}
        </Group>
      ) : null}

      {affiliations ? (
        <Group title="Host agency and consortium">
          {has("host_affiliated") && !isHostAgency ? (
            <div className="md:col-span-2">
              <YesNo name="host_affiliated" label="Are you affiliated to a host agency?" value={host} onChange={setHost} error={fe.host_affiliated} />
              {hostUnsure && !host ? (
                <p className="mt-2 text-[15px] text-muted" data-host-unsure>
                  You were not sure when you signed up. A host agency is a larger agency whose credentials you book under and that pays your commission. If you book with your own credentials, or your employer&rsquo;s, choose No.
                </p>
              ) : null}
            </div>
          ) : null}
          {has("host_agency") && !isHostAgency && (host === "yes" || !has("host_affiliated")) ? (
            <Field
              label="Host agency"
              htmlFor="host_agency"
              error={fe.host_agency}
              className="md:col-span-2"
              hint={hostAgencies.length ? "Type the first letters and pick yours from the list. Not there? Type its full name and we will add it." : "Type its full name."}
            >
              <HostAgencyInput id="host_agency" name="host_agency" value={hostName} onChange={setHostName} agencies={hostAgencies} invalid={!!fe.host_agency} />
            </Field>
          ) : null}
          {has("consortium_affiliated") ? (
            <div className="md:col-span-2">
              <YesNo name="consortium_affiliated" label="Are you affiliated to a consortium?" value={cons} onChange={setCons} error={fe.consortium_affiliated} />
            </div>
          ) : null}
          {has("consortium") && (cons === "yes" || !has("consortium_affiliated")) ? (
            <>
              <Field label="Consortium" htmlFor="consortium" error={consortium === OTHER ? undefined : fe.consortium}>
                <NativeSelect id="consortium" name="consortium" value={consortium} onChange={(e) => setConsortium(e.target.value)} aria-invalid={!!fe.consortium && consortium !== OTHER}>
                  <option value="">Choose one</option>
                  {CONSORTIA.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                  <option value={OTHER}>Another one</option>
                </NativeSelect>
              </Field>
              {consortium === OTHER ? (
                <Field label="Consortium name" htmlFor="consortium_other" error={fe.consortium}>
                  <Input id="consortium_other" name="consortium_other" defaultValue={knownConsortium ? "" : (draft.consortium ?? "")} maxLength={200} aria-invalid={!!fe.consortium} />
                </Field>
              ) : null}
            </>
          ) : null}
        </Group>
      ) : null}

      {credentials ? (
        <Group title="Accreditation and licence">
          {(
            [
              ["iata", "IATA number"],
              ["clia", "CLIA number"],
              ["arc", "ARC number"],
              ["true_number", "TRUE number"],
            ] as const
          ).map(([key, label]) =>
            has(key) ? (
              <Field key={key} label={label} htmlFor={key} error={fe[key]} optional>
                <Input id={key} name={key} defaultValue={draft[key] ?? ""} autoComplete="off" maxLength={40} />
              </Field>
            ) : null,
          )}
          {has("seller_license_required") ? (
            <div className="md:col-span-2">
              <YesNo
                name="seller_license_required"
                label="Does your state require a seller of travel licence?"
                value={lic}
                onChange={setLic}
                error={fe.seller_license_required}
              />
            </div>
          ) : null}
          {has("license_number") && (lic === "yes" || !has("seller_license_required")) ? (
            <Field label="Licence number" htmlFor="license_number" error={fe.license_number} hint="Include the state, like CST 2012345-40 (California).">
              <Input id="license_number" name="license_number" defaultValue={draft.license_number ?? ""} autoComplete="off" maxLength={120} aria-invalid={!!fe.license_number} />
            </Field>
          ) : null}
        </Group>
      ) : null}

      <Group title="A little more">
        {has("cr_sales") ? (
          <Field label="Your Costa Rica sales per year" htmlFor="cr_sales" error={fe.cr_sales} optional hint="A rough figure is fine. New to Costa Rica? Say so.">
            <Input id="cr_sales" name="cr_sales" defaultValue={draft.cr_sales ?? ""} maxLength={120} />
          </Field>
        ) : null}
        <Field label="Your logo" htmlFor="logo" optional hint={logo ? `Uploaded: ${logo.name}` : "PNG, JPG or WebP, up to 40 MB. We use it on co-branded material."}>
          <Input
            id="logo"
            type="file"
            accept={LOGO_TYPES.join(",")}
            disabled={uploading}
            onChange={(e) => uploadLogo(e.target.files?.[0])}
            className="h-auto py-3 file:mr-3 file:rounded-md file:border-0 file:bg-sunken file:px-3 file:py-1.5 file:font-ui file:text-[15px] file:font-semibold"
          />
        </Field>
      </Group>

      <Button type="submit" size="lg" loading={pending} disabled={uploading}>
        {uploading ? "Uploading your logo" : "Complete my profile"}
      </Button>
    </form>
  );
}

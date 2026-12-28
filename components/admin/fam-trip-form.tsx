"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Globe, Users } from "lucide-react";
import { saveFamTrip } from "@/app/actions/hub-admin";
import { Editor, MoreOptions } from "@/components/admin/editor";
import { InterestForm, PhotoField, SlugField, StatusField, TextField, TitleField, useSlug, type Status } from "@/components/admin/hub-form-bits";
import { Uploader } from "@/components/admin/uploader";
import { Checkbox, Field, Input, Radio, RadioGroup, Textarea } from "@/components/ui/form";
import { FAM_SEGMENTS } from "@/lib/hub/fam";
import type { Tables } from "@/lib/database.types";
import { cn } from "@/lib/utils";

type FamTrip = Tables<"hub_fam_trips">;
type Segment = "classic" | "luxury" | "romance" | "wellness" | "adventure" | "family" | "groups" | "business";
type Audience = "open" | "groups";
export type GroupOption = { id: string; name: string; members: number };

/** Where the server's names and the fields' ids differ. */
const IDS: Record<string, string> = { timing_label: "timing", group_ids: "trip-groups" };

export function FamTripForm({ item, groups, groupIds: initialGroupIds = [] }: { item?: FamTrip; groups: GroupOption[]; groupIds?: string[] }) {
  const router = useRouter();
  const s = useSlug(item?.title ?? "", item?.slug ?? "", Boolean(item));
  const [timing, setTiming] = useState(item?.timing_label ?? "");
  const [startsOn, setStartsOn] = useState(item?.starts_on ?? "");
  const [nights, setNights] = useState(item ? String(item.nights) : "6");
  const [regions, setRegions] = useState(item?.regions.join(", ") ?? "");
  const [segments, setSegments] = useState<Segment[]>((item?.segments as Segment[]) ?? []);
  const [summary, setSummary] = useState(item?.summary ?? "");
  const [expect, setExpect] = useState(item?.expect ?? "");
  const [body, setBody] = useState<unknown>(item?.body ?? null);
  const [image, setImage] = useState<string | null>(item?.image_key ?? null);
  const [imageAlt, setImageAlt] = useState(item?.image_alt ?? "");
  const [ctaUrl, setCtaUrl] = useState(item?.cta_url ?? "");
  const [ctaLabel, setCtaLabel] = useState(item?.cta_label ?? "Register interest");
  const [file, setFile] = useState<{ key: string; name: string; size: number | null } | null>(
    item?.file_key ? { key: item.file_key, name: item.file_name ?? "itinerary.pdf", size: item.file_size ?? null } : null,
  );
  const [audience, setAudience] = useState<Audience>((item?.audience as Audience) ?? "open");
  const [groupIds, setGroupIds] = useState<string[]>(initialGroupIds);
  const [cost, setCost] = useState(item?.advisor_cost ?? "");
  const [applyNote, setApplyNote] = useState(item?.apply_note ?? "");
  const [deadline, setDeadline] = useState(item?.apply_deadline ?? "");
  const [spots, setSpots] = useState(item?.spots ? String(item.spots) : "");
  const [spotsLeft, setSpotsLeft] = useState(item?.spots_left_note ?? "");
  const [status, setStatus] = useState<Status>(item?.status ?? "draft");

  return (
    <Editor
      values={{
        title: s.title,
        slug: s.slug,
        timing_label: timing,
        starts_on: startsOn,
        nights: Number(nights),
        regions: regions.split(",").map((x) => x.trim()).filter(Boolean),
        segments,
        summary,
        expect,
        body,
        image_key: image,
        image_alt: imageAlt,
        cta_url: ctaUrl,
        cta_label: ctaLabel,
        file_key: file?.key ?? null,
        file_name: file?.name ?? null,
        file_size: file?.size ?? null,
        audience,
        group_ids: audience === "groups" ? groupIds : [],
        advisor_cost: cost,
        apply_note: applyNote,
        apply_deadline: deadline,
        spots,
        spots_left_note: spotsLeft,
        status,
      }}
      openedAt={item?.updated_at}
      save={(v, openedAt) => saveFamTrip(item?.id ?? null, v, openedAt)}
      saveLabel={item ? "Save trip" : "Create trip"}
      done={item ? "Trip saved" : "Trip created"}
      onSaved={(data) => !item && data && router.push(`/admin/fam-trips/${data.id}`)}
      idOf={(name) => IDS[name.split(".")[0]] ?? name}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <div className="space-y-5">
        <TitleField s={s} />
        <Field label="Summary" htmlFor="summary" hint="One line on the card, and the start of the page.">
          <Textarea id="summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={600} required />
        </Field>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Nights" htmlFor="nights">
            <Input id="nights" type="number" min={1} max={30} inputMode="numeric" value={nights} onChange={(e) => setNights(e.target.value)} required />
          </Field>
          <Field label="Start date" htmlFor="starts_on" optional hint="The day after, advisors no longer see the trip.">
            <Input id="starts_on" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          </Field>
          <Field label="When" htmlFor="timing" optional hint="In words: “Nov 2026”. Empty: “Dates to be confirmed”.">
            <Input id="timing" value={timing} onChange={(e) => setTiming(e.target.value)} maxLength={40} />
          </Field>
        </div>
        <Field label="Regions" htmlFor="regions" optional hint="Separate with commas: Guanacaste, Arenal.">
          <Input id="regions" value={regions} onChange={(e) => setRegions(e.target.value)} />
        </Field>
        <TextField label="The details" name="Trip details" value={body} onChange={setBody} />
        <StatusField value={status} onChange={setStatus} />
        <MoreOptions
          inside={{
            "Who can apply": audience === "groups",
            "Interest form": Boolean(ctaUrl),
            "Cost, deadline and spots": Boolean(cost || applyNote || deadline || spots || spotsLeft),
            "Who it is for": segments.length > 0,
            "What to expect": Boolean(expect),
            "Photo description": Boolean(imageAlt),
            "Web address": false,
          }}
        >
          <fieldset>
            <legend className="font-ui text-[15px] font-semibold text-ink">Who can apply</legend>
            <RadioGroup value={audience} onValueChange={(v) => setAudience(v as Audience)} className="mt-2 grid gap-3 md:grid-cols-2">
              {[
                { id: "open" as const, icon: Globe, title: "All agents", body: "Anyone signed in can open the interest form." },
                { id: "groups" as const, icon: Users, title: "Only agents in these groups", body: "Everyone sees the trip. Only these groups get the form." },
              ].map((o) => (
                <label
                  key={o.id}
                  className={cn(
                    "flex cursor-pointer gap-3 rounded-md border-2 p-4 transition-colors duration-120",
                    audience === o.id ? "border-primary bg-primary/5" : "border-line hover:border-ink",
                  )}
                >
                  <Radio value={o.id} className="mt-0.5" />
                  <span>
                    <span className="flex items-center gap-2 font-ui text-[15px] font-semibold text-ink">
                      <o.icon aria-hidden className="size-4 stroke-[2] text-muted" /> {o.title}
                    </span>
                    <span className="block text-[15px] text-muted">{o.body}</span>
                  </span>
                </label>
              ))}
            </RadioGroup>
            {audience === "groups" ? (
              <div id="trip-groups" tabIndex={-1} className="mt-4 rounded-md border border-line p-4 aria-[invalid=true]:border-danger">
                <p className="mb-3 font-ui text-[15px] font-semibold text-ink">Groups that can apply</p>
                {groups.length ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {groups.map((g) => (
                      <label key={g.id} className="flex min-h-11 items-center gap-3 rounded-md bg-page px-3 py-2.5 text-[15px]">
                        <Checkbox
                          checked={groupIds.includes(g.id)}
                          onCheckedChange={(c) => setGroupIds((ids) => (c === true ? [...ids, g.id] : ids.filter((x) => x !== g.id)))}
                        />
                        <span className="flex-1 text-ink">{g.name}</span>
                        <span className="text-[15px] text-muted">{g.members} members</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-[15px] text-muted">No groups yet.</p>
                )}
                <p className="mt-3 text-[15px] text-muted">
                  Add advisors to a group, or send them its invite link, in{" "}
                  <Link href="/admin/groups" className="xm-link">
                    Groups
                  </Link>
                  .
                </p>
              </div>
            ) : null}
          </fieldset>
          <InterestForm
            url={ctaUrl}
            onUrl={setCtaUrl}
            label={ctaLabel}
            onLabel={setCtaLabel}
            hint="A Zoho form. The advisor’s name and email are filled in for them. Empty: they email sales@travelxm.com."
          />
          <div data-fam-apply className="space-y-5">
            <Field label="Cost to the advisor" htmlFor="advisor_cost" optional hint="As advisors read it: “$1,200 per person, land only”.">
              <Input id="advisor_cost" value={cost} onChange={(e) => setCost(e.target.value)} maxLength={160} autoComplete="off" />
            </Field>
            <Field label="Who can apply, in words" htmlFor="apply_note" optional hint="Only a text for advisors: “Advisors who sold at least one Costa Rica trip this year.”">
              <Textarea id="apply_note" rows={2} value={applyNote} onChange={(e) => setApplyNote(e.target.value)} maxLength={300} />
            </Field>
            <div className="grid gap-5 sm:grid-cols-3">
              <Field label="Last day to apply" htmlFor="apply_deadline" optional hint="After it, advisors see “Applications closed”.">
                <Input id="apply_deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
              </Field>
              <Field label="Spots" htmlFor="spots" optional hint="How many advisors the trip takes.">
                <Input id="spots" type="number" min={1} max={500} inputMode="numeric" value={spots} onChange={(e) => setSpots(e.target.value)} />
              </Field>
              <Field label="Spots left" htmlFor="spots_left_note" optional hint="Your own words: “3 left”. The Hub does not count.">
                <Input id="spots_left_note" value={spotsLeft} onChange={(e) => setSpotsLeft(e.target.value)} maxLength={80} autoComplete="off" />
              </Field>
            </div>
          </div>
          <fieldset>
            <legend className="font-ui text-[15px] font-semibold text-ink">Who it is for</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {FAM_SEGMENTS.map((seg) => {
                const on = segments.includes(seg.key as Segment);
                return (
                  <label key={seg.key} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line bg-card px-3">
                    <Checkbox checked={on} onCheckedChange={(c) => setSegments((cur) => (c === true ? [...cur, seg.key as Segment] : cur.filter((k) => k !== seg.key)))} />
                    <span className="text-[15px] text-ink">{seg.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <Field label="What advisors can expect" htmlFor="expect" optional>
            <Textarea id="expect" rows={3} value={expect} onChange={(e) => setExpect(e.target.value)} maxLength={1000} />
          </Field>
          <Field label="Photo description" htmlFor="image_alt" optional hint="What is in the photo, for people who cannot see it.">
            <Input id="image_alt" value={imageAlt} onChange={(e) => setImageAlt(e.target.value)} maxLength={200} />
          </Field>
          <SlugField s={s} base="/fam-trips" />
        </MoreOptions>
      </div>
      <div className="space-y-5">
        <PhotoField value={image} onChange={setImage} scope="fam-trips" label="Trip photo" hint="Landscape JPG or WebP, at least 1600 px wide." slotLabel="Trip photo" />
        <Uploader
          kind="document"
          scope="fam-trips"
          label="Itinerary PDF"
          hint="Everyone who can see the trip can open it. Up to 200 MB."
          current={file}
          onUploaded={(u) => setFile({ key: u.key, name: u.name, size: u.size })}
          onClear={() => setFile(null)}
        />
      </div>
    </Editor>
  );
}

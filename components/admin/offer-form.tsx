"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveOffer } from "@/app/actions/hub-admin";
import { Editor, MoreOptions } from "@/components/admin/editor";
import { InterestForm, PhotoField, SlugField, StatusField, TextField, TitleField, useSlug, type Status } from "@/components/admin/hub-form-bits";
import { Uploader } from "@/components/admin/uploader";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import type { Tables } from "@/lib/database.types";
import { parseList } from "@/lib/hub/selling";

type Offer = Tables<"hub_offers">;

export type CourseOption = { id: string; title: string };

/** Where the server's names and the fields' ids differ. */
const IDS: Record<string, string> = {
  link_url: "link",
  nights: "offer_nights",
  places: "offer_places",
  ideal_client: "offer_ideal_client",
  included: "offer_included",
  not_included: "offer_not_included",
  course_id: "offer_course",
};

export function OfferForm({ item, courses = [] }: { item?: Offer; courses?: CourseOption[] }) {
  const router = useRouter();
  const s = useSlug(item?.title ?? "", item?.slug ?? "", Boolean(item));
  const [excerpt, setExcerpt] = useState(item?.excerpt ?? "");
  const [body, setBody] = useState<unknown>(item?.body ?? null);
  const [image, setImage] = useState<string | null>(item?.image_key ?? null);
  const [from, setFrom] = useState(item?.valid_from ?? "");
  const [until, setUntil] = useState(item?.valid_until ?? "");
  const [file, setFile] = useState<{ key: string; name: string; size: number | null } | null>(
    item?.file_key ? { key: item.file_key, name: item.file_name ?? item.file_key.split("/").pop() ?? item.file_key, size: item.file_size ?? null } : null,
  );
  const [link, setLink] = useState(item?.link_url ?? "");
  const [ctaUrl, setCtaUrl] = useState(item?.cta_url ?? "");
  const [ctaLabel, setCtaLabel] = useState(item?.cta_label ?? "");
  const [nights, setNights] = useState(item?.nights ? String(item.nights) : "");
  const [places, setPlaces] = useState(item?.places.join(", ") ?? "");
  const [idealClient, setIdealClient] = useState(item?.ideal_client ?? "");
  const [included, setIncluded] = useState(item?.included.join("\n") ?? "");
  const [notIncluded, setNotIncluded] = useState(item?.not_included.join("\n") ?? "");
  const [courseId, setCourseId] = useState(item?.course_id ?? "");
  const [status, setStatus] = useState<Status>(item?.status ?? "draft");

  return (
    <Editor
      values={{
        title: s.title,
        slug: s.slug,
        excerpt,
        body,
        image_key: image,
        valid_from: from,
        valid_until: until,
        file_key: file?.key ?? null,
        file_name: file?.name ?? null,
        file_size: file?.size ?? null,
        link_url: link,
        cta_url: ctaUrl,
        cta_label: ctaLabel,
        nights,
        places: parseList(places, "comma"),
        ideal_client: idealClient,
        included: parseList(included),
        not_included: parseList(notIncluded),
        course_id: courseId,
        status,
      }}
      openedAt={item?.updated_at}
      save={(v, openedAt) => saveOffer(item?.id ?? null, v, openedAt)}
      saveLabel={item ? "Save offer" : "Create offer"}
      done={item ? "Offer saved" : "Offer created"}
      onSaved={(data) => !item && data && router.push(`/admin/offers/${data.id}`)}
      idOf={(name) => IDS[name.split(".")[0]] ?? name}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <div className="space-y-5">
        <TitleField s={s} />
        <Field label="Short description" htmlFor="excerpt" optional hint="One or two lines on the card.">
          <Textarea id="excerpt" rows={2} value={excerpt} onChange={(e) => setExcerpt(e.target.value)} maxLength={300} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Starts" htmlFor="valid_from" optional hint="Advisors see it from this day.">
            <Input id="valid_from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Ends" htmlFor="valid_until" optional hint="The last day advisors see it.">
            <Input id="valid_until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
        </div>
        <TextField label="The offer" name="Offer details" value={body} onChange={setBody} />
        <StatusField value={status} onChange={setStatus} />
        <MoreOptions
          inside={{
            "For the advisor’s pitch": Boolean(nights || places || idealClient || included || notIncluded || courseId),
            "Web link": Boolean(link),
            "Interest form": Boolean(ctaUrl || ctaLabel),
            "Web address": false,
          }}
        >
          <div data-offer-pitch className="space-y-5">
            <p className="text-[15px] text-muted">For the advisor’s pitch: they only see the parts you fill in. “Request a quote for this” starts with the nights and places.</p>
            <div className="grid gap-5 sm:grid-cols-[160px_minmax(0,1fr)]">
              <Field label="Nights" htmlFor="offer_nights" optional>
                <Input id="offer_nights" type="number" min={1} max={60} inputMode="numeric" value={nights} onChange={(e) => setNights(e.target.value)} />
              </Field>
              <Field label="Places" htmlFor="offer_places" optional hint="Separate with commas: Arenal, Manuel Antonio.">
                <Input id="offer_places" value={places} onChange={(e) => setPlaces(e.target.value)} autoComplete="off" />
              </Field>
            </div>
            <Field label="Who it suits" htmlFor="offer_ideal_client" optional hint="For example: “Couples who want nature and beach in one short trip.”">
              <Textarea id="offer_ideal_client" rows={2} value={idealClient} onChange={(e) => setIdealClient(e.target.value)} maxLength={400} />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="What is included" htmlFor="offer_included" optional hint="One per line.">
                <Textarea id="offer_included" rows={5} value={included} onChange={(e) => setIncluded(e.target.value)} />
              </Field>
              <Field label="What is not included" htmlFor="offer_not_included" optional hint="One per line, e.g. International flights.">
                <Textarea id="offer_not_included" rows={5} value={notIncluded} onChange={(e) => setNotIncluded(e.target.value)} />
              </Field>
            </div>
            <Field label="Suggest this offer after a masterclass" htmlFor="offer_course" optional hint="Advisors who finish it see this offer as their next step.">
              <NativeSelect id="offer_course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                <option value="">No masterclass</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label="Web link" htmlFor="link" optional hint="A page with more about the offer.">
            <Input id="link" type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} />
          </Field>
          <InterestForm url={ctaUrl} onUrl={setCtaUrl} label={ctaLabel} onLabel={setCtaLabel} labelHint="Empty: “I’m interested”." />
          <SlugField s={s} base="/offers" />
        </MoreOptions>
      </div>
      <div className="space-y-5">
        <PhotoField value={image} onChange={setImage} scope="offers" label="Offer photo" hint="Landscape JPG or WebP, at least 1600 px wide." slotLabel="Offer photo" />
        <Uploader
          kind="document"
          scope="offers"
          label="PDF or flyer image"
          hint="A PDF or a picture (JPG, PNG or WebP), up to 200 MB."
          current={file}
          onUploaded={(u) => setFile({ key: u.key, name: u.name, size: u.size })}
          onClear={() => setFile(null)}
        />
      </div>
    </Editor>
  );
}

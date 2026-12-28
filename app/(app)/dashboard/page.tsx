import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Award, ChevronRight, MessagesSquare, PlayCircle, Plus } from "lucide-react";
import { isStaff, requireViewer } from "@/lib/auth";
import { getCatalog, getCourseDetail } from "@/lib/queries";
import { countBooks, listCurrentOffers, listFamTrips } from "@/lib/hub/queries";
import { listOpenQuotes } from "@/lib/hub/quotes";
import { QUOTE_STAGES, isQuoteStatus } from "@/lib/hub/quote-stages";
import { StageBadge } from "@/components/quotes/quote-bits";
import { famTripTiming } from "@/lib/hub/fam";
import { bannerShows, homeSectionDef, liveSlides, type HomeSectionId } from "@/lib/hub/home";
import { getFirstSteps } from "@/lib/hub/tour-state";
import { hubToday } from "@/lib/hub/today";
import { getHomeSettings } from "@/lib/hub/home-settings";
import { getCommissionLine } from "@/lib/hub/commission-line";
import { CommissionLine } from "@/components/hub/commission-line";
import { HomePicture } from "@/components/hub/home-picture";
import { lessonHref, nextLesson } from "@/lib/course";
import { orNull } from "@/lib/or-null";
import { HOME_MODULES, HUB_TOOLS } from "@/components/shell/nav-config";
import { Page } from "@/components/shell/app-shell";
import { Tour } from "@/components/shell/tour";
import { GettingStarted } from "@/components/hub/getting-started";
import { HomeFrame } from "@/components/hub/home-frame";
import { ModuleTile } from "@/components/hub/module-tile";
import { SectionError } from "@/components/hub/states";
import { Button } from "@/components/ui/button";
import { Badge, ProgressBar } from "@/components/ui/surface";
import { firstName, formatShortDate } from "@/lib/utils";
import { ScrollRail } from "@/components/ui/scroll-rail";

export const metadata: Metadata = { title: "Home" };

function SectionTitle({ id, title, href, label }: { id: string; title: string; href: string; label: string }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h2 id={id} className="xm-title-sm">
        {title}
      </h2>
      <Link href={href} aria-label={label} className="inline-flex min-h-11 shrink-0 items-center font-ui text-[16px] font-semibold text-link hover:text-link-hover">
        See all
      </Link>
    </div>
  );
}

export default async function DashboardPage() {
  const viewer = await requireViewer();
  // Asked for alongside everything below. Never fails: without settings Home is the standard one.
  const homeSettings = getHomeSettings();
  const commissionLine = getCommissionLine();
  const [firstSteps, catalog, books, trips, offers, quotes] = await Promise.all([
    getFirstSteps(viewer),
    // Null is a read that failed: its section says so, and the rest of Home still shows.
    orNull("courses", getCatalog(viewer.id)),
    orNull("books", countBooks()),
    orNull("FAM trips", listFamTrips()),
    orNull("offers", listCurrentOffers()),
    // The database decides what is shown: every request for a completed profile, and for anyone else only the ones the team created for them.
    orNull("quotes", listOpenQuotes(viewer.id)),
  ]);

  const inProgress = (catalog ?? [])
    .filter((c) => c.enrollment && !c.enrollment.completed_at)
    .sort((a, b) => (b.enrollment!.last_activity_at ?? b.enrollment!.enrolled_at).localeCompare(a.enrollment!.last_activity_at ?? a.enrollment!.enrolled_at));
  const current = inProgress[0] ?? null;
  const currentDetail = current ? await orNull("course in progress", getCourseDetail(current.slug, viewer.id)) : null;
  const learningFailed = !catalog || (current && !currentDetail);
  const upNext = currentDetail ? nextLesson(currentDetail.modules, currentDetail.enrollment?.last_lesson_id) : null;
  const suggested = current ? null : (catalog?.find((c) => c.featured && !c.enrollment) ?? catalog?.find((c) => !c.enrollment) ?? null);

  const countFor = (id: string) =>
    (id === "learning" ? catalog?.length : id === "fam" ? trips?.length : id === "offers" ? offers?.length : id === "books" ? books : id === "tools" ? HUB_TOOLS.length : null) ?? null;

  // Mid-course: the card continues it. Otherwise it offers one to start.
  const continuing = current && upNext ? { current, upNext } : null;
  const lead = continuing ? current : suggested;
  // Every course done: the learning card says so and points to the next useful thing, instead of disappearing.
  const finishedAll = !!catalog?.length && catalog.every((c) => c.enrollment?.completed_at);
  const commission = await commissionLine;

  const home = await homeSettings;
  // Beside the right banner the page is narrower, so the tiles wait for a wider screen to go three across.
  const tileColumns = bannerShows(home.right) ? "2xl:grid-cols-3" : "xl:grid-cols-3";

  // Home is made of these sections. Admin > Home decides which show and in what order;
  // a section with nothing in it is null and takes no room, whatever the settings say.
  const sections: Record<HomeSectionId, React.ReactNode> = {
    /* The one main action on Home. */
    lead: learningFailed ? (
        <SectionError title="Your courses could not be loaded" />
      ) : lead ? (
        // A calm card in the family of the quote card: a small picture, the course, how far along, one button.
        <section
          aria-label={continuing ? "Continue learning" : "Start learning"}
          data-home-learning={continuing ? "continue" : "start"}
          data-tour="home-learning"
          className="xm-reveal grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-lg bg-card p-5 shadow-card sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-x-5 sm:gap-y-3 md:p-6"
        >
          <span
            data-learning-thumb
            className={`relative block size-16 shrink-0 overflow-hidden rounded-md bg-sunken sm:col-start-1 sm:row-start-1 sm:h-[72px] sm:w-24 ${continuing ? "sm:row-span-2" : ""}`}
          >
            <HomePicture imageKey={lead.cover_key} alt="" kind="course" sizes="96px" />
          </span>
          <div className="min-w-0 sm:col-start-2 sm:row-start-1">
            <h2 className="line-clamp-3 font-ui text-[20px] leading-snug font-semibold break-words text-ink sm:line-clamp-2">{lead.title}</h2>
            {continuing ? (
              <p className="mt-1 line-clamp-1 text-[16px] text-body">Up next: {continuing.upNext.title}</p>
            ) : lead.subtitle ? (
              <p className="mt-1 line-clamp-2 text-[16px] text-body">{lead.subtitle}</p>
            ) : null}
          </div>
          {continuing ? (
            <div data-learning-progress className="col-span-2 flex items-center gap-3 sm:col-span-1 sm:col-start-2 sm:row-start-2 sm:max-w-md">
              <ProgressBar value={continuing.current.enrollment!.progress_pct} label="Course progress" />
              <span className="shrink-0 font-ui text-[15px] font-semibold text-ink tabular-nums">{Math.round(continuing.current.enrollment!.progress_pct)}%</span>
            </div>
          ) : null}
          <Button asChild size="lg" className={`col-span-2 w-full sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:w-auto ${continuing ? "sm:row-span-2" : ""}`}>
            <Link href={continuing ? lessonHref(continuing.current.slug, continuing.upNext.id) : `/courses/${lead.slug}`}>
              <PlayCircle aria-hidden /> {continuing ? "Continue learning" : "Start learning"}
            </Link>
          </Button>
        </section>
      ) : finishedAll ? (
        <section aria-labelledby="finished-heading" data-home-finished className="xm-reveal flex flex-col gap-4 rounded-lg bg-card p-5 shadow-card sm:flex-row sm:items-center sm:gap-5 md:p-6">
          <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-pill bg-toucan text-black">
            <Award className="size-6 stroke-[1.75]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="finished-heading" className="font-ui text-[20px] leading-snug font-semibold text-ink">
              You have finished every {catalog?.length === 1 ? "course" : "masterclass"}
            </h2>
            <p className="mt-1 text-[16px] text-body">
              Well done. {offers?.length ? "Put it to work: see what you can offer your clients right now." : "Put it to work: ask us for a quote for your next client."}
            </p>
            <Link href="/certificates" className="xm-link mt-1 inline-flex min-h-11 items-center text-[16px] font-semibold">
              See your certificates
            </Link>
          </div>
          <Button asChild size="lg" variant="secondary" className="w-full shrink-0 sm:w-auto">
            {offers?.length ? (
              <Link href="/offers">
                See current offers <ArrowRight aria-hidden />
              </Link>
            ) : (
              <Link href="/quotes/new">
                <MessagesSquare aria-hidden /> Quote a trip for a client
              </Link>
            )}
          </Button>
        </section>
      ) : null,

    /* The first thing on the standard Home: a quote for a client. */
    quote_cta: (
      <section aria-labelledby="quote-cta-heading" className="xm-reveal flex flex-col gap-4 rounded-lg bg-card p-5 shadow-card sm:flex-row sm:items-center sm:gap-5 md:p-6">
        <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-pill bg-turquoise/15 text-ink">
          <MessagesSquare className="size-6 stroke-[1.75]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="quote-cta-heading" className="font-ui text-[20px] leading-snug font-semibold text-ink">
            Need a quote for a client?
          </h2>
          <p className="mt-1 text-[16px] text-body">Tell us about the trip. Our team prepares the quote and answers you here and by email.</p>
          <CommissionLine line={commission} className="mt-2" />
        </div>
        <Button asChild size="lg" data-tour="home-quote" className="w-full shrink-0 sm:w-auto">
          <Link href="/quotes/new">
            <Plus aria-hidden /> Request a quote
          </Link>
        </Button>
      </section>
    ),

    /* Every module, one tile each */
    modules: (
      <section aria-labelledby="modules-heading">
        <h2 id="modules-heading" className="sr-only">
          Everything in the Hub
        </h2>
        <ul data-tour="home-modules" className={`grid grid-cols-2 gap-3 md:gap-4 ${tileColumns}`}>
          {HOME_MODULES.map((item) => (
            <li key={item.id}>
              <ModuleTile item={item} count={countFor(item.id)} />
            </li>
          ))}
        </ul>
      </section>
    ),

    quotes: !quotes ? (
        <SectionError title="Your quotes could not be loaded" />
      ) : quotes.length ? (
        <section aria-labelledby="quotes-heading">
          <SectionTitle id="quotes-heading" title="Your quotes" href="/quotes" label="See all your quotes" />
          <ul className="divide-y divide-line">
            {quotes.map((q) => (
              <li key={q.id}>
                <Link href={`/quotes/${q.id}`} className="group flex min-h-[88px] flex-col items-start gap-3 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-full min-w-0 sm:w-auto sm:flex-1">
                    <span className="flex items-baseline gap-2">
                      {q.agent_unread ? <span aria-hidden className="size-2.5 shrink-0 -translate-y-px rounded-pill bg-primary" /> : null}
                      <span className="line-clamp-2 break-words sm:line-clamp-1 font-ui text-[17px] leading-snug font-semibold text-ink">{q.title}</span>
                    </span>
                    <span className="mt-1 block text-[15px] text-muted">{q.agent_unread ? "New from TravelXM. " : ""}{isQuoteStatus(q.status) ? QUOTE_STAGES[q.status].next : ""}</span>
                  </span>
                  <StageBadge status={q.status} />
                  <ChevronRight aria-hidden className="hidden size-5 shrink-0 stroke-[2] text-muted transition-[translate] duration-200 ease-standard group-hover:translate-x-0.5 sm:block" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null,

    fam_trips: !trips ? (
        <SectionError title="FAM trips could not be loaded" />
      ) : trips.length ? (
        <section aria-labelledby="trips-heading">
          <SectionTitle id="trips-heading" title="FAM trips" href="/fam-trips" label="See all FAM trips" />
          {/* Phones scroll sideways with the next trip showing, and "See all" is always there. */}
          <ScrollRail
            as="ul"
            className="scrollbar-none -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 md:mx-0 md:grid md:scroll-px-0 md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0"
          >
            {trips.slice(0, 6).map((t, i) => (
              <li key={t.id} className={`w-[72%] max-w-[300px] shrink-0 snap-start md:w-auto md:max-w-none ${i > 2 ? "md:hidden" : ""}`}>
                <Link href={`/fam-trips/${t.slug}`} className="group relative block aspect-[4/5] overflow-hidden rounded-lg bg-inverse">
                  <div className="xm-veil xm-veil-tall absolute inset-0">
                    <HomePicture imageKey={t.image_key} alt={t.image_alt ?? ""} kind="trip" sizes="(min-width: 768px) 300px, 72vw" zoomOnHover />
                  </div>
                  {/* The same mark the FAM Trips list gives a trip reserved for a group. */}
                  {t.audience === "groups" ? (
                    <span className="absolute top-3 left-3 z-10">
                      <Badge className="bg-white text-ink">Group trip</Badge>
                    </span>
                  ) : null}
                  <span className="absolute inset-x-0 bottom-0 z-10 block p-4">
                    <span className="block font-ui text-[18px] leading-[1.2] font-semibold text-white">{t.title}</span>
                    <span className="mt-1 block text-[15px] text-white/90">
                      {famTripTiming(t)}, {t.nights} nights
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ScrollRail>
        </section>
      ) : null,

    offers: !offers ? (
        <SectionError title="Current offers could not be loaded" />
      ) : offers.length ? (
        <section aria-labelledby="offers-heading">
          <SectionTitle id="offers-heading" title="Current offers" href="/offers" label="See all current offers" />
          <ul className="divide-y divide-line">
            {offers.slice(0, 3).map((o) => (
              <li key={o.id}>
                <Link href={`/offers/${o.slug}`} className="group flex min-h-[96px] items-center gap-4 py-3">
                  <span className="relative block size-[72px] shrink-0 overflow-hidden rounded-md bg-sunken">
                    <HomePicture imageKey={o.image_key} alt="" kind="offer" sizes="72px" zoomOnHover />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block font-ui text-[17px] leading-snug font-semibold text-ink">{o.title}</span>
                    <span className="mt-1 block text-[15px] text-muted">
                      {o.valid_until ? `Until ${formatShortDate(o.valid_until)}` : "No end date"}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 stroke-[2] text-muted transition-[translate] duration-200 ease-standard group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null,
  };

  const shown = home.sections.filter((s) => s.visible && sections[s.id]);

  return (
    // A slide past its "Show until" day (Costa Rica time) is left out here, so it never reaches the browser.
    <HomeFrame slides={liveSlides(home.top, hubToday())} seconds={home.top.seconds} right={home.right} countClicks={!isStaff(viewer.profile)}>
      {/* Under the top banner the page starts closer: the banner already cleared the top of the screen. */}
      <Page className="group-data-[top-banner]/home:pt-6 md:group-data-[top-banner]/home:pt-8">
        {/* The greeting always comes first. */}
        <header className="xm-reveal mb-5 md:mb-7">
          <h1 className="xm-title">Hi {firstName(viewer.profile.full_name)}</h1>
          <p className="xm-lead mt-1.5 text-muted">What would you like to do today?</p>
        </header>

        {firstSteps ? <GettingStarted steps={firstSteps} /> : null}

        {shown.map((s, i) => (
          // The cards sit closer together than the lists, as they always have.
          <div key={s.id} data-home-section={s.id} className={i === 0 ? undefined : homeSectionDef(s.id).kind === "list" ? "mt-10 md:mt-14" : "mt-8 md:mt-10"}>
            {sections[s.id]}
          </div>
        ))}
        <Tour name="hub.home" />
      </Page>
    </HomeFrame>
  );
}

import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { TOURS, tourSide, type Tour, type TourName, type TourSide } from "@/lib/hub/tours";
import { createClient } from "@/lib/supabase/server";
import { formatNumber } from "@/lib/utils";
import { AdminHeader, Kpi, Table, Td, TdMain, Th } from "@/components/admin/ui";

export const metadata: Metadata = { title: "First steps and tours" };

type Result = { tour: string; started: number; finished: number; skipped: number; unfinished: number; stop: string | null; stop_count: number };
type Results = { tours: Result[]; first_steps: { advisors: number; profile: number; masterclass: number; quote: number } };

/** What new advisors have done, and how far people get in the short tours. Counts only, no names. */
export default async function TourResultsPage() {
  await requirePermission("overview");
  const { data, error } = await (await createClient()).rpc("admin_tour_results");
  if (error) throw new Error(error.message);
  const { tours, first_steps: first } = data as unknown as Results;
  const of = (n: number) => (first.advisors ? `${Math.round((100 * n) / first.advisors)}% of ${formatNumber(first.advisors)} advisors` : "No advisors yet");
  const skippedAll = (side: TourSide) => tours.find((t) => t.tour === `${side}.all`)?.started ?? 0;

  return (
    <>
      <AdminHeader
        back={{ href: "/admin/overview", label: "Learning overview" }}
        title="First steps and tours"
        description="What advisors have done so far, and how far people get in the short tours. Test accounts are not counted."
      />

      <section aria-labelledby="first-steps" data-first-steps>
        <h2 id="first-steps" className="mb-4 font-ui text-[20px] font-semibold text-ink">
          Getting started
        </h2>
        <div className="grid gap-3 sm:grid-cols-3 md:gap-4">
          <Kpi label="Finished their profile" value={formatNumber(first.profile)} detail={of(first.profile)} />
          <Kpi label="Opened a masterclass" value={formatNumber(first.masterclass)} detail={of(first.masterclass)} />
          <Kpi label="Requested a quote" value={formatNumber(first.quote)} detail={of(first.quote)} />
        </div>
      </section>

      <Results title="Advisors’ tours" side="hub" tours={tours} skippedAll={skippedAll("hub")} />
      <Results title="The team’s tours" side="admin" tours={tours} skippedAll={skippedAll("admin")} />
    </>
  );
}

function Results({ title, side, tours, skippedAll }: { title: string; side: TourSide; tours: Result[]; skippedAll: number }) {
  // In the order of the menu, as in lib/hub/tours.ts. A tour nobody has started yet is not listed.
  const rows = (Object.entries(TOURS) as [TourName, Tour][]).flatMap(([name, tour]) => {
    const result = tourSide(name) === side && tours.find((t) => t.tour === name);
    return result ? [{ ...result, tour }] : [];
  });
  return (
    <section aria-labelledby={`${side}-tours`} data-tour-results={side} className="mt-10">
      <h2 id={`${side}-tours`} className="font-ui text-[20px] font-semibold text-ink">
        {title}
      </h2>
      <p className="mt-1 mb-4 text-[15px] text-muted">
        {skippedAll ? `${formatNumber(skippedAll)} ${skippedAll === 1 ? "person" : "people"} pressed “Skip all tours”.` : "Nobody has pressed “Skip all tours”."}
      </p>
      {rows.length ? (
        <Table>
          <thead>
            <tr>
              <Th>Tour</Th>
              <Th className="text-right">Started</Th>
              <Th className="text-right">Finished</Th>
              <Th className="text-right">Skipped</Th>
              <Th className="text-right">Left midway</Th>
              <Th>Where most people stop</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const at = r.tour.steps.findIndex((s) => s.at === r.stop);
              return (
                <tr key={r.tour.title} data-tour-row={r.tour.title}>
                  <TdMain>{r.tour.title}</TdMain>
                  <Td className="text-right tabular-nums">{formatNumber(r.started)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.finished)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.skipped)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.unfinished)}</Td>
                  <Td className="min-w-72 text-[15px]">
                    {at < 0 ? "–" : `Step ${at + 1} (${formatNumber(r.stop_count)}): ${r.tour.steps[at].text}`}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      ) : (
        <p className="rounded-lg bg-sunken p-6 text-[15px] text-muted">Nobody has started one yet.</p>
      )}
    </section>
  );
}

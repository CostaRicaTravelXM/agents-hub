import { Suspense } from "react";
import { getViewer, isStaff } from "@/lib/auth";
import { readTours } from "@/lib/hub/tour-state";
import { TOURS, tourDue, tourSide, type Tour as TourText, type TourName } from "@/lib/hub/tours";
import { TourStarter } from "@/components/shell/tour-starter";

async function Due({ name }: { name: TourName }) {
  const viewer = await getViewer();
  // Advisors get the Hub's tours and the team gets Admin's. The team looking at "Agents view" is not shown the advisors'.
  if (!viewer || isStaff(viewer.profile) !== (tourSide(name) === "admin")) return null;
  // First the welcome (the layout sees to it) and the profile; the tours come after.
  if (!isStaff(viewer.profile) && !viewer.profileCompleted) return null;
  const seen = await readTours(viewer.id);
  const due = seen && tourDue(name, seen);
  if (!due) return null;
  const { title, steps, news }: TourText = TOURS[name];
  const from = seen.find((r) => r.tour === name)?.last_step ?? null;
  return due === "news" ? <TourStarter name={name} title={title} steps={[news!]} from={null} note /> : <TourStarter name={name} title={title} steps={steps} from={from} />;
}

/**
 * The short tour of one page (words in lib/hub/tours.ts). Put it once at the end
 * of the page. It never holds the page back, and once the tour was seen nothing
 * of it reaches the browser.
 */
export function Tour({ name }: { name: TourName }) {
  return (
    <Suspense fallback={null}>
      <Due name={name} />
    </Suspense>
  );
}

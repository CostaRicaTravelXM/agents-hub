"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ExternalLink, LayoutGrid, UserRound } from "lucide-react";
import { HUB_NAV, isMoreActive, isNavActive, type HubNavItem } from "@/components/shell/nav-config";
import { MoreSheet } from "@/components/shell/more-sheet";
import { Avatar } from "@/components/shell/user-menu";
import { cn } from "@/lib/utils";

function SidebarLink({ item, active }: { item: HubNavItem; active: boolean }) {
  const Icon = item.icon;
  const className = cn(
    "group flex h-12 items-center gap-3 rounded-pill px-4 font-ui text-[16px] font-semibold whitespace-nowrap transition-[background-color,color,scale] duration-120 ease-standard active:scale-[.98]",
    active ? "bg-ink text-white" : "text-body hover:bg-sunken hover:text-ink",
  );
  const icon = <Icon aria-hidden className={cn("size-5 shrink-0 stroke-[1.75] transition-colors duration-120", active ? "text-white" : "text-muted group-hover:text-ink")} />;
  if (item.external) {
    return (
      <a href={item.href} target="_blank" rel="noopener noreferrer" className={className}>
        {icon}
        <span data-nav-label className="min-w-0 flex-1 truncate">{item.label}</span>
        <ExternalLink aria-hidden className="size-4 shrink-0 stroke-[2] text-muted" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className={className}>
      {icon}
      {item.badge ? (
        <>
          <span data-nav-label className="min-w-0 flex-1 truncate">{item.label}</span>
          <span data-nav-label className={cn("-ml-1 inline-flex h-6 shrink-0 items-center rounded-pill px-2 text-[15px] leading-none font-semibold", active ? "bg-white text-ink" : "bg-primary text-white")}>{item.badge}</span>
        </>
      ) : (
        <span data-nav-label className="min-w-0 truncate">{item.label}</span>
      )}
    </Link>
  );
}

/** The Hub's modules. The team reaches Admin from the "Agents view | Admin" switch above this list. */
export function SidebarNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {HUB_NAV.map((item) => (
        <SidebarLink key={item.id} item={item} active={isNavActive(pathname, item)} />
      ))}
    </nav>
  );
}

const tabClass =
  "relative z-10 flex h-full w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-pill px-1 transition-[color,scale] duration-200 ease-standard active:scale-[.96]";
// leading-[1.35]: `truncate` clips at the line box, so a tighter line cuts the tail of g, p and y.
const tabLabel = "max-w-full truncate font-ui text-[13px] leading-[1.35] font-semibold whitespace-nowrap max-[359px]:text-[12px]";
/** Every tab is the same width: a fifth of the bar, whatever its label. */
const tabItem = "min-w-0";
const TAB_COUNT = 5;
/** How far the white pill sits inside its tab, left and right. None: with equal tabs, "Learning" needs the full width. */
const PILL_INSET = 0;

function tabState(active: boolean) {
  return active ? "text-ink" : "text-white/80 hover:text-white";
}

/**
 * The white pill behind the active tab. All tabs are the same width and the pill is measured
 * from the tab it sits behind, so it is the same size on every tab. It moves when a tab is tapped, before
 * the page has loaded: the edge in the direction of travel leaves first and the other
 * follows, so the pill stretches toward the new tab and settles there.
 */
function TabPill({ index }: { index: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pill, setPill] = useState({ index, dir: 0 });
  // Adjusting state during render, React's pattern for state derived from a changing prop.
  if (pill.index !== index) setPill({ index, dir: pill.index < 0 || index < 0 ? 0 : index > pill.index ? 1 : -1 });
  const [box, setBox] = useState<{ left: number; right: number; moved: boolean } | null>(null);

  useEffect(() => {
    const row = ref.current?.parentElement;
    // The pill is the row's first child, so tab N is child N + 1.
    const tab = index >= 0 ? (row?.children[index + 1] as HTMLElement | undefined) : undefined;
    if (!row || !tab) return;
    let first = true;
    // Fires once on observe (before the first paint) and again whenever the bar or a label changes size.
    const observer = new ResizeObserver(() => {
      const next = { left: tab.offsetLeft + PILL_INSET, right: row.clientWidth - tab.offsetLeft - tab.offsetWidth + PILL_INSET };
      // Only a change of tab glides; a resize or the first measure snaps into place.
      setBox((prev) => (prev && prev.left === next.left && prev.right === next.right ? prev : { ...next, moved: first && prev !== null }));
      first = false;
    });
    observer.observe(row);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [index]);

  const lead = "220ms var(--ease-standard)";
  const trail = "360ms var(--ease-standard) 60ms";
  const glide = pill.dir > 0 ? `right ${lead}, left ${trail}` : pill.dir < 0 ? `left ${lead}, right ${trail}` : "none";
  const at = Math.max(index, 0);
  // Until it is measured (the server's HTML), an even fifth of the bar is close enough.
  const style = box
    ? { left: box.left, right: box.right, transition: box.moved ? glide : "none" }
    : { left: `calc(${(at * 100) / TAB_COUNT}% + ${PILL_INSET}px)`, right: `calc(${((TAB_COUNT - 1 - at) * 100) / TAB_COUNT}% + ${PILL_INSET}px)`, transition: "none" };
  return <span ref={ref} aria-hidden className={cn("absolute inset-y-0 rounded-pill bg-white", index < 0 && "opacity-0")} style={style} />;
}

/**
 * Phones and small tablets: there is no top bar, so the page runs to the top of the
 * screen. A dark bar floats above the page with five labelled tabs.
 * Profile holds the sign out button; everything else is one tap away in "More".
 */
export function BottomTabs({ showAdmin, name, avatarUrl }: { showAdmin: boolean; name: string | null; avatarUrl?: string | null }) {
  const pathname = usePathname();
  const tabs = HUB_NAV.filter((i) => i.mobile === "tab" && i.id !== "profile");
  const profile = HUB_NAV.find((i) => i.id === "profile")!;
  const moreIndex = tabs.length;
  const profileIndex = tabs.length + 1;
  const routeIndex = (() => {
    const tab = tabs.findIndex((item) => isNavActive(pathname, item));
    if (tab >= 0) return tab;
    if (isMoreActive(pathname)) return moreIndex;
    return isNavActive(pathname, profile) ? profileIndex : -1;
  })();
  // A tapped tab lights up straight away; once the new page's path arrives, the route decides again.
  const [tapped, setTapped] = useState<number | null>(null);
  const [path, setPath] = useState(pathname);
  if (path !== pathname) {
    setPath(pathname);
    setTapped(null);
  }
  const shown = tapped ?? routeIndex;
  const tap = (index: number) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || index === routeIndex) return;
    setTapped(index);
  };

  return (
    <nav
      aria-label="Main"
      className="xm-on-dark fixed inset-x-2 bottom-[calc(12px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[520px] rounded-pill bg-ink px-1.5 py-2 shadow-raised sm:inset-x-3 lg:hidden"
    >
      {/* The padding above grew by 4px a side, so the row gives 8px back and the bar keeps its height. */}
      <ul className="relative grid h-[calc(var(--tabbar-h)-8px)] grid-cols-5">
        <TabPill index={shown} />
        {tabs.map((item, i) => {
          const Icon = item.icon;
          return (
            <li key={item.id} className={tabItem}>
              <Link href={item.href} onClick={tap(i)} aria-current={routeIndex === i ? "page" : undefined} className={cn(tabClass, tabState(shown === i))}>
                <Icon aria-hidden className="size-[22px] shrink-0 stroke-[1.75]" />
                <span data-nav-label className={tabLabel}>{item.tabLabel ?? item.label}</span>
              </Link>
            </li>
          );
        })}
        <li className={tabItem}>
          <MoreSheet showAdmin={showAdmin}>
            <button type="button" aria-haspopup="dialog" className={cn(tabClass, tabState(shown === moreIndex))}>
              <LayoutGrid aria-hidden className="size-[22px] shrink-0 stroke-[1.75]" />
              <span data-nav-label className={tabLabel}>More</span>
            </button>
          </MoreSheet>
        </li>
        <li className={tabItem}>
          <Link
            href={profile.href}
            onClick={tap(profileIndex)}
            aria-current={routeIndex === profileIndex ? "page" : undefined}
            className={cn(tabClass, tabState(shown === profileIndex))}
          >
            {avatarUrl ? <Avatar name={name} url={avatarUrl} size={22} /> : <UserRound aria-hidden className="size-[22px] shrink-0 stroke-[1.75]" />}
            <span data-nav-label className={tabLabel}>{profile.label}</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}

"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, CalendarDays, CircleX, Clock, Flag, GripVertical, Undo2, UserRound } from "lucide-react";
import { setQuoting, undoHeld } from "@/app/actions/quote-desk";
import { setQuoteStatus } from "@/app/actions/quotes";
import { QuotingDialog, QuotingNote } from "@/components/quotes/quoting";
import { STAGE_ICONS } from "@/components/quotes/staff-timeline";
import { Avatar } from "@/components/shell/user-menu";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { Badge } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { hasAfterStage } from "@/lib/hub/quote-after";
import { staffCloseKinds } from "@/lib/hub/quote-closing";
import { stageNeeds, type TimelineStatus } from "@/lib/hub/quote-timeline";
import type { BoardCard, BoardColumn, BoardStatus } from "@/lib/hub/quote-board";
import { cn } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";

const small = "relative z-10 inline-flex min-h-11 items-center gap-1.5 rounded-pill px-3 font-ui text-[15px] font-semibold text-ink transition-colors duration-120 ease-standard hover:bg-sunken disabled:opacity-[.42] [&_svg]:size-5 [&_svg]:stroke-[1.75]";

/** The card at the top of its new column, waiting to be sent, before the server has answered. */
function moved(columns: BoardColumn[], { id, to }: { id: number; to: TimelineStatus }): BoardColumn[] {
  const card = columns.flatMap((c) => c.cards).find((c) => c.id === id);
  if (!card) return columns;
  const at = to === "completed" ? (card.status as BoardStatus) : to;
  // Out of Quoting and back in Request, nothing is sent.
  const quiet = card.status === "quoting" && to === "request";
  const next: BoardCard = { ...card, status: at, quoting: null, waiting: null, held: quiet ? null : { undo: null, closing: to === "completed" ? "Completed" : null } };
  return columns.map((c) => {
    const cards = c.cards.filter((x) => x.id !== id);
    return { ...c, cards: c.status === at ? [next, ...cards] : cards, total: c.total + Number(c.status === at) - Number(c.status === card.status) };
  });
}

/**
 * The open requests as columns, one per stage. A card is moved by dragging it
 * (with a mouse from anywhere, with a finger by its handle) or with its "Move"
 * menu. A move that needs details opens the request at that step; any other
 * waits its few minutes like everything the team does, with Undo on the card.
 * On a phone one column shows at a time.
 */
export function QuotesBoard({ columns: saved, canMove, listHref }: { columns: BoardColumn[]; canMove: boolean; /** The list of one stage, for a column with more than it shows; the stage goes at the end. */ listHref: string }) {
  const router = useRouter();
  const [columns, move] = useOptimistic(saved, moved);
  const [pending, startTransition] = useTransition();
  const [picked, setPicked] = useState<BoardStatus>(() => saved.find((c) => c.cards.length)?.status ?? "request");
  /** The card just moved: a phone shows the column it is in, and the keyboard stays on it. */
  const [followed, setFollowed] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  const [drag, setDrag] = useState<{ id: number; over: string | null } | null>(null);
  /** The card whose note is asked for: it starts quoting, or changes its note. */
  const [noting, setNoting] = useState<BoardCard | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const stop = useRef<(() => void) | null>(null);

  const at = columns.find((c) => c.cards.some((x) => x.id === followed))?.status;
  const active = at ?? picked;
  useEffect(() => {
    if (followed) board.current?.querySelector<HTMLElement>(`[data-card="${followed}"] a`)?.focus({ preventScroll: true });
  }, [followed, at]);
  useEffect(() => () => stop.current?.(), []);

  const moveTo = (card: BoardCard, to: TimelineStatus) => {
    if (to === card.status) return;
    if (to === "quoting") {
      if (card.status === "request") return setNoting(card);
      return void notify.error("The request was not moved", { description: "Quoting is for requests that have no quote yet." });
    }
    if (stageNeeds(card.status, to, card.hasProposal)) return router.push(`/admin/quotes/${card.id}?step=${to}`);
    startTransition(async () => {
      move({ id: card.id, to });
      setFollowed(card.id);
      const quiet = card.status === "quoting" && to === "request";
      const r = quiet ? await keepPage(setQuoting)(card.id, false) : await keepPage(setQuoteStatus)(card.id, to);
      if (!r.ok) return void notify.error("The request was not moved", { description: r.error });
      if (quiet) return setSaid(`${card.title}: moved to Request.`);
      setSaid(`${card.title}: moved to ${to === "completed" ? "Completed" : columns.find((c) => c.status === to)?.label}. Waiting to be sent, Undo is on the card.`);
    });
  };
  const undo = (card: BoardCard, heldId: number) =>
    startTransition(async () => {
      setFollowed(card.id);
      const r = await keepPage(undoHeld)(card.id, heldId);
      if (!r.ok) return void notify.error("Not undone", { description: r.error });
      setSaid(`${card.title}: undone. Nothing was sent.`);
    });

  /** Follows the pointer with a copy of the card; the drop goes to the column under it. Escape puts the card back. */
  const grab = (e: React.PointerEvent<HTMLLIElement>, card: BoardCard) => {
    const target = e.target as HTMLElement;
    const handle = target.closest("[data-handle]");
    if (!canMove || pending || e.button !== 0 || !e.isPrimary || stop.current || (!handle && (e.pointerType !== "mouse" || target.closest("button")))) return;
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    const from = { x: e.clientX, y: e.clientY };
    let ghost: HTMLElement | null = null;
    let over: string | null = null;
    let y = from.y;
    let frame = 0;
    // Near the top or bottom of the window the page moves, to reach the other row of columns.
    const scroll = () => {
      const edge = y < 110 ? y - 110 : y > window.innerHeight - 90 ? y - (window.innerHeight - 90) : 0;
      if (edge) window.scrollBy(0, edge / 6);
      frame = requestAnimationFrame(scroll);
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = ev.clientX - from.x;
      const dy = ev.clientY - from.y;
      if (!ghost) {
        if (Math.hypot(dx, dy) < 6) return;
        ghost = el.cloneNode(true) as HTMLElement;
        ghost.setAttribute("aria-hidden", "true");
        ghost.removeAttribute("data-card");
        Object.assign(ghost.style, { position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, zIndex: "60", pointerEvents: "none", boxShadow: "var(--shadow-raised)", listStyle: "none", cursor: "grabbing" });
        document.body.append(ghost);
        document.body.style.userSelect = "none";
        frame = requestAnimationFrame(scroll);
      }
      y = ev.clientY;
      ghost.style.transform = `translate(${dx}px, ${dy}px)`;
      over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-stage]")?.dataset.stage ?? null;
      setDrag((now) => (now?.over === over && now.id === card.id ? now : { id: card.id, over }));
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("keydown", onKey);
      cancelAnimationFrame(frame);
      ghost?.remove();
      document.body.style.userSelect = "";
      stop.current = null;
      setDrag(null);
    };
    // The press that ends a drag is not a press on the card's link.
    const swallowClick = () => {
      const swallow = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (ghost) swallowClick();
      const drop = ghost ? columns.find((c) => c.status === over) : null;
      finish();
      if (drop) moveTo(card, drop.status);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      if (ghost) window.addEventListener("pointerup", swallowClick, { once: true });
      finish();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("keydown", onKey);
    stop.current = finish;
  };

  return (
    <div ref={board} data-board data-tour="quotes-board">
      <p role="status" className="sr-only">
        {said}
      </p>
      <div role="group" aria-label="Stage" className="mb-4 grid grid-cols-2 gap-2 min-[360px]:grid-cols-3 md:hidden">
        {columns.map((c) => {
          const Icon = STAGE_ICONS[c.status];
          return (
            <button
              key={c.status}
              type="button"
              aria-pressed={c.status === active}
              onClick={() => {
                setPicked(c.status);
                setFollowed(null);
              }}
              className={cn("flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-md px-3 py-2 text-left font-ui text-[15px] font-semibold transition-colors duration-120 ease-standard", c.status === active ? "bg-ink text-white" : "bg-card text-ink shadow-card")}
            >
              <span className="flex w-full items-center justify-between gap-2">
                <Icon aria-hidden className="size-5 stroke-[1.75]" />
                <span className="text-[16px] tabular-nums">{c.total}</span>
              </span>
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="md:grid md:grid-cols-3 md:gap-4 min-[87.5rem]:grid-cols-4">
        {columns.map((c) => {
          const Icon = STAGE_ICONS[c.status];
          const over = drag?.over === c.status;
          return (
            <section key={c.status} data-stage={c.status} aria-label={c.label} className={cn("min-w-0 flex-col rounded-lg bg-sunken p-2 outline-2 -outline-offset-2 transition-[background-color,outline-color] duration-120 ease-standard md:flex", c.status === active ? "flex" : "hidden", over ? "bg-line outline-ink" : "outline-transparent")}>
              <h2 className="hidden items-center gap-2 px-2 pt-2 pb-3 font-ui text-[16px] font-semibold text-ink md:flex">
                <Icon aria-hidden className="size-5 shrink-0 stroke-[1.75]" /> {c.label}
                <span data-count className="ml-auto text-body tabular-nums">
                  {c.total}
                </span>
              </h2>
              {c.cards.length ? (
                <ul className="space-y-2 md:max-h-[min(640px,72dvh)] md:overflow-y-auto md:[scrollbar-width:thin]">
                  {c.cards.map((card) => (
                    <Card key={card.id} card={card} columns={columns} canMove={canMove} busy={pending} lifted={drag?.id === card.id} onGrab={(e) => grab(e, card)} onMove={(to) => moveTo(card, to)} onUndo={(heldId) => undo(card, heldId)} onNote={() => setNoting(card)} />
                  ))}
                </ul>
              ) : (
                <p className="px-2 py-6 text-center text-[15px] text-muted">Nothing here</p>
              )}
              {c.total > c.cards.length ? (
                <Link href={`${listHref}${c.status}`} className="mt-2 flex min-h-11 items-center justify-center rounded-pill font-ui text-[15px] font-semibold text-link hover:text-link-hover">
                  See all {c.total} in the list
                </Link>
              ) : null}
            </section>
          );
        })}
      </div>
      <QuotingDialog quoteId={noting?.id ?? 0} title={noting?.title} quoting={noting?.quoting ?? null} open={noting !== null} onClose={() => setNoting(null)} onSaved={() => setFollowed(noting?.id ?? null)} />
    </div>
  );
}

function Card({ card, columns, canMove, busy, lifted, onGrab, onMove, onUndo, onNote }: { card: BoardCard; columns: BoardColumn[]; canMove: boolean; busy: boolean; lifted: boolean; onGrab: (e: React.PointerEvent<HTMLLIElement>) => void; onMove: (to: TimelineStatus) => void; onUndo: (heldId: number) => void; onNote: () => void }) {
  const router = useRouter();
  const { held } = card;
  const recorded = card.status === "quoting" ? "request" : card.status;
  return (
    <li data-card={card.id} onPointerDown={onGrab} className={cn("relative rounded-md bg-card p-3 pl-4 shadow-card transition-shadow duration-120 ease-standard hover:shadow-raised", canMove && "md:cursor-grab", lifted && "opacity-40")}>
      <div className="flex items-start gap-1">
        <h3 className="min-w-0 flex-1 pt-1 font-ui text-[16px] leading-snug font-semibold text-ink">
          <Link href={`/admin/quotes/${card.id}`} draggable={false} className="line-clamp-2 break-words after:absolute after:inset-0 after:rounded-md hover:text-link">
            {card.title}
          </Link>
        </h3>
        {canMove ? (
          <span data-handle aria-hidden className="relative z-10 -mt-1.5 -mr-2 -mb-3 hidden size-11 shrink-0 cursor-grab touch-none place-items-center text-muted md:grid">
            <GripVertical className="size-5 stroke-[1.75]" />
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-[15px] break-words text-body">{card.advisor}</p>
      <p className="mt-0.5 text-[15px] text-muted tabular-nums first-letter:uppercase">{card.trip}</p>
      {card.total ? <p data-total className="mt-1 font-ui text-[16px] font-semibold text-ink tabular-nums">{card.total}</p> : null}
      {card.waiting ? (
        <Badge data-waiting={card.waiting.who} data-tone={card.waiting.tone} tone={card.waiting.tone} className="mt-2">
          {card.waiting.text}
        </Badge>
      ) : null}
      {card.quoting ? <QuotingNote quoting={card.quoting} onEdit={canMove ? onNote : undefined} className="mt-2" /> : null}
      {held ? (
        <p data-held className="mt-2 flex items-center gap-2 rounded-md border border-dashed border-ink px-3 py-2 text-[15px] font-semibold text-ink">
          <Clock aria-hidden className="size-5 shrink-0 stroke-[1.75]" /> {held.closing ? `${held.closing}: waiting to be sent` : "Waiting to be sent"}
        </p>
      ) : null}
      {card.planned ? (
        <p data-planned className="mt-2 flex items-center gap-2 text-[15px] text-body">
          <CalendarDays aria-hidden className="size-5 shrink-0 stroke-[1.75]" /> Planned for {card.planned}
        </p>
      ) : null}
      <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-2 border-t border-line pt-2">
        <span data-owner-cell className="flex min-w-0 items-center gap-2 text-[15px]">
          {card.owner ? (
            <Avatar name={card.owner} size={32} />
          ) : (
            <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-pill border border-dashed border-control text-muted">
              <UserRound className="size-4 stroke-[1.75]" />
            </span>
          )}
          <span className={cn("truncate", card.owner ? "text-body" : "font-semibold text-ink")}>{card.mine ? "You" : (card.owner ?? "Nobody yet")}</span>
        </span>
        {canMove ? (
          <span className="-mr-2 flex items-center">
            {held?.undo ? (
              <button type="button" disabled={busy} onClick={() => onUndo(held.undo!)} className={small}>
                <Undo2 aria-hidden /> Undo<span className="sr-only">: {card.title}</span>
              </button>
            ) : null}
            <Menu modal={false}>
              <MenuTrigger disabled={busy} className={small}>
                <ArrowRightLeft aria-hidden /> Move<span className="sr-only">: {card.title}</span>
              </MenuTrigger>
              <MenuContent aria-label={`Move “${card.title}” to`}>
                {columns
                  .filter((c) => c.status !== card.status && (c.status !== "quoting" || card.status === "request"))
                  .map((c) => {
                    const Icon = STAGE_ICONS[c.status];
                    return (
                      <MenuItem key={c.status} onSelect={() => onMove(c.status)}>
                        <Icon aria-hidden /> {c.label}
                        {/* The dots of any menu: something is asked first. */}
                        {c.status === "quoting" || stageNeeds(card.status, c.status, card.hasProposal) ? "…" : ""}
                      </MenuItem>
                    );
                  })}
                {hasAfterStage(recorded) ? (
                  <MenuItem onSelect={() => onMove("completed")}>
                    <Flag aria-hidden /> Completed
                  </MenuItem>
                ) : null}
                {staffCloseKinds(recorded).length ? (
                  <>
                    <MenuSeparator />
                    <MenuItem onSelect={() => router.push(`/admin/quotes/${card.id}?step=close`)}>
                      <CircleX aria-hidden /> Close this request…
                    </MenuItem>
                  </>
                ) : null}
              </MenuContent>
            </Menu>
          </span>
        ) : null}
      </div>
    </li>
  );
}

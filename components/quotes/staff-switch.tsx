"use client";

import { useEffect, useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Columns3, List, User, Users, type LucideIcon } from "lucide-react";
import { saveStaffPrefs } from "@/app/actions/staff-workday";
import { notify } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { keepPage } from "@/lib/keep-page";

type Choice = { label: string; options: { value: string; label: string; icon?: LucideIcon }[] };

const CHOICES = {
  quotes_scope: { label: "Whose requests", options: [{ value: "mine", label: "Mine", icon: User }, { value: "everyone", label: "Everyone", icon: Users }] },
  quotes_view: { label: "See the requests as", options: [{ value: "board", label: "Board", icon: Columns3 }, { value: "list", label: "List", icon: List }] },
  menu: { label: "Size of the menu", options: [{ value: "simple", label: "Simple" }, { value: "advanced", label: "Advanced" }] },
} satisfies Record<string, Choice>;

/**
 * Two choices side by side, remembered on the account. `to`: the page the
 * choice opens, when it is not this one. `onShow`: for a parent that shows the
 * choice at once too; it runs inside the same transition.
 */
export function StaffSwitch({ pref, value, to, onShow }: { pref: keyof typeof CHOICES; value: string; to?: string; onShow?: (value: string) => void }) {
  const router = useRouter();
  const [shown, setShown] = useOptimistic(value);
  const [, startTransition] = useTransition();
  const { label, options }: Choice = CHOICES[pref];
  return (
    <div data-tour={pref === "quotes_view" ? "quotes-view" : pref === "quotes_scope" ? "quotes-scope" : undefined} role="group" aria-label={label} className="inline-flex rounded-pill bg-sunken p-1">
      {options.map(({ value: v, label: name, icon: Icon }) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === shown}
          onClick={() =>
            startTransition(async () => {
              setShown(v);
              onShow?.(v);
              const r = await keepPage(saveStaffPrefs)({ [pref]: v });
              if (!r.ok) return void notify.error("Your choice was not saved", { description: r.error });
              if (to) router.push(to);
            })
          }
          className={cn(
            "inline-flex h-11 items-center gap-2 rounded-pill px-4 font-ui text-[15px] font-semibold transition-colors duration-120 ease-standard [&_svg]:size-5 [&_svg]:stroke-[1.75]",
            v === shown ? "bg-ink text-white" : "text-ink hover:bg-line",
          )}
        >
          {Icon ? <Icon aria-hidden /> : null} {name}
        </button>
      ))}
    </div>
  );
}

/** Keeps a page that stays open all day up to date: once a minute, and when the person comes back to it. */
export function KeepFresh() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return null;
}

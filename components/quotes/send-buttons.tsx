"use client";

import { useState } from "react";
import { CalendarClock, Send, Sunrise } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/overlay";
import { costaRicaInstant, tomorrowMorning } from "@/lib/hub/quote-held";
import { hubToday } from "@/lib/hub/today";

/**
 * "Send", and next to it "Send later": tomorrow at 8:00 am, or a day and an
 * hour of their choice, always Costa Rica time. "Send" submits the form it is
 * in; `onLater` gets the moment that was chosen.
 */
export function SendButtons({ label = "Send", variant, size, pending, disabled, onLater }: { label?: string; variant?: ButtonProps["variant"]; size?: ButtonProps["size"]; pending: boolean; disabled?: boolean; onLater: (sendAt: string) => void }) {
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" variant={variant} size={size} loading={pending} disabled={disabled}>
        <Send aria-hidden /> {label}
      </Button>
      <Menu modal={false}>
        <MenuTrigger asChild>
          <Button variant="ghost" size={size} type="button" disabled={disabled || pending} className="px-4">
            <CalendarClock aria-hidden /> Send later
          </Button>
        </MenuTrigger>
        <MenuContent className="w-[min(300px,calc(100vw-24px))]">
          <MenuItem onSelect={() => onLater(tomorrowMorning())}>
            <Sunrise aria-hidden /> Tomorrow, 8:00 am
          </MenuItem>
          <MenuItem onSelect={() => setChoosing(true)}>
            <CalendarClock aria-hidden /> Choose a day and time
          </MenuItem>
          <p className="px-3 pt-1 pb-2 text-[15px] text-muted">Costa Rica time.</p>
        </MenuContent>
      </Menu>
      <Dialog open={choosing} onOpenChange={(v) => (setChoosing(v), setError(null))}>
        <DialogContent title="Send later" description="Costa Rica time. Until then you can undo it or send it at once.">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              // This form is drawn inside another one: its submit must not send that one too.
              e.stopPropagation();
              const data = new FormData(e.currentTarget);
              const at = costaRicaInstant(String(data.get("day") ?? ""), String(data.get("time") ?? ""));
              if (!at) return setError("Choose a day and a time.");
              if (Date.parse(at) <= Date.now()) return setError("Choose a moment still to come.");
              setChoosing(false);
              onLater(at);
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Day" htmlFor="later-day">
                <Input id="later-day" name="day" type="date" min={hubToday()} aria-invalid={Boolean(error)} />
              </Field>
              <Field label="Time" htmlFor="later-time">
                <Input id="later-time" name="time" type="time" defaultValue="08:00" aria-invalid={Boolean(error)} />
              </Field>
            </div>
            {error ? (
              <p role="alert" className="mt-3 text-[15px] text-danger">
                {error}
              </p>
            ) : null}
            <Button type="submit" size="lg" block className="mt-5">
              <CalendarClock aria-hidden /> Send at this time
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

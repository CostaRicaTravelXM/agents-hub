"use client";

import { useState, useTransition } from "react";
import { setAnnouncementEmails } from "@/app/actions/notifications";
import { Switch } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";

/** Profile: "Email me Hub announcements". Emails about the advisor's own quotes are always sent. */
export function AnnouncementSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex items-start gap-4">
      <Switch
        id="announcement-emails"
        checked={on}
        disabled={pending}
        aria-describedby="announcement-emails-hint"
        className="mt-1"
        onCheckedChange={(next) => {
          setOn(next);
          startTransition(async () => {
            const res = await keepPage(setAnnouncementEmails)(next);
            if (!res.ok) {
              setOn(!next);
              notify.error("That was not saved", { description: res.error });
            } else notify.success(next ? "You will get announcements by email." : "Announcements will only show in the Hub.");
          });
        }}
      />
      <div>
        <label htmlFor="announcement-emails" className="font-ui text-[16px] font-semibold text-ink">
          Email me Hub announcements
        </label>
        <p id="announcement-emails-hint" className="mt-1 text-[15px] text-muted">
          News TravelXM sends to all advisors. Answers to your own quote requests are always emailed.
        </p>
      </div>
    </div>
  );
}

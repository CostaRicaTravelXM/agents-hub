"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { retryCrmSend } from "@/app/actions/crm";
import { Button } from "@/components/ui/button";
import { notify } from "@/components/ui/toast";
import { keepPage } from "@/lib/keep-page";

/** "Try again" for a send to Zoho CRM that has not arrived: the sign-up lead or the completed profile. */
export function CrmRetry({ userId, kind, label }: { userId: string; kind: "lead" | "profile"; label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={pending}
      aria-label={`Try again: ${label}`}
      onClick={() =>
        startTransition(async () => {
          const res = await keepPage(retryCrmSend)(userId, kind);
          if (!res.ok) notify.error("Could not try again", { description: res.error });
          else {
            notify.info("Trying again. Reload in a few seconds to see the result.");
            router.refresh();
          }
        })
      }
    >
      <RefreshCw aria-hidden /> Try again
    </Button>
  );
}

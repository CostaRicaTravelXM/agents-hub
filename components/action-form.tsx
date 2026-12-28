"use client";

import { keepPageAndSay } from "@/lib/keep-page";

/** A form that is only a button (Sign out, Hide). Without connection the page stays and a message says so. */
export function ActionForm({ action, ...props }: Omit<React.ComponentProps<"form">, "action"> & { action: (data: FormData) => Promise<void> }) {
  return <form {...props} action={keepPageAndSay(action)} />;
}

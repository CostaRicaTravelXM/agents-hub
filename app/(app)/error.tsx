"use client";

import { useEffect } from "react";
import { ModuleError } from "@/components/hub/states";

/**
 * Any page inside the Hub that has no error screen of its own (Home, Learning,
 * Quotes, Notifications, Profile, Tools) lands here. This file sits inside the
 * Hub layout, so the menu stays and the advisor can go somewhere else.
 * `retry` asks the server for the page again; `reset` only redraws it.
 */
export default function Error({ error, retry, reset }: { error: unknown; retry?: () => void; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return <ModuleError title="This page could not be loaded" reset={retry ?? reset} />;
}

"use client";

import { ModuleError } from "@/components/hub/states";

// `retry` asks the server for the page again; `reset` only redraws what was already loaded.
export default function Error({ retry, reset }: { error: unknown; retry?: () => void; reset: () => void }) {
  return <ModuleError title="Travel Essentials could not be loaded" reset={retry ?? reset} />;
}

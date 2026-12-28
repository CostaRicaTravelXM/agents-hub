"use client";

import * as React from "react";
import Script from "next/script";

declare global {
  interface Window {
    /** Set by the Cloudflare script once it has loaded. */
    turnstile?: {
      render: (el: HTMLElement, options: { sitekey: string; callback: (token: string) => void; appearance?: "always" | "execute" | "interaction-only" }) => string;
      reset: (widgetId?: string) => void;
    };
  }
}

/**
 * Cloudflare Turnstile inside a form. The widget adds its own hidden field,
 * `cf-turnstile-response`, which the server action reads. It stays invisible unless
 * Cloudflare wants the visitor to tick a box. Without a site key it renders nothing.
 * A token works once, so pass the action's state as `resetOn` to get a new one after
 * every answer from the server.
 */
export function TurnstileBox({ siteKey, resetOn }: { siteKey?: string; resetOn?: unknown }) {
  const box = React.useRef<HTMLDivElement>(null);
  const widget = React.useRef<string | null>(null);

  const mount = React.useCallback(() => {
    if (!siteKey || !box.current || !window.turnstile || widget.current) return;
    widget.current = window.turnstile.render(box.current, { sitekey: siteKey, callback: () => {}, appearance: "interaction-only" });
  }, [siteKey]);
  React.useEffect(mount, [mount]);

  React.useEffect(() => {
    if (widget.current) window.turnstile?.reset(widget.current);
  }, [resetOn]);

  if (!siteKey) return null;
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={mount} />
      <div ref={box} />
    </>
  );
}

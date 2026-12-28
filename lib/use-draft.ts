"use client";

import { useSyncExternalStore } from "react";

/**
 * Half-written text kept in this browser, so leaving a page never loses it. Any
 * part of the page can write a draft and the form that shows it follows (undo
 * puts a reply back in its box). Where the browser refuses to store, it still
 * lives as long as the page does.
 */
const kept = new Map<string, string | null>();
const listeners = new Set<() => void>();

function read(key: string): string | null {
  if (!kept.has(key)) {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(key);
    } catch {}
    kept.set(key, stored);
  }
  return kept.get(key) ?? null;
}

function parse<T>(raw: string | null): T | null {
  try {
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

/** `next` null clears it. */
export function writeDraft<T>(key: string, next: T | null | ((now: T | null) => T | null)) {
  const value = typeof next === "function" ? (next as (now: T | null) => T | null)(parse<T>(read(key))) : next;
  const raw = value === null ? null : JSON.stringify(value);
  kept.set(key, raw);
  try {
    if (raw === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, raw);
  } catch {}
  for (const l of listeners) l();
}

function subscribe(changed: () => void) {
  // Written in another tab: read it again.
  const other = (e: StorageEvent) => {
    if (e.key) kept.delete(e.key);
    else kept.clear();
    changed();
  };
  listeners.add(changed);
  window.addEventListener("storage", other);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", other);
  };
}

export function useDraft<T>(key: string): T | null {
  return parse<T>(useSyncExternalStore(subscribe, () => read(key), () => null));
}

/** Drafts belong to one person and one request, so a shared computer does not mix them. */
export const draftKey = (what: "reply" | "quote", userId: string, quoteId: number) => `hub-staff-${what}:${userId}:${quoteId}`;

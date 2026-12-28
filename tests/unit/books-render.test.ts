import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ stored: new Map<string, Uint8Array>(), downloads: 0, open: 0, mostOpen: 0, renders: 0, pdf: true }));
vi.mock("@/lib/storage", () => ({
  getObjectBytes: async (_bucket: string, key: string) => {
    if (!key.endsWith(".pdf")) return state.stored.get(key) ?? null;
    state.downloads++;
    await new Promise((r) => setTimeout(r, 5));
    return state.pdf ? new Uint8Array([1]) : null;
  },
  putObject: async (_bucket: string, key: string, bytes: Uint8Array) => void state.stored.set(key, bytes),
}));
vi.mock("pdf-to-img", () => ({
  pdf: async () => {
    state.renders++;
    state.mostOpen = Math.max(state.mostOpen, ++state.open);
    return { length: 9, getPage: async () => new Promise((r) => setTimeout(() => r(new Uint8Array([2])), 5)), destroy: async () => void state.open-- };
  },
}));
vi.mock("sharp", () => {
  const chain = { resize: () => chain, webp: () => chain, toBuffer: async () => Buffer.from([3]) };
  return { default: () => chain };
});

import { renderBookPage } from "@/lib/hub/books-render";

let n = 0;
const newBook = () => ({ id: `b${++n}`, file_key: `b${n}.pdf`, file_version: 1, page_count: 9 }) as Parameters<typeof renderBookPage>[0];
beforeEach(() => Object.assign(state, { downloads: 0, mostOpen: 0, renders: 0, pdf: true }));

it("downloads a book once and renders one page at a time, however many readers open it together", async () => {
  const book = newBook();
  const pages = await Promise.all([1, 2, 3, 3].map((p) => renderBookPage(book, p, 800)));
  expect(pages.every((p) => p?.[0] === 3)).toBe(true);
  expect(state).toMatchObject({ downloads: 1, mostOpen: 1, renders: 3 });
});

it("asks again for a book that was not there, and one failure does not hold up the next page", async () => {
  const book = newBook();
  state.pdf = false;
  expect(await renderBookPage(book, 1, 800)).toBeNull();
  state.pdf = true;
  expect(await renderBookPage(book, 1, 800)).not.toBeNull();
  expect(state.downloads).toBe(2);
});

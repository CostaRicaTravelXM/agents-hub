/**
 * Loads Amazon list links into the LOCAL database, matching each link to a
 * collection by name.
 *
 *   node --env-file=.env.local scripts/load-travel-essentials-links.mts <links.json>            dry run, changes nothing
 *   node --env-file=.env.local scripts/load-travel-essentials-links.mts <links.json> --apply    writes the links
 *
 * The file holds [{ "name": "Tropical Weather Ready", "url": "https://www.amazon.com/..." }].
 * A name matches a collection's title, or the part of the title before a colon.
 * Only Amazon addresses are accepted. Anything that does not match is listed
 * and left alone. It refuses to run against anything but the local stack; in
 * production the team pastes links in Admin > Travel Essentials.
 */
import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types.ts";
import { matchLinks } from "../lib/hub/essentials.ts";
import { assertLocalOnly } from "./local-only.mts";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const file = args.find((a) => !a.startsWith("--"));

if (!file) {
  console.error("Give the path of the links file. Nothing was changed.");
  process.exit(1);
}
if (!existsSync(file)) {
  console.error(`No file at ${file}. Nothing was changed.`);
  process.exit(1);
}
assertLocalOnly("Loading Amazon links", { NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL });
if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("SUPABASE_SERVICE_ROLE_KEY is not set. Nothing was changed.");
  process.exit(1);
}

let links: unknown;
try {
  links = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
} catch {
  console.error(`${file} is not valid JSON. Nothing was changed.`);
  process.exit(1);
}
if (!Array.isArray(links)) {
  console.error(`${file} must hold a list: [{ "name": "...", "url": "..." }]. Nothing was changed.`);
  process.exit(1);
}

const supabase = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: collections, error } = await supabase.from("hub_essentials").select("slug, title, amazon_url").order("layer").order("sort_order");
if (error || !collections) {
  console.error(`Could not read the collections: ${error?.message ?? "no rows"}. Nothing was changed.`);
  process.exit(1);
}

const { matched, unmatched } = matchLinks(links, collections);
const current = new Map(collections.map((c) => [c.slug, c.amazon_url]));
let written = 0;
let failed = 0;
for (const m of matched) {
  const same = current.get(m.slug) === m.url;
  if (apply && !same) {
    const { error: e } = await supabase.from("hub_essentials").update({ amazon_url: m.url }).eq("slug", m.slug);
    if (e) {
      failed += 1;
      console.log(`  FAILED   ${m.title}: ${e.message}`);
      continue;
    }
    written += 1;
  }
  console.log(`  ${same ? "same    " : apply ? "loaded  " : "would   "} ${m.title}  <-  ${m.url}`);
}
for (const u of unmatched) console.log(`  NO MATCH "${u.name}": ${u.reason}`);
const without = collections.filter((c) => !matched.some((m) => m.slug === c.slug) && !c.amazon_url);
for (const c of without) console.log(`  no link  ${c.title}`);

console.log(
  `\n${links.length} in the file: ${matched.length} matched, ${unmatched.length} not matched. ` +
    (apply ? `${written} written${failed ? `, ${failed} failed` : ""}.` : "Dry run: nothing was changed. Add --apply to write.") +
    ` ${without.length} of ${collections.length} collections still have no link.`,
);
if (failed) process.exit(1);

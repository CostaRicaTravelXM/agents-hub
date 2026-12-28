/**
 * "Did you mean …?" for a host agency name. Advisors type the same agency in many
 * ways ("Cruise Brothers", "cruise brothers ", "Cruise Bros"), and each spelling
 * would otherwise become its own Account in Zoho. Pure, so the sign-up form, the
 * profile form, the server and the tests share one rule.
 *
 * The match is only ever offered: what the advisor typed is never replaced for them.
 */

/** Short forms advisors write for a longer word in an agency's name. */
const SHORT_FORMS: Record<string, string> = {
  bros: "brothers",
  bro: "brothers",
  intl: "international",
  int: "international",
  trvl: "travel",
  trav: "travel",
  svc: "services",
  svcs: "services",
  assoc: "associates",
  grp: "group",
  vac: "vacations",
  vacs: "vacations",
  mgmt: "management",
};

/** Words that say nothing about which agency it is. */
const LEGAL_ENDINGS = new Set(["inc", "incorporated", "llc", "ltd", "limited", "corp", "corporation", "co", "company"]);

/** Names shorter than this (letters and digits only) are matched exactly or not at all: "TPI" is not "TPA". */
const MIN_FUZZY_LENGTH = 5;

/**
 * A name reduced to what identifies the agency: lower case, no accents, no
 * punctuation, single spaces, "&" as "and", short forms written out, and no
 * "Inc" or "LLC" at the end.
 */
export function normalizeAgencyName(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => SHORT_FORMS[w] ?? w);
  while (words.length > 1 && LEGAL_ENDINGS.has(words[words.length - 1])) words.pop();
  return words.join(" ");
}

/** Edits between two strings, counting two swapped neighbours ("teh") as one. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      row.push(v);
    }
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

/** How many typing slips a name of this length may hold and still be "the same name". */
function allowedSlips(length: number): number {
  if (length < MIN_FUZZY_LENGTH) return 0;
  return length < 10 ? 1 : 2;
}

/**
 * The verified host agency the advisor most likely meant, or null.
 *
 * - Typed exactly as the list has it: null (there is nothing to suggest).
 * - Same name with other capitals, spacing, punctuation, "&"/"and", a short form
 *   or a missing "Inc": that agency.
 * - One slip in a name of 5 to 9 letters, two in a longer one: the closest agency.
 * - Anything else, and every name under 5 letters that is not the same: null.
 */
export function closeHostMatch(typed: string, verified: readonly string[]): string | null {
  const raw = typed.trim();
  if (!raw) return null;
  if (verified.includes(raw)) return null;
  const wanted = normalizeAgencyName(raw);
  if (!wanted) return null;
  const compact = wanted.replace(/ /g, "");

  let best: { name: string; distance: number } | null = null;
  for (const name of verified) {
    const candidate = normalizeAgencyName(name);
    if (!candidate) continue;
    const candidateCompact = candidate.replace(/ /g, "");
    // The same name once capitals, spacing and punctuation are set aside.
    if (candidate === wanted || candidateCompact === compact) return name;
    const slips = Math.min(allowedSlips(compact.length), allowedSlips(candidateCompact.length));
    if (!slips || Math.abs(candidateCompact.length - compact.length) > slips) continue;
    // A different first letter is a different agency far more often than a typo.
    if (candidateCompact[0] !== compact[0]) continue;
    const distance = editDistance(compact, candidateCompact);
    if (distance <= slips && (!best || distance < best.distance)) best = { name, distance };
  }
  return best?.name ?? null;
}

/** True when the list holds no agency of this name, so a new one will be added. False when there is no list to compare with. */
export function isNewAgency(typed: string, verified: readonly string[]): boolean {
  const wanted = normalizeAgencyName(typed);
  return Boolean(wanted) && verified.length > 0 && !verified.some((n) => normalizeAgencyName(n) === wanted);
}

/** Suggestions shown while typing: names that contain what was typed, from 2 letters on. */
export function hostSuggestions(typed: string, verified: readonly string[], max: number): string[] {
  const wanted = typed.trim().toLowerCase();
  if (wanted.length < 2) return [];
  return verified.filter((n) => n.toLowerCase().includes(wanted)).slice(0, max);
}

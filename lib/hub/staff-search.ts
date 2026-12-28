/** What the staff search box and its address (/api/admin/search) share. */
export const SEARCH_MIN = 2;
export type StaffHit = { href: string; title: string; detail: string };
export type StaffHits = { people: StaffHit[]; requests: StaffHit[] };

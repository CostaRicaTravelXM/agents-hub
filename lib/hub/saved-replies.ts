/**
 * The team's saved replies: what may be written in one, and how the names in it
 * are filled in when it is used. Pure: the editor, the reply box, the server
 * and the tests share it.
 */
import { z } from "zod";

export type SavedReply = { id: string; title: string; body: string };

/** What the team presses in the editor, and the words that stand for it in the text. */
export const PLACEHOLDERS = [
  { label: "Advisor’s first name", token: "[Advisor’s first name]" },
  { label: "Trip name", token: "[Trip name]" },
] as const;

// The name with the comma before it: "Thank you, [name]!" reads well without a name only if the comma goes too.
const NAME = /(,\s*)?\[\s*advisor['’]s first name\s*\]/gi;
const TRIP = /\[\s*trip name\s*\]/gi;

/** The reply with its names filled in. A missing name leaves "Hi there," and "your trip", never the brackets. */
export function fillReply(body: string, names: { firstName: string | null | undefined; tripName: string | null | undefined }): string {
  const first = names.firstName?.trim();
  return body.replace(NAME, (_, comma: string = "") => (first ? comma + first : comma ? "" : "there")).replace(TRIP, () => names.tripName?.trim() || "your trip");
}

export const savedReplySchema = z.object({
  title: z.string().trim().min(2, "Give the reply a name").max(80, "Keep the name under 80 characters"),
  body: z
    .string()
    .trim()
    .min(1, "Write the reply")
    .max(3000, "Keep the reply under 3,000 characters")
    // Anything else in brackets would reach the advisor as it is.
    .refine((v) => !/[[\]]/.test(v.replace(NAME, "").replace(TRIP, "")), "Something in [square brackets] is not a name the Hub can fill in. Use the two buttons under the box."),
});

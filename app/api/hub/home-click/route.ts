import { type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isBannerImageKey } from "@/lib/hub/home";

const body = z.object({ slot: z.enum(["top", "right"]), key: z.string().max(500).refine(isBannerImageKey) });

/**
 * Counts one click on a Home banner. Sent by navigator.sendBeacon() as the
 * advisor leaves for the link, so nothing waits for the answer: it is always
 * "204, nothing to say". The database decides whether the click counts (signed
 * in, not the team, a banner that is on Home and is a link) and whose it is.
 */
export async function POST(request: NextRequest) {
  try {
    const parsed = body.safeParse(JSON.parse(await request.text()));
    if (parsed.success) {
      const supabase = await createClient();
      await supabase.rpc("record_home_banner_click", { p_slot: parsed.data.slot, p_image_key: parsed.data.key });
    }
  } catch {
    // A click that could not be counted is not worth an error.
  }
  return new Response(null, { status: 204 });
}

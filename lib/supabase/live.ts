import { createClient } from "@/lib/supabase/client";

/**
 * Calls `onInsert` for every new row of `table` that matches `filter` and that
 * the signed-in person may read. Returns the function that stops it.
 *
 * The live connection is told who is signed in before it subscribes: one opened
 * on a page's first load would otherwise join without the session, and row
 * level security would then hide every row from it.
 */
export function onInsert(table: "hub_notifications" | "hub_quote_messages", filter: string, onInsert: () => void): () => void {
  const supabase = createClient();
  let stopped = false;
  let channel: ReturnType<typeof supabase.channel> | null = null;
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (stopped || !data.session) return;
      await supabase.realtime.setAuth(data.session.access_token);
      if (stopped) return;
      channel = supabase
        .channel(`${table}-${filter}-${Math.random().toString(36).slice(2, 10)}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table, filter }, () => onInsert())
        .subscribe();
    } catch {
      // No live updates this time; the callers also check on their own.
    }
  })();
  return () => {
    stopped = true;
    if (channel) void supabase.removeChannel(channel);
  };
}

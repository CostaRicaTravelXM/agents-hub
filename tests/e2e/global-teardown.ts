import { adminClient } from "./admin-client";
import { TEST_ROW } from "./helpers";

/** The demo accounts see the tours again when someone signs in by hand after a run. */
export default async function globalTeardown() {
  const { error } = await adminClient().from("hub_tours").delete().eq("version", TEST_ROW);
  if (error) console.error(`hub_tours: ${error.message}`);
}

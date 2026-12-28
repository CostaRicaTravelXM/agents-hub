import { unstable_rethrow } from "next/navigation";

/** For a page made of sections (Home, the bell): a read that fails is null, so only its section says so and the rest still shows. */
export async function orNull<T>(what: string, read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    unstable_rethrow(error);
    console.error(`${what} could not be read`, error);
    return null;
  }
}

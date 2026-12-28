import { unstable_rethrow } from "next/navigation";
import { notify } from "@/components/ui/toast";

/** What a server action answers when the Hub could not be reached. The empty fields are there so forms can read it like any other answer. */
export type NotReached = { ok: false; error: string; fieldErrors?: undefined; message?: undefined };

/**
 * A server action that cannot reach the server throws, and that swaps the page
 * for the error screen with everything typed on it. Wrapped in this, it answers
 * like a refused save, so the page and what was typed stay. Redirects and "not
 * found" still pass. For a form: useActionState(keepPage(action), undefined).
 */
export function keepPage<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R | NotReached> => {
    try {
      return await action(...args);
    } catch (e) {
      unstable_rethrow(e);
      return { ok: false, error: "We could not reach the Hub. Nothing on this page is lost. Check your internet connection, then try again." };
    }
  };
}

/** The same for a button that shows no answer of its own: a message says it did not work. */
export function keepPageAndSay<A extends unknown[]>(action: (...args: A) => Promise<void>) {
  return async (...args: A): Promise<void> => {
    const answer = await keepPage(action)(...args);
    if (answer) notify.error("That did not work", { description: answer.error });
  };
}

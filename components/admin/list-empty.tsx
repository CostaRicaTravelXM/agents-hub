import Link from "next/link";
import { Plus, SearchX } from "lucide-react";
import { Can } from "@/components/admin/permissions";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/surface";

/**
 * An Admin list with nothing to show. A new one says what it is for and offers
 * the button that starts it, to whoever may press it. With `clear` (the list's
 * address without the search) nothing matched, and the way back is one press.
 */
export function ListEmpty({ icon, title, body, add, clear }: { icon?: React.ReactNode; title?: string; body?: string; add?: { href: string; label: string }; clear?: string | false }) {
  if (clear) {
    return (
      <EmptyState
        icon={<SearchX aria-hidden />}
        title="Nothing found"
        body="Try fewer words, or see the whole list again."
        action={
          <Button asChild variant="secondary">
            <Link href={clear}>Show the whole list</Link>
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      icon={icon}
      title={title ?? ""}
      body={body}
      action={
        add ? (
          <Can action="create">
            <Button asChild>
              <Link href={add.href}>
                <Plus aria-hidden /> {add.label}
              </Link>
            </Button>
          </Can>
        ) : undefined
      }
    />
  );
}

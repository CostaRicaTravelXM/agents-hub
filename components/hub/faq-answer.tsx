import { parseAnswer, parseInline, type Inline } from "@/lib/hub/faqs";
import { cn } from "@/lib/utils";

function InlineText({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.type === "link" ? (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="xm-link break-words">
            {p.text}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/** An answer's plain text as paragraphs and lists. Built from React elements, never from HTML. */
export function FaqAnswer({ answer, className }: { answer: string; className?: string }) {
  const blocks = parseAnswer(answer);
  return (
    <div className={cn("space-y-3 text-[17px] leading-[1.55] text-body", className)}>
      {blocks.map((b, i) =>
        b.type === "paragraph" ? (
          <p key={i}>
            <InlineText parts={b.content} />
          </p>
        ) : (
          <ul key={i} className="list-disc space-y-2 pl-6 marker:text-muted">
            {b.items.map((item, j) => (
              <li key={j}>
                <InlineText parts={item} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

/** One line of text with its web addresses as links, for a category's note. */
export function FaqNoteText({ text }: { text: string }) {
  return <InlineText parts={parseInline(text)} />;
}

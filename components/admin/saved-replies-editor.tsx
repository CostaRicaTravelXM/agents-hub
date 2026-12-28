"use client";

import { useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, MessageSquareText, Pencil, Plus } from "lucide-react";
import { deleteSavedReply, moveSavedReply, saveSavedReply } from "@/app/actions/staff-workday";
import { rowButton } from "@/components/admin/faq-admin-list";
import { useCan } from "@/components/admin/permissions";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { MoreMenu } from "@/components/admin/editor";
import { Dialog, DialogContent, DialogTrigger, MenuItem } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import { PLACEHOLDERS, type SavedReply } from "@/lib/hub/saved-replies";
import { keepPage } from "@/lib/keep-page";

function ReplyForm({ reply, onDone }: { reply?: SavedReply; onDone: () => void }) {
  const [title, setTitle] = useState(reply?.title ?? "");
  const [body, setBody] = useState(reply?.body ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);
  const insert = (token: string) => {
    const el = box.current;
    if (!el) return;
    // Where the cursor was, over whatever was selected.
    el.setRangeText(token, el.selectionStart, el.selectionEnd, "end");
    setBody(el.value);
    el.focus();
  };
  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await keepPage(saveSavedReply)(reply?.id ?? null, { title, body });
          if (!r.ok) return setError(r.error);
          notify.success(reply ? "Reply saved" : "Reply added");
          onDone();
        });
      }}
    >
      <Field label="Name" htmlFor="sr-title" hint="Only the team sees it, such as “Quote received” or “Need the dates”.">
        <Input id="sr-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required />
      </Field>
      <div>
        <Field label="Reply" htmlFor="sr-body" error={error}>
          <Textarea ref={box} id="sr-body" rows={8} value={body} onChange={(e) => (setBody(e.target.value), setError(null))} maxLength={3000} required />
        </Field>
        <p id="sr-names" className="mt-3 text-[15px] text-muted">
          Add a name, and the Hub fills it in for each request:
        </p>
        <div role="group" aria-labelledby="sr-names" className="mt-2 flex flex-wrap gap-2">
          {PLACEHOLDERS.map((p) => (
            <button key={p.token} type="button" className={rowButton} onClick={() => insert(p.token)}>
              <Plus aria-hidden /> {p.label}
            </button>
          ))}
        </div>
      </div>
      <Button type="submit" loading={pending} disabled={title.trim().length < 2 || !body.trim()}>
        {reply ? "Save reply" : "Add reply"}
      </Button>
    </form>
  );
}

function Row({ r, first, last }: { r: SavedReply; first: boolean; last: boolean }) {
  const canEdit = useCan("update");
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const move = (direction: "up" | "down") =>
    start(async () => {
      const res = await keepPage(moveSavedReply)(r.id, direction);
      if (!res.ok) notify.error("Order not saved", { description: res.error });
    });
  return (
    <li className="flex flex-col gap-3 rounded-lg bg-card p-4 shadow-card lg:flex-row lg:items-center lg:gap-4">
      <div className="min-w-0 flex-1">
        <p className="font-ui text-[16px] font-semibold break-words text-ink">{r.title}</p>
        <p className="mt-1 line-clamp-2 text-[15px] break-words whitespace-pre-line text-body">{r.body}</p>
      </div>
      {canEdit ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Dialog open={editing} onOpenChange={setEditing}>
            <DialogTrigger className={rowButton} aria-label={`Edit: ${r.title}`}>
              <Pencil aria-hidden /> Edit
            </DialogTrigger>
            <DialogContent title="Edit the reply" side="sheet">
              <ReplyForm reply={r} onDone={() => setEditing(false)} />
            </DialogContent>
          </Dialog>
          <MoreMenu
            name={r.title}
            remove={{
              run: () => deleteSavedReply(r.id),
              label: "Delete this reply",
              title: `Delete “${r.title}”?`,
              body: "The whole team loses this reply. Messages already sent stay as they are.",
              allowed: true,
            }}
          >
            <MenuItem disabled={pending || first} onSelect={() => move("up")}>
              <ArrowUp aria-hidden /> Move up
            </MenuItem>
            <MenuItem disabled={pending || last} onSelect={() => move("down")}>
              <ArrowDown aria-hidden /> Move down
            </MenuItem>
          </MoreMenu>
        </div>
      ) : null}
    </li>
  );
}

export function SavedRepliesEditor({ replies }: { replies: SavedReply[] }) {
  const canEdit = useCan("update");
  const [adding, setAdding] = useState(false);
  const add = canEdit ? (
    <div data-tour="add" className="w-fit">
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogTrigger asChild>
          <Button>
            <Plus aria-hidden /> New reply
          </Button>
        </DialogTrigger>
        <DialogContent title="New reply" side="sheet">
          <ReplyForm onDone={() => setAdding(false)} />
        </DialogContent>
      </Dialog>
    </div>
  ) : null;
  if (!replies.length) return <EmptyState icon={<MessageSquareText />} title="No saved replies yet" body="Add the answers the team writes again and again, such as “We are working on your quote”." action={add} />;
  return (
    <div className="space-y-5">
      {add}
      <ul data-tour="list" className="space-y-2">
        {replies.map((r, i) => (
          <Row key={r.id} r={r} first={i === 0} last={i === replies.length - 1} />
        ))}
      </ul>
    </div>
  );
}

"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ExternalLink, Globe, Link2, Users } from "lucide-react";
import { addResource, deleteResource, setCourseAccess } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Radio, RadioGroup } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";
import { Editor, MoreMenu } from "@/components/admin/editor";
import { LeaveGuard } from "@/components/admin/leave-guard";
import { UPLOAD_WAIT, Uploader, UploadsProvider, useUploads, type Uploaded } from "@/components/admin/uploader";
import { keepPage } from "@/lib/keep-page";
import { EmptyState } from "@/components/ui/surface";
import { cn, formatBytes } from "@/lib/utils";

type Status = "draft" | "published" | "archived";
type Visibility = "public" | "groups";

export function AccessEditor({
  courseId,
  status: s0,
  visibility: v0,
  groups,
  selected,
  lessonCount,
}: {
  courseId: string;
  status: Status;
  visibility: Visibility;
  groups: { id: string; name: string; members: number }[];
  selected: string[];
  lessonCount: number;
}) {
  const [status, setStatus] = useState<Status>(s0);
  const [visibility, setVisibility] = useState<Visibility>(v0);
  const [groupIds, setGroupIds] = useState<string[]>(selected);
  // Not the course's updated_at: that one follows the Details form, and each of the two can be saved on its own.
  const opened = useRef({ status: s0, visibility: v0, groupIds: selected });

  const statusOptions: { id: Status; title: string; body: string }[] = [
    { id: "draft", title: "Draft", body: "Only the team sees it." },
    { id: "published", title: "Published", body: "Advisors can take it." },
    { id: "archived", title: "Archived", body: "Hidden. Progress and certificates are kept." },
  ];

  return (
    <Editor
      values={{ status, visibility, groupIds }}
      save={async (v) => {
        const r = await setCourseAccess(courseId, v, opened.current);
        if (r.ok) opened.current = v;
        return r;
      }}
      saveLabel="Save access"
      done={status === "published" ? "Course published" : "Access saved"}
      className="space-y-8"
    >
      <fieldset>
        <legend className="font-ui text-[16px] font-semibold text-ink">Status</legend>
        <RadioGroup value={status} onValueChange={(v) => setStatus(v as Status)} className="mt-3 grid gap-3 md:grid-cols-3">
          {statusOptions.map((o) => (
            <label
              key={o.id}
              className={cn(
                "flex cursor-pointer gap-3 rounded-md border-2 p-4 transition-colors duration-120",
                status === o.id ? "border-primary bg-primary/5" : "border-line hover:border-ink",
              )}
            >
              <Radio value={o.id} className="mt-0.5" />
              <span>
                <span className="block font-ui text-[15px] font-semibold text-ink">{o.title}</span>
                <span className="block text-[15px] text-muted">{o.body}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
        {status === "published" && lessonCount === 0 ? (
          <p className="mt-3 text-[15px] text-danger">This course has no lessons yet, so advisors would see an empty course.</p>
        ) : null}
      </fieldset>

      <fieldset>
        <legend className="font-ui text-[16px] font-semibold text-ink">Who can see this course</legend>
        <RadioGroup value={visibility} onValueChange={(v) => setVisibility(v as Visibility)} className="mt-3 grid gap-3 md:grid-cols-2">
          {[
            { id: "public" as const, icon: Globe, title: "Every advisor", body: "Anyone with an account can take it." },
            { id: "groups" as const, icon: Users, title: "Selected groups only", body: "The others never see it." },
          ].map((o) => (
            <label
              key={o.id}
              className={cn(
                "flex cursor-pointer gap-3 rounded-md border-2 p-4 transition-colors duration-120",
                visibility === o.id ? "border-primary bg-primary/5" : "border-line hover:border-ink",
              )}
            >
              <Radio value={o.id} className="mt-0.5" />
              <span>
                <span className="flex items-center gap-2 font-ui text-[15px] font-semibold text-ink">
                  <o.icon aria-hidden className="size-4 stroke-[2] text-muted" /> {o.title}
                </span>
                <span className="block text-[15px] text-muted">{o.body}</span>
              </span>
            </label>
          ))}
        </RadioGroup>

        {visibility === "groups" ? (
          <div className="mt-4 rounded-md border border-line p-4">
            <p className="mb-3 font-ui text-[15px] font-semibold text-ink">Groups with access</p>
            {groups.length ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {groups.map((g) => (
                  <label key={g.id} className="flex items-center gap-3 rounded-md bg-page px-3 py-2.5 text-[15px]">
                    <Checkbox
                      checked={groupIds.includes(g.id)}
                      onCheckedChange={(c) => setGroupIds((ids) => (c ? [...ids, g.id] : ids.filter((x) => x !== g.id)))}
                    />
                    <span className="flex-1 text-ink">{g.name}</span>
                    <span className="text-[15px] text-muted">{g.members} members</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-[15px] text-muted">
                No groups yet.{" "}
                <Link href="/admin/groups" className="xm-link">
                  Create a group
                </Link>{" "}
                first.
              </p>
            )}
          </div>
        ) : null}
      </fieldset>

    </Editor>
  );
}

export function ResourcesEditor({
  courseId,
  resources,
}: {
  courseId: string;
  resources: { id: string; title: string; description: string | null; file_name: string | null; file_size: number | null; external_url: string | null }[];
}) {
  const [mode, setMode] = useState<"file" | "link">("file");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<Uploaded | null>(null);
  const [pending, start] = useTransition();
  const { uploading, change } = useUploads();

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div>
        {resources.length ? (
          <ul className="divide-y divide-line rounded-md border border-line">
            {resources.map((r) => (
              <li key={r.id} className="flex items-center gap-3 p-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-sunken text-body">
                  {r.external_url ? <ExternalLink aria-hidden className="size-4 stroke-[2]" /> : <Link2 aria-hidden className="size-4 stroke-[2]" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-ui text-[15px] font-semibold text-ink" title={r.title}>{r.title}</p>
                  <p className="truncate text-[15px] text-muted">
                    {r.external_url ?? `${r.file_name ?? "File"}${r.file_size ? ` · ${formatBytes(r.file_size)}` : ""}`}
                  </p>
                </div>
                <MoreMenu name={r.title} remove={{ run: () => deleteResource(r.id), label: "Delete this file or link", title: `Delete “${r.title}”?`, allowed: true }} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<Link2 aria-hidden />} title="No files or links yet" body="Fact sheets, rates and brochures advisors can download with this course. Add the first one here." />
        )}
      </div>

      <form
        className="space-y-4 rounded-md bg-page p-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await keepPage(addResource)(courseId, {
              title,
              description,
              ...(mode === "file" && file
                ? { file_key: file.key, file_name: file.name, file_size: file.size, file_mime: file.type }
                : { external_url: url || null }),
            });
            if (!r.ok) return void notify.error("Not added", { description: r.error });
            notify.success("Added");
            setTitle("");
            setDescription("");
            setUrl("");
            setFile(null);
          });
        }}
      >
        <p className="font-ui text-[15px] font-semibold text-ink">Add a file or a link</p>
        <div className="inline-flex rounded-md border border-line bg-card p-1">
          {(["file", "link"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn("h-11 rounded-sm px-4 font-ui text-[15px] font-semibold", mode === m ? "bg-ink text-cloudy" : "text-body hover:bg-sunken")}
            >
              {m === "file" ? "Upload file" : "Link"}
            </button>
          ))}
        </div>
        <Field label="Title" htmlFor="res-title">
          <Input id="res-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Short description" htmlFor="res-desc" optional>
          <Input id="res-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {mode === "file" ? (
          <UploadsProvider value={change}>
            <Uploader
              kind="document"
              scope={`resources-${courseId.slice(0, 8)}`}
              label="File"
              hint="PDF, Word, PowerPoint or Excel, up to 200 MB."
              current={file ? { name: file.name, size: file.size } : null}
              onUploaded={(u) => {
                setFile(u);
                setTitle((typed) => typed || u.name.replace(/\.[^.]+$/, ""));
              }}
              onClear={() => setFile(null)}
            />
          </UploadsProvider>
        ) : (
          <Field label="Link" htmlFor="res-url">
            <Input id="res-url" type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
        )}
        <Button type="submit" loading={pending} disabled={uploading || title.trim().length < 2 || (mode === "file" ? !file : !url)}>
          Add it
        </Button>
        <p role="status" className="text-[15px] text-body empty:hidden">
          {uploading ? UPLOAD_WAIT : null}
        </p>
        <LeaveGuard on={uploading || Boolean(file)} uploading={uploading} />
      </form>
    </div>
  );
}

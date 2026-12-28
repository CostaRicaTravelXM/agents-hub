"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { saveRole } from "@/app/actions/roles";
import { Editor } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { Help } from "@/components/ui/help";
import { ACTIONS, ACTION_LABEL, MODULE_GROUPS, MODULES, actionLabel, allows, type Action, type ModuleDef, type Permissions } from "@/lib/permissions";

export type RoleFormRole = {
  id: string;
  name: string;
  description: string | null;
  systemKey: "admin" | "content_manager" | "agent" | null;
  permissions: Permissions;
  updatedAt: string;
};

/** Ticking Create, Edit or Delete also ticks View; unticking View clears the row. */
function toggle(permissions: Permissions, module: ModuleDef, action: Action, on: boolean): Permissions {
  const current = permissions[module.key] ?? [];
  let next: Action[];
  if (action === "read") next = on ? ["read", ...current.filter((a) => a !== "read")] : [];
  else next = on ? [...new Set<Action>(["read", ...current, action])] : current.filter((a) => a !== action);
  return { ...permissions, [module.key]: module.actions.filter((a) => next.includes(a)) };
}

const everything = (): Permissions => Object.fromEntries(MODULES.map((m) => [m.key, [...m.actions]]));
const viewEverything = (): Permissions => Object.fromEntries(MODULES.map((m) => [m.key, ["read"]]));

/**
 * A role: its name and, area by area, what it may view, create, edit and delete.
 * Admin and Travel agent are shown but locked.
 */
export function RoleForm({ role }: { role?: RoleFormRole }) {
  const router = useRouter();
  const locked = role?.systemKey === "admin" || role?.systemKey === "agent";
  const builtIn = Boolean(role?.systemKey);
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [permissions, setPermissions] = useState<Permissions>(role?.permissions ?? {});

  const fields = (
    <>
      {locked ? (
        <p role="note" className="flex items-start gap-3 rounded-md bg-sunken p-4 text-[15px] text-ink">
          <Lock aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-muted" />
          <span>
            {role?.systemKey === "admin"
              ? "Admins can always do everything, including managing the team and these roles. This role cannot be changed, so nobody can lock themselves out."
              : "Travel agents use the Hub and never see Admin. This role cannot be changed. To give someone access to Admin, give them another role."}
          </span>
        </p>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Role name" htmlFor="role-name" hint={builtIn && !locked ? "Built-in roles keep their name." : undefined}>
          <Input id="role-name" required value={name} onChange={(e) => setName(e.target.value)} maxLength={60} disabled={builtIn} placeholder="e.g. Librarian" autoComplete="off" />
        </Field>
        <Field label="Description" htmlFor="role-description" optional={!locked} hint={locked ? undefined : "Who this role is for."}>
          <Textarea id="role-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} disabled={locked} />
        </Field>
      </div>

      <fieldset disabled={locked} className="mx-0 min-w-0 border-0 p-0">
        <legend className="mb-4 flex items-center gap-1 font-ui text-[18px] font-semibold text-ink">
          What this role can do
          <Help about="What this role can do">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>An area without View does not appear in the menu.</li>
              <li>Create, Edit and Delete each include View.</li>
              <li>The team and the roles are always for admins only.</li>
            </ul>
          </Help>
        </legend>
        {locked ? null : (
          <div className="mb-4 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setPermissions(viewEverything())}>
              View everything
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => setPermissions(everything())}>
              Allow everything
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setPermissions({})}>
              Clear all
            </Button>
          </div>
        )}
        {/* Phones: each area with its own row of choices, so nothing hides off screen. */}
        <div className="space-y-5 md:hidden">
          {MODULE_GROUPS.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h3 className="mb-2 font-ui text-[15px] font-semibold text-muted">{group.label}</h3>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {group.modules.map((m) => (
                  <li key={m.key} className="p-4">
                    <p className="font-ui text-[15px] font-semibold text-ink">{m.label}</p>
                    <p className="text-[15px] text-muted">{m.hint}</p>
                    <div className="mt-2 flex flex-wrap gap-x-5">
                      {m.actions.map((a) => (
                        <label key={a} className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-ui text-[15px] text-ink">
                          <Checkbox checked={allows(permissions, m.key, a)} onCheckedChange={(on) => setPermissions((p) => toggle(p, m, a, on === true))} aria-label={`${m.label}: ${actionLabel(m, a)}`} />
                          {actionLabel(m, a)}
                        </label>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="hidden overflow-x-auto rounded-lg border border-line md:block">
          <table className="w-full min-w-[620px] border-collapse font-alt text-[15px] text-body">
            <thead>
              <tr className="bg-page">
                <th scope="col" className="border-b border-line px-4 py-3 text-left font-ui text-[15px] font-semibold text-muted">
                  Area
                </th>
                {ACTIONS.map((a) => (
                  <th key={a} scope="col" className="w-[84px] border-b border-line px-2 py-3 text-center font-ui text-[15px] font-semibold text-muted">
                    {ACTION_LABEL[a]}
                  </th>
                ))}
              </tr>
            </thead>
            {MODULE_GROUPS.map((group) => (
              <tbody key={group.label}>
                <tr>
                  <th scope="colgroup" colSpan={ACTIONS.length + 1} className="border-b border-line bg-sunken px-4 py-2 text-left font-ui text-[15px] font-semibold text-ink">
                    {group.label}
                  </th>
                </tr>
                {group.modules.map((m) => (
                  <tr key={m.key} className="transition-colors duration-120 hover:bg-page">
                    <th scope="row" className="border-b border-line px-4 py-3 text-left font-normal">
                      <span className="block font-ui text-[15px] font-semibold text-ink">{m.label}</span>
                      <span className="block text-[15px] text-muted">{m.hint}</span>
                    </th>
                    {ACTIONS.map((a) => {
                      const offered = m.actions.includes(a);
                      const label = actionLabel(m, a);
                      return (
                        <td key={a} className="border-b border-line px-2 py-3 text-center align-middle">
                          {offered ? (
                            <span className="inline-flex flex-col items-center gap-1">
                              <Checkbox
                                aria-label={`${m.label}: ${label}`}
                                checked={allows(permissions, m.key, a)}
                                onCheckedChange={(on) => setPermissions((p) => toggle(p, m, a, on === true))}
                              />
                              {label !== ACTION_LABEL[a] ? <span className="text-[15px] text-muted">{label}</span> : null}
                            </span>
                          ) : (
                            <span className="text-muted" title="Does not apply to this area">
                              <span aria-hidden>–</span>
                              <span className="sr-only">Does not apply</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </fieldset>
    </>
  );

  if (locked) return <div className="space-y-7">{fields}</div>;
  return (
    <Editor
      values={{ name, description, permissions }}
      openedAt={role?.updatedAt}
      save={(v, openedAt) => saveRole(role?.id ?? null, v, openedAt)}
      saveLabel={role ? "Save role" : "Create role"}
      done={role ? "Role saved" : "Role created"}
      onSaved={(data) => !role && data && router.push(`/admin/roles/${data.id}`)}
      idOf={(field) => `role-${field}`}
      className="space-y-7"
    >
      {fields}
    </Editor>
  );
}

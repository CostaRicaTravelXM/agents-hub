"use client";

import { createContext, useContext } from "react";
import { usePathname } from "next/navigation";
import { Eye } from "lucide-react";
import { allows, hasFullAccess, moduleForPath, type Action, type ModuleKey, type Permissions } from "@/lib/permissions";

const PermissionsContext = createContext<Permissions>({});

/** Set once in the Admin layout: what the signed-in person's role allows. */
export function PermissionsProvider({ permissions, children }: { permissions: Permissions; children: React.ReactNode }) {
  return <PermissionsContext.Provider value={permissions}>{children}</PermissionsContext.Provider>;
}

/**
 * Whether the role allows any of these actions in the area this page belongs to
 * (or in `module` when given). The server checks again on every save.
 */
export function useCan(action: Action | Action[], module?: ModuleKey) {
  const permissions = useContext(PermissionsContext);
  const pathname = usePathname();
  const area = module ?? moduleForPath(pathname);
  // Team and Roles are in no area: only admins open them.
  if (!area) return hasFullAccess(permissions);
  return (Array.isArray(action) ? action : [action]).some((a) => allows(permissions, area, a));
}

/** Shows its children only when the role allows the action here. */
export function Can({ action, module, children, fallback = null }: { action: Action | Action[]; module?: ModuleKey; children: React.ReactNode; fallback?: React.ReactNode }) {
  return useCan(action, module) ? children : fallback;
}

/**
 * Wraps a page's forms. A role that can only view gets a note and every field,
 * switch and button inside switched off; links and tabs keep working.
 */
export function ViewOnly({ children, module }: { children: React.ReactNode; module?: ModuleKey }) {
  const canChange = useCan(["create", "update", "delete"], module);
  if (canChange) return children;
  return (
    <>
      <p role="note" className="mb-5 flex items-start gap-3 rounded-md bg-sunken p-4 text-[15px] text-ink">
        <Eye aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[1.75] text-muted" />
        <span>Your role can view this page but not change it. Ask an admin if you need to make changes here.</span>
      </p>
      <fieldset disabled className="m-0 min-w-0 border-0 p-0">
        {children}
      </fieldset>
    </>
  );
}

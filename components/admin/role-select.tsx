"use client";

import { useTransition } from "react";
import { setUserRole } from "@/app/actions/admin";
import { NativeSelect } from "@/components/ui/form";
import { notify } from "@/components/ui/toast";

export type RoleOption = { value: string; label: string; /** What the role can do, in a few words. */ summary: string };

/** Admins change what an account can do. `role` and each option's value are a built-in key or a custom role's id. */
export function RoleSelect({ userId, role, roles }: { userId: string; role: string; roles: RoleOption[] }) {
  const [pending, start] = useTransition();
  return (
    <div>
      <label htmlFor="role" className="mb-2 block font-ui text-[14px] font-semibold text-ink">
        Role
      </label>
      <NativeSelect
        id="role"
        defaultValue={role}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          start(async () => {
            const r = await setUserRole(userId, next);
            if (!r.ok) {
              e.target.value = role;
              return void notify.error("Role not changed", { description: r.error });
            }
            notify.success("Role updated");
          });
        }}
      >
        {roles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label} ({r.summary})
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

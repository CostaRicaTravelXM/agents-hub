"use client";

import Link from "next/link";
import Image from "next/image";
import { Award, LogOut, UserRound } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { keepPageAndSay } from "@/lib/keep-page";
import { cn, initials } from "@/lib/utils";

export function Avatar({ name, url, size = 40, className }: { name: string | null; url?: string | null; size?: number; className?: string }) {
  return (
    <span
      className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-pill bg-inverse font-ui font-semibold text-cloudy", className)}
      style={{ width: size, height: size, fontSize: Math.max(15, Math.round(size * 0.36)) }}
    >
      {url ? <Image src={url} alt="" fill sizes={`${size}px`} className="object-cover" unoptimized /> : initials(name)}
    </span>
  );
}

/**
 * The account, top right, from 1024px: a round button showing only the picture
 * (or the initials), the bell's sibling in size, ring and hover. The name and
 * email are inside the menu, with Profile, Certificates and Sign out. Below
 * 1024px the account lives in the bottom tabs instead, and this is not shown.
 */
export function AccountMenu({
  name,
  email,
  avatarUrl,
  className,
}: {
  name: string | null;
  email: string;
  avatarUrl?: string | null;
  className?: string;
}) {
  // Non-modal: a modal menu locks page scroll and sets pointer-events: none on
  // <body>. If a menu item navigates while that lock is held, the next page can
  // open with the header and tabs unresponsive.
  return (
    <Menu modal={false}>
      <MenuTrigger
        aria-label="Account menu"
        title={name ?? email}
        className={cn(
          "grid size-12 shrink-0 place-items-center rounded-pill border border-line bg-card text-ink shadow-card transition-colors duration-120 ease-standard hover:border-ink data-[state=open]:border-ink",
          className,
        )}
      >
        <Avatar name={name} url={avatarUrl} size={40} />
      </MenuTrigger>
      <MenuContent align="end" side="bottom" className="w-[min(288px,calc(100vw-24px))]">
        <div data-account-summary className="flex items-center gap-3 px-3 pt-2 pb-3">
          <Avatar name={name} url={avatarUrl} size={40} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-ui text-[15px] font-semibold text-ink" title={name ?? email}>
              {name ?? email}
            </p>
            {name ? (
              <p className="truncate text-[15px] text-muted" title={email}>
                {email}
              </p>
            ) : null}
          </div>
        </div>
        <MenuSeparator />
        <MenuItem asChild>
          <Link href="/profile">
            <UserRound aria-hidden /> Profile
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link href="/certificates">
            <Award aria-hidden /> Certificates
          </Link>
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => void keepPageAndSay(signOut)()}>
          <LogOut aria-hidden /> Sign out
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

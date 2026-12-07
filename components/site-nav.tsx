"use client";

import { Suspense, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LinkIcon, LogOutIcon, UploadIcon, UsersIcon } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { logout } from "@/app/dridha/login/actions";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  navigationMenuTriggerStyle,
} from "@/components/ui/navigation-menu";
import { cn } from "@/lib/utils";
import { routes } from "@/lib/routes";
import { ROLE_LABELS, homeFor, sectionsFor, type Role, type Section } from "@/lib/roles";

type NavUser = { name: string; email: string; role: Role };
type NavItem = { href: string; label: string };

/** Sections opened from the avatar menu instead of the tab bar. */
const MENU_SECTIONS: { key: Section; icon: typeof UploadIcon }[] = [
  { key: "import", icon: UploadIcon },
  { key: "users", icon: UsersIcon },
];
const MENU_KEYS = new Set<Section>(MENU_SECTIONS.map((s) => s.key));

/** `user` is null while the login streams in: the bar shows without tabs. */
export function SiteNav({ user }: { user: NavUser | null }) {
  const items = user ? sectionsFor(user.role).filter((s) => !MENU_KEYS.has(s.key)) : [];
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/70 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href={user ? homeFor(user.role) : routes.dashboard} className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <LinkIcon className="size-3.5" />
          </span>
          <span className="hidden sm:inline">Influencer Links</span>
        </Link>

        {/* The pathname is only known at request time, so the active state streams in. */}
        <Suspense fallback={<NavLinks items={items} pathname={null} />}>
          <ActiveNavLinks items={items} />
        </Suspense>

        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          {user ? (
            <UserMenu user={user} />
          ) : (
            <form action={logout}>
              <Button type="submit" variant="ghost" size="sm" className="text-muted-foreground">
                <LogOutIcon data-icon="inline-start" />
                <span className="hidden sm:inline">Log out</span>
              </Button>
            </form>
          )}
        </div>
      </div>
    </header>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase();
}

function UserMenu({ user }: { user: NavUser }) {
  const [pending, startTransition] = useTransition();
  const links = sectionsFor(user.role).filter((s) => MENU_KEYS.has(s.key));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" className="rounded-full" aria-label={`Account menu for ${user.name}`} />
        }
      >
        <Avatar>
          <AvatarFallback className="bg-primary text-xs font-medium text-primary-foreground">
            {initials(user.name)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-0.5 py-1.5 font-normal">
            <span className="truncate text-sm font-medium text-foreground">{user.name}</span>
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
            <span className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        {links.length > 0 && (
          <>
            <DropdownMenuSeparator />
            {links.map((link) => {
              const Icon = MENU_SECTIONS.find((m) => m.key === link.key)!.icon;
              return (
                <DropdownMenuItem key={link.key} render={<Link href={link.href} />}>
                  <Icon />
                  {link.label}
                </DropdownMenuItem>
              );
            })}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => startTransition(() => logout())}>
          <LogOutIcon />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ActiveNavLinks({ items }: { items: NavItem[] }) {
  return <NavLinks items={items} pathname={usePathname()} />;
}

function NavLinks({ items, pathname }: { items: NavItem[]; pathname: string | null }) {
  return (
    // On narrow screens the tabs scroll sideways instead of pushing the header off-screen.
    <NavigationMenu className="min-w-0 overflow-x-auto [scrollbar-width:none] sm:ml-4">
      <NavigationMenuList className="w-max gap-0.5">
        {items.map((item) => {
          const active =
            pathname !== null && (item.href === routes.dashboard ? pathname === routes.dashboard : pathname.startsWith(item.href));
          return (
            <NavigationMenuItem key={item.href}>
              <NavigationMenuLink
                active={active}
                render={<Link href={item.href} />}
                className={cn(
                  navigationMenuTriggerStyle(),
                  "h-8 bg-transparent px-3 text-muted-foreground hover:text-foreground data-active:bg-muted data-active:text-foreground",
                )}
              >
                {item.label}
              </NavigationMenuLink>
            </NavigationMenuItem>
          );
        })}
      </NavigationMenuList>
    </NavigationMenu>
  );
}

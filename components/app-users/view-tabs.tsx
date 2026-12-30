import Link from "next/link";
import { CalendarDaysIcon, SmartphoneIcon, UsersIcon } from "lucide-react";
import { PendingNav } from "@/components/pending-nav";
import { routes } from "@/lib/routes";
import type { StoreRange } from "@/lib/stores/range";

/** The App Users page shows one of these at a time, picked with ?tab=. */
export type AppUsersTab = "users" | "groups" | "installed";

export const parseAppUsersTab = (value: unknown): AppUsersTab => (value === "installed" || value === "groups" ? value : "users");

const TABS: { key: AppUsersTab; label: string; icon: React.ReactNode }[] = [
  { key: "users", label: "Downloads & users", icon: <UsersIcon /> },
  { key: "groups", label: "By week & code", icon: <CalendarDaysIcon /> },
  { key: "installed", label: "Installed & deleted", icon: <SmartphoneIcon /> },
];

/** The dates are kept when switching. */
function tabHref(tab: AppUsersTab, range: StoreRange) {
  const query = new URLSearchParams({ tab });
  if (range.key === "custom") {
    query.set("from", range.from);
    query.set("to", range.to);
  } else query.set("range", range.key);
  return `${routes.appUsers}?${query}`;
}

export function AppUsersTabs({ tab, range }: { tab: AppUsersTab; range: StoreRange }) {
  return (
    <PendingNav className="mb-6 items-end border-b">
      <nav aria-label="App Users view" className="flex gap-1">
        {TABS.map(({ key, label, icon }) => (
          <Link
            key={key}
            href={tabHref(key, range)}
            scroll={false}
            aria-current={key === tab ? "page" : undefined}
            className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors sm:px-4 [&_svg]:size-4 ${
              key === tab
                ? "border-primary text-foreground [&_svg]:text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {icon}
            {label}
          </Link>
        ))}
      </nav>
    </PendingNav>
  );
}

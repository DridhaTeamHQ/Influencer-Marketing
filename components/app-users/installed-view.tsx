import type { ReactNode } from "react";
import { headers } from "next/headers";
import { AppleIcon, DownloadIcon, PlayIcon, RotateCcwIcon, SigmaIcon, SmartphoneIcon, Trash2Icon } from "lucide-react";
import { StatCard } from "@/components/analytics/stat-card";
import { CalculationLabel, type Calculation } from "@/components/app-users/calculation-label";
import { count, shortDate } from "@/components/app-users/daily-table";
import { InstalledTable } from "@/components/app-users/installed-table";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getInstalledData, overallOf, type InstalledDay, type InstalledNumbers, type InstalledStore } from "@/lib/app-users/installed";
import { timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { StoreRange } from "@/lib/stores/range";
import type { Accuracy } from "@/lib/stores/stats";
import { connectedStores, getSyncStatus, syncStaleStoresLater } from "@/lib/stores/sync";

const STORE_NAMES = { GOOGLE_PLAY: "Google Play", APP_STORE: "App Store" } as const;

/** When each store's reports were last copied. */
export async function StoresSynced() {
  const statuses = await Promise.all(connectedStores().map(async (store) => ({ store, ...(await getSyncStatus(store)) })));
  return (
    <span className="text-xs text-muted-foreground">
      {statuses.map((s) => `${STORE_NAMES[s.store]}: ${s.syncedAt ? `synced ${timeAgo(s.syncedAt)}` : "not synced yet"}`).join(" · ")}
    </span>
  );
}

/** The "Installed & deleted" tab: who still has the app, deleted it or installed it again, per store. */
export async function InstalledView({ range }: { range: StoreRange }) {
  // Copies new store reports after this response if they're stale, as the Ads page does.
  syncStaleStoresLater((await headers()).get("x-vercel-oidc-token"));
  const [data, statuses] = await Promise.all([
    getInstalledData(range),
    Promise.all(connectedStores().map(async (store) => ({ store, ...(await getSyncStatus(store)) }))),
  ]);
  const { days, android, ios } = data;
  const allTime = range.key === "all";
  const from = days[0]?.date ?? range.from;
  const to = days.at(-1)?.date ?? range.to;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {allTime && "All time · "}
          {from === to ? shortDate(from, true) : `${shortDate(from, true)} – ${shortDate(to, true)}`}
          {days.length > 0 && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {days.length} {days.length === 1 ? "day" : "days"}
            </span>
          )}
        </h2>
        <StoreRangeFilter
          range={allTime ? { ...range, from, to } : range}
          basePath={routes.appUsers}
          params={{ tab: "installed" }}
          keys={["all"]}
        />
      </div>

      {statuses.map(
        (s) =>
          s.error && (
            <p key={s.store} role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm break-words text-destructive">
              {STORE_NAMES[s.store]}: last sync failed, so the newest days may be missing. {s.error}
            </p>
          ),
      )}

      {!android.through && !ios.through ? (
        <p className="py-10 text-center text-sm text-muted-foreground">The stores have no reports for these dates</p>
      ) : (
        <>
          <InstalledCards android={android} ios={ios} days={days} />
          <p className="text-sm text-muted-foreground">
            Still installed doesn’t mean using it: the store reports don’t say how many people open the app.
          </p>
          <Card>
            <CardHeader>
              <CardTitle>Day by day</CardTitle>
              <CardDescription>Newest first. “—” means the store has no number for the day.</CardDescription>
            </CardHeader>
            <CardContent>
              <InstalledTable {...data} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

/** Still installed = downloads + reinstalls − deletions, always counted from the first download. */
function installedCalculation({ totals, installedFrom, through }: InstalledStore, apple: boolean): Calculation {
  return {
    title: `Where the ${count(totals.installed)} comes from`,
    intro: through ? `Counted from the first download up to ${shortDate(through, false)}:` : undefined,
    rows: [
      { label: "First-time downloads", value: count(installedFrom.downloads) },
      { label: "+ Reinstalled", value: count(installedFrom.reinstalled) },
      { label: apple ? "− Deleted (known ones)" : "− Deleted", value: count(installedFrom.deleted) },
      { label: "= Still installed", value: count(totals.installed) },
    ],
    note: apple
      ? "Apple doesn’t report this number, and hides small deletion counts. Every hidden deletion makes the real number lower."
      : "Google hasn’t reported its own count for these dates.",
  };
}

/** The latest day Google Play has reinstalls for, with its numbers. */
function latestReinstalls(days: InstalledDay[]) {
  const day = days.findLast((d) => d.android.reinstalled && d.android.downloads !== null);
  if (!day) return null;
  const { downloads, reinstalled } = day.android;
  return { day: shortDate(day.date, false), all: count(downloads! + reinstalled!), first: count(downloads), again: count(reinstalled) };
}

/** At most this many months or days in a popup; the ones before are added up as "Earlier". */
const HISTORY_ROWS = 6;

/** A store's number split over time, oldest first: by month, or by day when the dates are inside one month. */
function historyOf(days: InstalledDay[], store: "android" | "ios", key: Key) {
  const known = days.filter((d) => d[store][key] !== null);
  const [first, last] = [known[0]?.date, known.at(-1)?.date];
  if (!first || !last) return [];
  const byMonth = first.slice(0, 7) !== last.slice(0, 7);
  const withYear = first.slice(0, 4) !== last.slice(0, 4);
  const groups = new Map<string, { label: string; date: string; sum: number; latest: number }>();
  for (const d of known) {
    const id = byMonth ? d.date.slice(0, 7) : d.date;
    const label = byMonth
      ? new Date(`${id}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", year: withYear ? "numeric" : undefined, timeZone: "UTC" })
      : shortDate(d.date, false);
    const n = d[store][key]!;
    groups.set(id, { label, date: d.date, sum: (groups.get(id)?.sum ?? 0) + n, latest: n });
  }
  return [...groups.values()];
}

/** What one store's number is made of: its months (or days) added up to the total on the card. */
function storeCalculation(days: InstalledDay[], store: "android" | "ios", key: Key, title: string, total: number | null, note: string): Calculation {
  const history = historyOf(days, store, key);
  const heading = `Where the ${count(total)} comes from`;
  if (key === "installed") {
    // A count of phones on a day, so it's followed over time instead of added up.
    return {
      title: heading,
      intro: "Phones with the app, counted by Google on:",
      rows: history.slice(-HISTORY_ROWS).map((g) => ({ label: shortDate(g.date, false), value: count(g.latest) })),
      note,
    };
  }
  const earlier = history.slice(0, -HISTORY_ROWS);
  return {
    title: heading,
    rows: [
      ...(earlier.length ? [{ label: "Earlier", value: count(earlier.reduce((sum, g) => sum + g.sum, 0)) }] : []),
      ...history.slice(-HISTORY_ROWS).map((g) => ({ label: g.label, value: count(g.sum) })),
      { label: `= ${title}`, value: count(total) },
    ],
    note,
  };
}

type Key = keyof InstalledNumbers;

/** What one store's number is and how sure it is. */
function noteFor(key: Key, store: "android" | "ios", accuracy: Accuracy, days: InstalledDay[]) {
  if (store === "ios") {
    return key === "deleted"
      ? "From Apple’s report, plus any all-time total entered on the Import page. Apple leaves small counts out for privacy, so the real number is higher."
      : "Apple’s own numbers, from its Sales reports.";
  }
  if (key === "reinstalled") {
    const latest = latestReinstalls(days);
    return `All installs − first-time installs, for each day.${latest ? ` On ${latest.day}: ${latest.all} − ${latest.first} = ${latest.again}.` : ""} Both come from Google Play, but someone installing on a second phone can count here too.`;
  }
  if (key === "installed") return "Google’s own count of phones that have the app and were online in the last 30 days. The last one is the number on the card.";
  if (key === "downloads" && accuracy === "estimate") return "Google hasn’t published install reports yet, so these are installs from the store listing.";
  return "Google Play’s own numbers, from its installs report.";
}

type Row = "both" | "android" | "ios";

/** The cards of every row, so the same number is always in the same column. */
const CARDS: { key: Key; title: string; icon: ReactNode; accent?: "others" | "signups"; iosWords?: string }[] = [
  // Apple leaves some deletions out, so with iPhone in it, deleted is a minimum and what's left a maximum.
  { key: "installed", title: "Still installed", icon: <SmartphoneIcon />, iosWords: "Up to" },
  { key: "deleted", title: "Deleted", icon: <Trash2Icon />, accent: "others", iosWords: "At least" },
  { key: "reinstalled", title: "Reinstalled", icon: <RotateCcwIcon />, accent: "signups" },
  { key: "downloads", title: "Downloads", icon: <DownloadIcon /> },
];

/** Three rows of the same four cards: both stores together, Android and iPhone. */
function InstalledCards({ android, ios, days }: { android: InstalledStore; ios: InstalledStore; days: InstalledDay[] }) {
  const overall = overallOf(android, ios);
  const stores = { both: overall, android, ios };
  const dayOf = (store: InstalledStore) => store.through && shortDate(store.through, false);
  const [androidDay, iosDay] = [dayOf(android), dayOf(ios)];

  /** An Overall number, with where each store's part really comes from. */
  const totalCalculation = (key: Key, title: string): Calculation => {
    const parts = { android: `Google Play’s own number, up to ${androidDay}`, ios: `Apple’s own number, up to ${iosDay}` };
    if (key === "downloads" && android.accuracy.downloads === "estimate") parts.android = `Installs from the store listing, up to ${androidDay}`;
    if (key === "deleted") parts.ios = `The deletions Apple reports, up to ${iosDay}`;
    if (key === "installed") {
      const { downloads, reinstalled, deleted } = ios.installedFrom;
      if (android.accuracy.installed === "exact") parts.android = `Google’s own count of phones on ${androidDay}`;
      parts.ios = `${count(downloads)} downloads + ${count(reinstalled)} reinstalled − ${count(deleted)} deleted, from the first download up to ${iosDay}`;
    }
    if (key === "reinstalled") {
      const latest = latestReinstalls(days);
      parts.android = latest
        ? `All installs − first-time installs, for each day in these dates. On ${latest.day}: ${latest.all} − ${latest.first} = ${latest.again}`
        : `All installs − first-time installs, for each day in these dates`;
    }
    const line = (store: "android" | "ios", label: string) => ({
      label,
      value: count(stores[store].totals[key]),
      detail: stores[store].totals[key] === null ? "No report for these dates" : parts[store],
    });
    return {
      title: `Where the ${count(overall.totals[key])} comes from`,
      rows: [line("android", "Android"), line("ios", "+ iPhone"), { label: `= ${title}`, value: count(overall.totals[key]) }],
      note:
        key === "installed"
          ? "Real numbers from the store reports. It’s an estimate because Apple hides some deletions, so the real total is lower."
          : key === "reinstalled"
            ? "Real numbers from the store reports. It’s an estimate because Google doesn’t give reinstalls directly."
            : key === "deleted"
              ? "Real numbers from the store reports. Apple hides small counts, so the real total is higher."
              : "Real numbers from the store reports. First-time downloads only, also of people who deleted the app later.",
    };
  };

  /** Every card's label opens the real numbers behind it. */
  const label = (key: Key, title: string, row: Row) => {
    const { totals, accuracy } = stores[row];
    if (totals[key] === null) return null;
    const calculation =
      row === "both"
        ? totalCalculation(key, title)
        : key === "installed" && accuracy.installed === "estimate"
          ? installedCalculation(stores[row] as InstalledStore, row === "ios")
          : storeCalculation(days, row, key, title, totals[key], noteFor(key, row, accuracy[key], days));
    return <CalculationLabel accuracy={accuracy[key]} {...calculation} />;
  };

  /** One short line under each number, so all cards are the same height. */
  const hint = (key: Key, row: Row) => {
    const { totals: t, accuracy } = stores[row];
    if (t[key] === null) return "Not reported";
    if (row === "both") return ios.totals[key] === null ? "Android only" : android.totals[key] === null ? "iPhone only" : "Android + iPhone";
    if (key === "downloads") return "First-time downloads";
    if (key === "reinstalled") return "Installed again after having it";
    if (key === "deleted") {
      if (row === "ios") return "Apple doesn’t report them all";
      return t.downloads ? `${Math.round((t.deleted! / t.downloads) * 100)} for every 100 downloads` : "Counted by Google Play";
    }
    return accuracy.installed === "estimate" ? "Worked out, not from the store" : `Phones with the app on ${androidDay}`;
  };

  const rows: { row: Row; title: string; icon: ReactNode; note: string }[] = [
    {
      row: "both",
      title: "Overall",
      icon: <SigmaIcon className="text-primary" />,
      note: [androidDay && `Google Play up to ${androidDay}`, iosDay && `App Store up to ${iosDay}`].filter(Boolean).join(", "),
    },
    {
      row: "android",
      title: "Android",
      icon: <PlayIcon className="text-chart-2" />,
      note: androidDay ? `Google Play, published up to ${androidDay}` : "No reports for these dates",
    },
    {
      row: "ios",
      title: "iPhone",
      icon: <AppleIcon className="text-chart-1" />,
      note: iosDay ? `App Store, published up to ${iosDay}` : "No reports for these dates",
    },
  ];

  return rows.map(({ row, title, icon, note }) => (
    <section key={row} className="space-y-3">
      <h3 className="flex flex-wrap items-center gap-2 font-medium [&_svg]:size-4">
        {icon}
        {title}
        <span className="text-sm font-normal text-muted-foreground">{note}</span>
      </h3>
      {/* Four in a row only when each has room for its label on one line. */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {CARDS.map((card) => {
          const value = count(stores[row].totals[card.key]);
          const words = row !== "android" && ios.totals[card.key] !== null && card.iosWords;
          return (
            <StatCard
              key={card.key}
              label={card.title}
              tag={label(card.key, card.title, row)}
              value={words ? `${words} ${value}` : value}
              hint={hint(card.key, row)}
              icon={card.icon}
              accent={card.accent ?? (row === "both" ? "primary" : row)}
            />
          );
        })}
      </div>
    </section>
  ));
}

import { Suspense } from "react";
import { connection } from "next/server";
import {
  AppleIcon,
  DownloadIcon,
  InfoIcon,
  MegaphoneIcon,
  PlayIcon,
  SmartphoneIcon,
  TicketIcon,
  TicketXIcon,
  TriangleAlertIcon,
  UsersIcon,
  WalletIcon,
} from "lucide-react";
import { DailyTable, cost, count, percent, spent } from "@/components/app-users/daily-table";
import { InstallsChart } from "@/components/app-users/installs-chart";
import { SignupsChart } from "@/components/app-users/signups-chart";
import { AppUsersSyncButton } from "@/components/app-users/sync-button";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getInstallsComparison } from "@/lib/app-users/comparison";
import { appUsersSyncStatus, syncAppUsersIfStale } from "@/lib/app-users/sync";
import { formatNumber, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { parseStoreRange, type StoreRangeKey } from "@/lib/stores/range";
import { indiaToday } from "@/lib/stores/shared";

/** Quick ranges: the app launched in Aug 2026, so longer ones would only repeat All time. */
const RANGE_KEYS = ["7d", "30d", "90d", "all"] as const satisfies readonly StoreRangeKey[];

const DESCRIPTION = "Store downloads, ad installs and new accounts in the DailyMattr app, side by side for every day.";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const dayOnly = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

export default function AppUsersPage({ searchParams }: PageProps<"/dridha/app-users">) {
  return (
    <>
      <PageHeader title="App Users" description={DESCRIPTION}>
        <AppUsersSyncButton />
      </PageHeader>
      <Suspense fallback={<AppUsersSkeleton />}>
        <AppUsersView searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function AppUsersSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-8 w-80" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 12 }, (_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}

async function AppUsersView({ searchParams }: Pick<PageProps<"/dridha/app-users">, "searchParams">) {
  // Ranges are relative to today, and sign-ups come in during the day, so today is included.
  await connection();
  const today = indiaToday();
  const range = parseStoreRange(await searchParams, today, { defaultKey: "all", endLagDays: 0 });
  const allTime = range.key === "all";
  // Picks up the newest sign-ups first when the saved copy is more than a few minutes old.
  await syncAppUsersIfStale();
  const [data, sync] = await Promise.all([
    // All time has no start, and nothing is known after today.
    getInstallsComparison({ from: allTime ? null : range.from, to: range.to < today ? range.to : today, today }),
    appUsersSyncStatus(),
  ]);
  const { days, totals: t, same, through, missing } = data;
  const failed = sync.error && (!sync.syncedAt || (sync.errorAt && sync.errorAt > sync.syncedAt)) ? sync.error : null;
  const syncError = failed && (
    <div role="alert" className="flex gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
      <p>
        <span className="font-medium">Couldn’t read the latest app users.</span> {failed}
        {data.saved > 0 && " The numbers below are from the last successful sync."}
      </p>
    </div>
  );

  if (data.saved === 0) {
    return (
      <div className="space-y-6">
        {syncError}
        <Card>
          <CardHeader>
            <CardTitle>No app users yet</CardTitle>
            <CardDescription>
              App users are read from the DailyMattr admin API when this page opens, every morning, and when you press Sync now.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AppUsersSyncButton />
          </CardContent>
        </Card>
      </div>
    );
  }

  // The days really shown: never before the first download or after today.
  const from = days[0]?.date ?? range.from;
  const to = days.at(-1)?.date ?? range.to;
  const dates = from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`;
  const sameDates = same && (same.from === same.to ? dayOnly(same.from) : `${dayOnly(same.from)} – ${dayOnly(same.to)}`);

  /** Stores that haven't published the last of these days yet. */
  const late = [
    { name: "Google Play", through: through.play },
    { name: "App Store", through: through.apple },
  ].filter((s): s is { name: string; through: string } => s.through !== null && s.through < to);
  const upTo = (day: string | null) => (day === null ? "No reports yet" : day < to ? `Published up to ${dayOnly(day)}` : "First-time downloads");
  const downloadsHint =
    t.downloads === null
      ? "Not published yet"
      : t.play === null
        ? "App Store only so far"
        : t.apple === null
          ? "Google Play only"
          : "Both stores, first-time";
  const reason = (key: "meta" | "google") => missing.find((m) => m.key === key)?.reason;

  const showUnknown = Boolean(t.unknown);
  const known = t.android === null || t.ios === null ? null : t.android + t.ios;
  const without = t.users === null ? null : t.users - (t.referred ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {allTime && "All time · "}
          {dates}
          {days.length > 0 && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {days.length} {days.length === 1 ? "day" : "days"}
            </span>
          )}
        </h2>
        {/* All time starts at the first download, so the date boxes show that day too. */}
        <StoreRangeFilter range={allTime ? { ...range, from, to } : range} basePath={routes.appUsers} keys={RANGE_KEYS} />
      </div>

      <p className="text-xs text-muted-foreground">
        {formatNumber(data.saved)} app users saved
        {data.latestJoinedAt && <> · newest joined {timeAgo(data.latestJoinedAt)}</>}
        {sync.syncedAt && <> · synced {timeAgo(sync.syncedAt)}</>}. Only users who verified their phone number are listed by
        the CMS.
      </p>

      {syncError}

      {days.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No downloads or sign-ups in these dates</p>
      ) : (
        <>
          {late.length > 0 && (
            <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">The stores publish downloads a few days late:</span>{" "}
              {late.map((s) => `${s.name} is in up to ${dayOnly(s.through)}`).join(", ")}.{" "}
              {same
                ? `To compare them with ads and app users, pick dates up to ${dayOnly(same.to)}.`
                : "No day in these dates has every source yet, so they can’t be compared; pick earlier dates."}
            </p>
          )}

          {/* Rows of four, in the order of the table: what the ads cost comes last. */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total downloads" value={count(t.downloads)} hint={downloadsHint} icon={<DownloadIcon />} />
            <StatCard label="Google Play downloads" value={count(t.play)} hint={upTo(through.play)} icon={<PlayIcon />} accent="android" />
            <StatCard label="App Store downloads" value={count(t.apple)} hint={upTo(through.apple)} icon={<AppleIcon />} accent="ios" />
            <StatCard
              label="App users"
              value={count(t.users)}
              hint={same ? `${percent(same.totals.users, same.totals.downloads)} of downloads, ${sameDates}` : "New accounts"}
              icon={<UsersIcon />}
            />
            <StatCard label="Meta ad installs" value={count(t.meta)} hint={reason("meta") ?? "Counted by Meta Ads"} icon={<MegaphoneIcon />} accent="others" />
            <StatCard label="Google ad installs" value={count(t.google)} hint={reason("google") ?? "Counted by Google Ads"} icon={<MegaphoneIcon />} accent="others" />
            <StatCard label="Android users" value={count(t.android)} hint={`${percent(t.android, known)} of known platforms`} icon={<SmartphoneIcon />} accent="android" />
            <StatCard label="iOS users" value={count(t.ios)} hint={`${percent(t.ios, known)} of known platforms`} icon={<AppleIcon />} accent="ios" />
            <StatCard label="With referral code" value={count(t.referred)} hint={`${percent(t.referred, t.users)} of app users`} icon={<TicketIcon />} />
            <StatCard label="Without referral code" value={count(without)} hint={`${percent(without, t.users)} of app users`} icon={<TicketXIcon />} accent="others" />
            <StatCard
              label="Cost per install"
              value={cost(t.costPerInstall)}
              hint={t.costPerInstall === null ? "No install ads in these dates" : `${spent(t.spend)} ÷ ${count(t.ads)} ad installs`}
              icon={<WalletIcon />}
              accent="signups"
            />
            <StatCard
              label="Cost per app user"
              value={cost(t.costPerUser)}
              hint={t.costPerUser === null ? "No install ads in these dates" : `${spent(t.spend)} ÷ ${count(t.paidUsers)} app users on ad days`}
              icon={<WalletIcon />}
              accent="signups"
            />
          </div>

          <Card>
            <CardContent>
              <Tabs defaultValue="installs" className="gap-4">
                <TabsList>
                  <TabsTrigger value="installs">Installs per day</TabsTrigger>
                  <TabsTrigger value="users">App users per day</TabsTrigger>
                </TabsList>
                <TabsContent value="installs" className="space-y-4">
                  <CardDescription>
                    Bars: downloads{late.length > 0 && ` (complete to ${dayOnly(late.map((s) => s.through).sort()[0]!)})`}. Lines:
                    ad installs, app users.
                  </CardDescription>
                  <InstallsChart data={days} />
                </TabsContent>
                <TabsContent value="users" className="space-y-4">
                  <CardDescription>By platform, on the India day the account was created.</CardDescription>
                  <SignupsChart data={days} showUnknown={showUnknown} />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          {/* As wide as the window, because the page's column is too narrow for this many columns; on small screens the two are the same. */}
          <Card className="mx-[min(0px,calc(50%-50vw+2rem))]">
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                Day by day
                <Tooltip>
                  <TooltipTrigger
                    render={<button type="button" aria-label="How these numbers are counted" className="text-muted-foreground hover:text-foreground" />}
                  >
                    <InfoIcon className="size-3.5" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-80 flex-col items-start gap-1.5 text-left">
                    <p>Each source counts in its own way, so they never match exactly. Ad installs are already part of store downloads: don’t add them up.</p>
                    <p>Downloads are first-time downloads, without reinstalls.</p>
                    <p>Ads and app users are counted in India days. The stores’ days start at another hour (Google Play’s around 1 PM in India), so compare a week or more, not single days.</p>
                    <p>Ad installs are what Meta and Google credit to their install campaigns. Installs from clicks campaigns only show in the downloads.</p>
                    <p>Ad cost is the spend on install campaigns only. Per install divides it by the ad installs, as on the Ads page; per app user divides it by all new app users of days with spend, also those who didn’t come from an ad.</p>
                    <p>App users are new accounts with a verified phone number. Their platform comes from the device id in the CMS; “Unknown” users have none.</p>
                  </TooltipContent>
                </Tooltip>
              </CardTitle>
              <CardDescription>Newest first. “—” means that source has no number for the day.</CardDescription>
            </CardHeader>
            <CardContent>
              <DailyTable days={days} totals={t} same={same} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

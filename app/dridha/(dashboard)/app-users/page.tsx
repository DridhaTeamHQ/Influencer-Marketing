import { Suspense } from "react";
import { connection } from "next/server";
import { AppleIcon, SmartphoneIcon, TicketIcon, TicketXIcon, TriangleAlertIcon, UsersIcon } from "lucide-react";
import { SignupsChart } from "@/components/app-users/signups-chart";
import { AppUsersSyncButton } from "@/components/app-users/sync-button";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getAppUserStats, type AppUserTotals } from "@/lib/app-users/stats";
import { appUsersSyncStatus, syncAppUsersIfStale } from "@/lib/app-users/sync";
import { formatNumber, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { parseStoreRange, type StoreRangeKey } from "@/lib/stores/range";
import { indiaToday } from "@/lib/stores/shared";

/** Quick ranges: the app's first sign-up was in Aug 2026, so longer ones would only repeat All time. */
const RANGE_KEYS = ["7d", "30d", "90d", "all"] as const satisfies readonly StoreRangeKey[];

const DESCRIPTION = "Every new account in the DailyMattr app, per day (India time), read from the DailyMattr admin API.";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" });
const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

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
        {Array.from({ length: 4 }, (_, i) => (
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
  const [stats, sync] = await Promise.all([
    getAppUserStats({ from: allTime ? null : range.from, to: range.to < today ? range.to : today }),
    appUsersSyncStatus(),
  ]);
  const { days, totals: t } = stats;
  const failed = sync.error && (!sync.syncedAt || (sync.errorAt && sync.errorAt > sync.syncedAt)) ? sync.error : null;
  const syncError = failed && (
    <div role="alert" className="flex gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
      <p>
        <span className="font-medium">Couldn’t read the latest app users.</span> {failed}
        {stats.saved > 0 && " The numbers below are from the last successful sync."}
      </p>
    </div>
  );

  if (stats.saved === 0) {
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

  const known = t.android + t.ios;
  const showUnknown = t.unknown > 0;
  const noPlatform = t.total ? "No device ids in the CMS" : "No sign-ups in these dates";
  const rows = [...days].reverse();
  // The days really shown: never before the first sign-up or after today.
  const from = days[0]?.date ?? range.from;
  const to = days.at(-1)?.date ?? range.to;
  const dates = from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {allTime && "All time · "}
          {dates}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {days.length} {days.length === 1 ? "day" : "days"}
          </span>
        </h2>
        {/* All time starts at the first sign-up, so the date boxes show that day too. */}
        <StoreRangeFilter range={allTime ? { ...range, from, to } : range} basePath={routes.appUsers} keys={RANGE_KEYS} />
      </div>

      <p className="text-xs text-muted-foreground">
        {formatNumber(stats.saved)} app users saved
        {stats.latestJoinedAt && <> · newest joined {timeAgo(stats.latestJoinedAt)}</>}
        {sync.syncedAt && <> · synced {timeAgo(sync.syncedAt)}</>}. Only users who verified their phone number are listed by
        the CMS.
      </p>

      {syncError}

      {showUnknown && (
        <div role="status" className="space-y-1 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">
              {known === 0
                ? "iOS and Android can’t be split yet."
                : `${formatNumber(t.unknown)} sign-ups in these dates have no platform.`}
            </span>{" "}
            The platform comes from each user’s device id in the CMS (iOS ids look like C12EA27A-C7A5-…, Android ids like
            d51591b30f7e31d1); these users have none.
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Sign-ups"
          value={formatNumber(t.total)}
          hint={allTime ? `Since ${shortDate(from)}` : dates}
          icon={<UsersIcon />}
        />
        <StatCard
          label="Android"
          value={known || !t.total ? formatNumber(t.android) : "–"}
          hint={known ? `${share(t.android, known)} of sign-ups with a platform` : noPlatform}
          icon={<SmartphoneIcon />}
          accent="android"
        />
        <StatCard
          label="iOS"
          value={known || !t.total ? formatNumber(t.ios) : "–"}
          hint={known ? `${share(t.ios, known)} of sign-ups with a platform` : noPlatform}
          icon={<AppleIcon />}
          accent="ios"
        />
        <StatCard
          label="With referral code"
          value={formatNumber(t.referred)}
          hint={`${share(t.referred, t.total)} of sign-ups`}
          icon={<TicketIcon />}
        />
        <StatCard
          label="Without referral code"
          value={formatNumber(t.total - t.referred)}
          hint={`${share(t.total - t.referred, t.total)} of sign-ups`}
          icon={<TicketXIcon />}
          accent="others"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Sign-ups per day</CardTitle>
          <CardDescription>Android and iOS stacked, by the India day the account was created.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignupsChart data={days} showUnknown={showUnknown} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Day by day</CardTitle>
          <CardDescription>Newest first.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              {/* Two groups side by side: by platform (with the day's total), and by referral code. */}
              <TableRow className="hover:bg-transparent">
                <TableHead />
                <TableHead colSpan={showUnknown ? 4 : 3} className="text-center text-xs font-medium text-muted-foreground uppercase">
                  <span className="inline-flex items-center gap-1">
                    <SmartphoneIcon className="size-3.5" />
                    By platform
                  </span>
                </TableHead>
                <TableHead colSpan={2} className={`${GROUP_EDGE} whitespace-nowrap text-center text-xs font-medium text-muted-foreground uppercase`}>
                  <span className="inline-flex items-center gap-1">
                    <TicketIcon className="size-3.5" />
                    By referral code
                  </span>
                </TableHead>
              </TableRow>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Android</TableHead>
                <TableHead className="text-right">iOS</TableHead>
                {showUnknown && <TableHead className="text-right">No platform</TableHead>}
                <TableHead className="text-right">Total</TableHead>
                <TableHead className={`${GROUP_EDGE} ${SMALL} text-right`}>With code</TableHead>
                <TableHead className={`${SMALL} text-right`}>Without code</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={showUnknown ? 7 : 6} className="py-6 text-center text-muted-foreground">
                    No sign-ups in these dates.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((d) => (
                <TableRow key={d.date}>
                  <TableCell>
                    <span className="font-medium">{shortDate(d.date)}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{weekday(d.date)}</span>
                  </TableCell>
                  <NumberCells d={d} showUnknown={showUnknown} />
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-medium">Total</TableCell>
                <NumberCells d={t} showUnknown={showUnknown} />
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

/** The line between the platform columns and the referral code columns. */
const GROUP_EDGE = "border-l-2 border-border pl-4";
/** Referral code columns shrink to their content, leaving the width to the platform columns. */
const SMALL = "w-0 whitespace-nowrap";

function NumberCells({ d, showUnknown }: { d: AppUserTotals; showUnknown: boolean }) {
  const n = (v: number) => (v ? formatNumber(v) : <span className="text-muted-foreground">0</span>);
  return (
    <>
      <TableCell className="text-right tabular-nums">{n(d.android)}</TableCell>
      <TableCell className="text-right tabular-nums">{n(d.ios)}</TableCell>
      {showUnknown && <TableCell className="text-right tabular-nums text-muted-foreground">{formatNumber(d.unknown)}</TableCell>}
      <TableCell className="text-right font-medium tabular-nums">{formatNumber(d.total)}</TableCell>
      <TableCell className={`${GROUP_EDGE} ${SMALL} text-right tabular-nums`}>{n(d.referred)}</TableCell>
      <TableCell className={`${SMALL} text-right tabular-nums`}>{n(d.total - d.referred)}</TableCell>
    </>
  );
}

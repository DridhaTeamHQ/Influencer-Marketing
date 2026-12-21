import { Suspense } from "react";
import { connection } from "next/server";
import { AppleIcon, SmartphoneIcon, TicketIcon, TicketXIcon, TriangleAlertIcon, UsersIcon } from "lucide-react";
import { SignupsChart } from "@/components/app-users/signups-chart";
import { AppUsersSyncButton } from "@/components/app-users/sync-button";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getAppUserStats, type AppUserTotals } from "@/lib/app-users/stats";
import { appUsersSyncStatus, syncAppUsersIfStale } from "@/lib/app-users/sync";
import { formatNumber, timeAgo } from "@/lib/format";
import { indiaToday } from "@/lib/stores/shared";

const DESCRIPTION = "Every new account in the DailyMattr app, per day (India time), read from the DailyMattr admin API.";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" });
const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

export default function AppUsersPage() {
  return (
    <>
      <PageHeader title="App Users" description={DESCRIPTION}>
        <AppUsersSyncButton />
      </PageHeader>
      <Suspense fallback={<AppUsersSkeleton />}>
        <AppUsersView />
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

async function AppUsersView() {
  // All time up to today; sign-ups come in during the day, so today is included.
  await connection();
  const today = indiaToday();
  // Picks up the newest sign-ups first when the saved copy is more than a few minutes old.
  await syncAppUsersIfStale();
  const [stats, sync] = await Promise.all([getAppUserStats(today), appUsersSyncStatus()]);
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
  const rows = [...days].reverse();

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold tracking-tight">
        All time · {shortDate(days[0]?.date ?? today)} – {shortDate(today)}
        <span className="ml-2 text-sm font-normal text-muted-foreground">{days.length} days</span>
      </h2>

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
          hint={`Since ${shortDate(days[0]?.date ?? today)}`}
          icon={<UsersIcon />}
        />
        <StatCard
          label="Android"
          value={known ? formatNumber(t.android) : "–"}
          hint={known ? `${share(t.android, known)} of sign-ups with a platform` : "No device ids in the CMS"}
          icon={<SmartphoneIcon />}
          accent="android"
        />
        <StatCard
          label="iOS"
          value={known ? formatNumber(t.ios) : "–"}
          hint={known ? `${share(t.ios, known)} of sign-ups with a platform` : "No device ids in the CMS"}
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
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Android</TableHead>
                <TableHead className="text-right">iOS</TableHead>
                {showUnknown && <TableHead className="text-right">No platform</TableHead>}
                <TableHead className="text-right">
                  <span className="inline-flex items-center gap-1">
                    <TicketIcon className="size-3.5" />
                    With referral code
                  </span>
                </TableHead>
                <TableHead className="text-right">Without referral code</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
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

function NumberCells({ d, showUnknown }: { d: AppUserTotals; showUnknown: boolean }) {
  const n = (v: number) => (v ? formatNumber(v) : <span className="text-muted-foreground">0</span>);
  return (
    <>
      <TableCell className="text-right tabular-nums">{n(d.android)}</TableCell>
      <TableCell className="text-right tabular-nums">{n(d.ios)}</TableCell>
      {showUnknown && <TableCell className="text-right tabular-nums text-muted-foreground">{formatNumber(d.unknown)}</TableCell>}
      <TableCell className="text-right tabular-nums">{n(d.referred)}</TableCell>
      <TableCell className="text-right tabular-nums">{n(d.total - d.referred)}</TableCell>
      <TableCell className="text-right font-medium tabular-nums">{formatNumber(d.total)}</TableCell>
    </>
  );
}

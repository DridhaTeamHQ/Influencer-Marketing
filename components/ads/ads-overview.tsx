import { connection } from "next/server";
import { MousePointerClickIcon, SmartphoneIcon, WalletIcon } from "lucide-react";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GOOGLE_LINK_CODE, getGoogleResults, googleAdsMissingEnv, loadGoogleAds } from "@/lib/ads/google-ads";
import type { LinkResults } from "@/lib/ads/link-results";
import { META_LINK_CODE, getMetaResults, loadMetaAds } from "@/lib/ads/meta-ads";
import { metaAdsMissingEnv } from "@/lib/ads/meta-ads-sync";
import { formatNumber } from "@/lib/format";
import { routes } from "@/lib/routes";
import { ADS_RANGE_KEYS, ADS_RANGE_LABELS, type StoreRange } from "@/lib/stores/range";

const TITLE = "Ads overview";
const DESCRIPTION =
  "Spend across ad platforms, and everything our tracked ad links brought. The links are shared in more places than ads, so their clicks are counted here, not on each platform's page.";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const ratio = (a: number, b: number) => (b ? a / b : null);
const pct = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(2)}%`);
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });

export function AdsOverviewSkeleton() {
  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <div className="space-y-4">
        <Skeleton className="h-9 rounded-lg" />
        <div className="grid gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </>
  );
}

/** Spend in INR, or null when the platform isn't connected or has nothing saved for these dates. */
async function metaSpend(range: StoreRange) {
  if (metaAdsMissingEnv().length) return null;
  const loaded = await loadMetaAds(range).catch(() => null);
  return loaded?.data && loaded.data.account.currency === "INR" ? loaded.data.totals.spend : null;
}

async function googleSpend(range: StoreRange) {
  if (googleAdsMissingEnv().length) return null;
  const loaded = await loadGoogleAds(range).catch(() => null);
  return loaded?.data && loaded.data.account.currency === "INR" ? loaded.data.totals.cost : null;
}

type LinkSummary = {
  code: string;
  clicks: number;
  android: number;
  ios: number;
  installs: number;
  through: string | null;
  /** Android clicks on the days Google Play has installs for, so click → install compares like with like. */
  androidOnPlayDays: number;
};

function summarize(code: string, results: LinkResults): LinkSummary {
  const withInstalls = results.daily.filter((d) => d.installs !== null);
  return {
    code,
    clicks: results.daily.reduce((s, d) => s + d.clicks, 0),
    android: results.daily.reduce((s, d) => s + d.androidClicks, 0),
    ios: results.daily.reduce((s, d) => s + d.iosClicks, 0),
    installs: withInstalls.reduce((s, d) => s + (d.installs ?? 0), 0),
    through: withInstalls.at(-1)?.date ?? null,
    androidOnPlayDays: withInstalls.reduce((s, d) => s + d.androidClicks, 0),
  };
}

export async function AdsOverview({ range }: { range: StoreRange }) {
  await connection();
  const [meta, google, metaLink, googleLink] = await Promise.all([
    metaSpend(range),
    googleSpend(range),
    getMetaResults(range).catch(() => null),
    getGoogleResults(range).catch(() => null),
  ]);
  const links = [
    metaLink && { results: metaLink, summary: summarize(META_LINK_CODE, metaLink) },
    googleLink && { results: googleLink, summary: summarize(GOOGLE_LINK_CODE, googleLink) },
  ].filter((l) => l !== null);
  // "Current" runs past Google Play's latest day, so install numbers would mislead there.
  const showInstalls = range.key !== "current";
  const total = meta === null && google === null ? null : (meta ?? 0) + (google ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader title={TITLE} description={DESCRIPTION} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {shortDate(range.from)} – {shortDate(range.to)}
          <span className="ml-2 text-sm font-normal text-muted-foreground">{range.days} days</span>
        </h2>
        <StoreRangeFilter range={range} basePath={routes.ads} params={{ platform: "overview" }} keys={ADS_RANGE_KEYS} labels={ADS_RANGE_LABELS} />
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-medium text-muted-foreground">Spend</h3>
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard icon={<WalletIcon />} accent="ios" label="Total ad spend" value={total === null ? "—" : inr.format(total)} hint="Meta + Google, saved data" />
          <StatCard icon={<WalletIcon />} accent="others" label="Meta Ads" value={meta === null ? "—" : inr.format(meta)} hint={meta === null ? "Not connected or no saved data" : undefined} />
          <StatCard icon={<WalletIcon />} accent="android" label="Google Ads" value={google === null ? "—" : inr.format(google)} hint={google === null ? "Not connected or no saved data" : undefined} />
        </div>
      </section>

      {links.length ? (
        <section className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">Tracked ad links</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {links.map(({ summary: s }) => (
              <StatCard
                key={`clicks:${s.code}`}
                icon={<MousePointerClickIcon />}
                accent="ios"
                label={`Clicks on /r/${s.code}`}
                value={formatNumber(s.clicks)}
                hint={`${formatNumber(s.android)} Android · ${formatNumber(s.ios)} iOS · from everywhere the link is shared, bots left out`}
              />
            ))}
            {showInstalls &&
              links.map(({ summary: s }) => (
                <StatCard
                  key={`rate:${s.code}`}
                  icon={<SmartphoneIcon />}
                  label={`/r/${s.code} click → install`}
                  value={pct(ratio(s.installs, s.androidOnPlayDays))}
                  hint={
                    s.through
                      ? `${formatNumber(s.installs)} Google Play installs ÷ Android clicks, up to ${shortDate(s.through)}`
                      : "No Google Play data for these days yet"
                  }
                />
              ))}
          </div>
        </section>
      ) : (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          No tracked ad links yet. Add influencers with the link names “{META_LINK_CODE}” and “{GOOGLE_LINK_CODE}” to count their clicks here.
        </p>
      )}

      {links.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Tracked link clicks, day by day</CardTitle>
            <CardDescription>
              Newest first, in India time. Installs show “—” until Google Play has that day.
            </CardDescription>
          </CardHeader>
          <CardContent className="max-h-[28rem] overflow-y-auto px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Day</TableHead>
                  {links.map(({ summary: s }, i) => (
                    <LinkHeads key={s.code} code={s.code} last={i === links.length - 1} />
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...links[0].results.daily].reverse().map((day) => (
                  <TableRow key={day.date}>
                    <TableCell className="pl-6">{shortDate(day.date)}</TableCell>
                    {links.map(({ summary: s, results }, i) => {
                      const d = results.daily.find((r) => r.date === day.date);
                      return (
                        <LinkCells key={s.code} clicks={d?.clicks ?? 0} installs={d?.installs ?? null} last={i === links.length - 1} />
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function LinkHeads({ code, last }: { code: string; last: boolean }) {
  return (
    <>
      <TableHead className="text-right">/r/{code} clicks</TableHead>
      <TableHead className={last ? "pr-6 text-right" : "text-right"}>/r/{code} installs</TableHead>
    </>
  );
}

function LinkCells({ clicks, installs, last }: { clicks: number; installs: number | null; last: boolean }) {
  return (
    <>
      <TableCell className="text-right tabular-nums">{formatNumber(clicks)}</TableCell>
      <TableCell className={`${last ? "pr-6 " : ""}text-right tabular-nums${installs === null ? " text-muted-foreground" : ""}`}>
        {installs === null ? "—" : formatNumber(installs)}
      </TableCell>
    </>
  );
}

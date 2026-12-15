import Link from "next/link";
import { connection } from "next/server";
import {
  DownloadIcon,
  EyeIcon,
  GaugeIcon,
  MousePointerClickIcon,
  PercentIcon,
  WalletIcon,
} from "lucide-react";
import { SpendChart } from "@/components/ads/spend-chart";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { FetchNowButton } from "@/components/social/fetch-now-button";
import { StaleNotice } from "@/components/social/stale-notice";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  APP_CHANNEL,
  CHANNEL_LABELS,
  CUSTOMER_STATUS,
  GOOGLE_ADS_SCOPE,
  googleAdsMissingEnv,
  loadGoogleAds,
  type GoogleAdsReport,
  type GoogleBreakdown,
  type GoogleTotals,
} from "@/lib/ads/google-ads";
import { allAdsFetchAllowance } from "@/lib/ads/fetch-allowance";
import { percentChange } from "@/lib/analytics";
import { formatNumber, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { ADS_RANGE_KEYS, ADS_RANGE_LABELS, type StoreRange } from "@/lib/stores/range";
import { errorMessage } from "@/lib/stores/shared";

const TITLE = "Google Ads";
const DESCRIPTION = "What our Google ads (Search, YouTube, App and more) spent and did, as Google reports it.";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** a ÷ b, or null when b is 0. */
const ratio = (a: number, b: number) => (b ? a / b : null);
const pct = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(2)}%`);
const change = (now: number | null, before: number | null) => (now !== null && before ? percentChange(now, before) : undefined);
/** Google splits conversions between clicks (data-driven attribution), so they can have decimals. */
const conv = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const titleCase = (value: string) => value.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function GoogleAdsDashboardSkeleton() {
  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <div className="space-y-4">
        <Skeleton className="h-9 rounded-lg" />
        {Array.from({ length: 3 }, (_, row) => (
          <div key={row} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        ))}
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </>
  );
}

export async function GoogleAdsDashboard({ range, report }: { range: StoreRange; report?: GoogleAdsReportKey }) {
  await connection();
  const missing = googleAdsMissingEnv();
  if (missing.length) return <SetupNeeded missing={missing} />;

  let loaded: Awaited<ReturnType<typeof loadGoogleAds>>;
  // Fetch now syncs Meta and Google together, so both show the same moment.
  const allowance = await allAdsFetchAllowance();
  try {
    loaded = await loadGoogleAds(range);
  } catch (e) {
    return <SetupNeeded error={errorMessage(e)} />;
  }
  // Only Google's own numbers here. Store installs and cost per install from our own data are on the
  // Overview tab, where both platforms are added together.
  const { account, totals, prev, daily, campaigns, networks, cities, assetGroups } = loaded.data;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: account.currency, maximumFractionDigits: 2 });
  const fmtMoney = (n: number | null) => (n === null ? "—" : money.format(n));
  // App campaigns are the install campaigns; the rest (Performance Max, Search...) buys clicks.
  const appCampaigns = campaigns.filter((c) => c.channel === APP_CHANNEL);
  const clickCampaigns = campaigns.filter((c) => c.channel !== APP_CHANNEL);
  const add = (list: typeof campaigns) => ({
    cost: list.reduce((s, c) => s + c.cost, 0),
    clicks: list.reduce((s, c) => s + c.clicks, 0),
    impressions: list.reduce((s, c) => s + c.impressions, 0),
    installs: list.reduce((s, c) => s + c.installs, 0),
  });
  const app = add(appCampaigns);
  const click = add(clickCampaigns);
  const share = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
  const clickNames = campaigns
    .filter((c) => c.channel !== APP_CHANNEL && c.cost > 0)
    .map((c) => `“${c.name}”`)
    .join(", ");

  return (
    <div className="space-y-6">
      <PageHeader
        title={TITLE}
        description={
          <>
            {account.name} · {account.currency} · Updated {timeAgo(loaded.fetchedAt)}
          </>
        }
      >
        {account.status !== "ENABLED" && <Badge variant="destructive">{CUSTOMER_STATUS[account.status] ?? titleCase(account.status)}</Badge>}
        <FetchNowButton platform="allAds" {...allowance} />
      </PageHeader>

      <StaleNotice error={loaded.error} fetchedAt={loaded.fetchedAt} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {shortDate(range.from)} – {shortDate(range.to)}
          <span className="ml-2 text-sm font-normal text-muted-foreground">{range.days} days</span>
        </h2>
        <StoreRangeFilter
          range={range}
          basePath={routes.ads}
          params={report ? { platform: "google", report } : { platform: "google" }}
          keys={ADS_RANGE_KEYS}
          labels={ADS_RANGE_LABELS}
        />
      </div>

      {/* <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
        Everything on this page is Google’s own numbers, in India time, read from Google Ads each time Meta Ads syncs (daily, or Fetch now), so both show the same moment. App installs are the
        installs of our app as Google Ads shows them in its Installs column (Google can split one install between ads, so it may show decimals).
        Meta and Google together are on the Overview tab.
      </p> */}

      <Section title="All campaigns" cols={5}>
        <MoneyCard icon={<WalletIcon />} accent="ios" label="Amount spent" now={totals.cost} before={prev.cost} format={fmtMoney} />
        <CountCard icon={<EyeIcon />} accent="android" label="Impressions" name="impressions" totals={totals} prev={prev} hint="Times the ads were shown" />
        <CountCard icon={<MousePointerClickIcon />} accent="others" label="Clicks" name="clicks" totals={totals} prev={prev} hint="Clicks on the ads, as Google counts them" />
        <StatCard
          icon={<PercentIcon />}
          label="CTR"
          value={pct(ratio(totals.clicks, totals.impressions))}
          change={change(ratio(totals.clicks, totals.impressions), ratio(prev.clicks, prev.impressions))}
          hint="Clicks ÷ impressions"
        />
        <StatCard
          icon={<MousePointerClickIcon />}
          label="Average cost per click"
          invert
          value={fmtMoney(ratio(totals.cost, totals.clicks))}
          change={change(ratio(totals.cost, totals.clicks), ratio(prev.cost, prev.clicks))}
          hint="Spend ÷ clicks"
        />
      </Section>

      <Section title="Install campaigns">
        <StatCard
          icon={<WalletIcon />}
          accent="ios"
          label="Spend"
          value={fmtMoney(app.cost)}
          hint={`${share(ratio(app.cost, totals.cost))} of all spend · App campaigns`}
        />
        <StatCard
          icon={<DownloadIcon />}
          accent="android"
          label="Installs"
          value={conv.format(app.installs)}
          hint="As in the Installs column of Google Ads"
        />
        <StatCard
          icon={<WalletIcon />}
          accent="signups"
          label="Cost per install"
          invert
          value={fmtMoney(ratio(app.cost, app.installs))}
          hint={`${money.format(app.cost)} ÷ ${conv.format(app.installs)}`}
        />
        <StatCard
          icon={<MousePointerClickIcon />}
          accent="others"
          label="Clicks"
          value={formatNumber(app.clicks)}
          hint={`${fmtMoney(ratio(app.cost, app.clicks))} CPC · ${pct(ratio(app.clicks, app.impressions))} CTR`}
        />
      </Section>

      {click.cost > 0 && (
        <Section title="Clicks campaigns">
          <StatCard
            icon={<WalletIcon />}
            accent="ios"
            label="Spend"
            value={fmtMoney(click.cost)}
            hint={`${share(ratio(click.cost, totals.cost))} of all spend${clickNames ? ` · ${clickNames}` : ""}`}
          />
          <StatCard
            icon={<MousePointerClickIcon />}
            accent="others"
            label="Clicks"
            value={formatNumber(click.clicks)}
            hint={`${formatNumber(click.impressions)} impressions`}
          />
          <StatCard
            icon={<WalletIcon />}
            accent="signups"
            label="Cost per click"
            invert
            value={fmtMoney(ratio(click.cost, click.clicks))}
            hint={`${money.format(click.cost)} ÷ ${formatNumber(click.clicks)}`}
          />
          <StatCard
            icon={<PercentIcon />}
            label="CTR"
            value={pct(ratio(click.clicks, click.impressions))}
            hint="Clicks ÷ impressions"
          />
        </Section>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Spend and installs</CardTitle>
          <CardDescription>Spend per day, and the app installs Google credits to that day’s ads</CardDescription>
        </CardHeader>
        <CardContent>
          {totals.cost > 0 ? (
            <SpendChart
              data={daily.map((d) => ({ date: d.date, spend: d.cost, installs: d.installs }))}
              currency={account.currency}
              lines={[{ key: "installs", label: "App installs (Google’s count)" }]}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No spend in these dates</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Day by day</CardTitle>
          <CardDescription>Newest first, as Google reports each day.</CardDescription>
        </CardHeader>
        <CardContent className="max-h-[28rem] overflow-y-auto px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Day</TableHead>
                <TableHead className="text-right">Spent</TableHead>
                <TableHead className="text-right">Impressions</TableHead>
                <TableHead className="text-right">Clicks</TableHead>
                <TableHead className="text-right">CTR</TableHead>
                <TableHead className="pr-6 text-right">App installs</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...daily].reverse().map((d) => (
                <TableRow key={d.date}>
                  <TableCell className="pl-6">{shortDate(d.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money.format(d.cost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(d.impressions)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(d.clicks)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(ratio(d.clicks, d.impressions))}</TableCell>
                  <TableCell className="pr-6 text-right tabular-nums">{conv.format(d.installs)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <GoogleReports range={range} report={report} money={money} data={{ campaigns, networks, cities, assetGroups }} totalCost={totals.cost} />
    </div>
  );
}

/** The extra reports, one at a time, picked with ?report= like the Meta page's. */
export const GOOGLE_REPORTS = {
  campaigns: "Campaigns",
  networks: "Where the ads ran",
  cities: "Cities",
  assets: "Asset groups",
} as const;

export type GoogleAdsReportKey = keyof typeof GOOGLE_REPORTS;

export function parseGoogleAdsReport(value: string | string[] | undefined): GoogleAdsReportKey | undefined {
  if (typeof value === "string" && Object.hasOwn(GOOGLE_REPORTS, value)) return value as GoogleAdsReportKey;
}

const REPORT_NOTES: Record<GoogleAdsReportKey, string> = {
  campaigns: "Campaigns that ran in these dates, most spent first.",
  networks: "Spend and installs by Google network, most spent first.",
  cities: "Where the people who saw the ads were, as Google matched them. Most spent first.",
  assets: "Each group of ad creatives (images, videos, headlines) in Performance Max, most spent first.",
};

function GoogleReports({
  range,
  report,
  money,
  data,
  totalCost,
}: {
  range: StoreRange;
  report?: GoogleAdsReportKey;
  money: Intl.NumberFormat;
  data: Pick<GoogleAdsReport, "campaigns" | "networks" | "cities" | "assetGroups">;
  totalCost: number;
}) {
  const query = new URLSearchParams({ platform: "google" });
  if (range.key === "custom") {
    query.set("from", range.from);
    query.set("to", range.to);
  } else {
    query.set("range", range.key);
  }
  return (
    <Card id="google-reports">
      <CardHeader>
        <CardTitle>More Google reports</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <nav aria-label="Google reports" className="flex flex-wrap gap-2">
          {(Object.entries(GOOGLE_REPORTS) as [GoogleAdsReportKey, string][]).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={key === report ? "secondary" : "outline"}
              nativeButton={false}
              aria-current={key === report ? "page" : undefined}
              render={<Link href={`${routes.ads}?${query}&report=${key}`} prefetch={false} scroll={false} />}
            >
              {label}
            </Button>
          ))}
        </nav>
        {report && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{REPORT_NOTES[report]}</p>
            <div className="max-h-[28rem] overflow-y-auto rounded-lg border">
              {report === "campaigns" ? (
                <CampaignsTable campaigns={data.campaigns} money={money} />
              ) : (
                <BreakdownTable
                  nameLabel={report === "networks" ? "Network" : report === "cities" ? "City" : "Asset group"}
                  rows={report === "networks" ? data.networks : report === "cities" ? data.cities : data.assetGroups}
                  totalCost={totalCost}
                  money={money}
                />
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CampaignsTable({ campaigns, money }: { campaigns: GoogleAdsReport["campaigns"]; money: Intl.NumberFormat }) {
  if (!campaigns.length) return <p className="py-10 text-center text-sm text-muted-foreground">No campaigns ran in these dates</p>;
  const fmtMoney = (n: number | null) => (n === null ? "—" : money.format(n));
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-6">Campaign</TableHead>
          <TableHead>Type</TableHead>
          <TableHead className="text-right">Spent</TableHead>
          <TableHead className="text-right">Impressions</TableHead>
          <TableHead className="text-right">Clicks</TableHead>
          <TableHead className="text-right">CTR</TableHead>
          <TableHead className="pr-6 text-right">Avg. CPC</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {campaigns.map((c) => (
          <TableRow key={c.id}>
            <TableCell className="max-w-72 pl-6">
              <div className="flex items-center gap-2">
                <span className="truncate font-medium" title={c.name}>
                  {c.name}
                </span>
                {c.status && c.status !== "ENABLED" && (
                  <Badge variant="outline" className="shrink-0">
                    {titleCase(c.status)}
                  </Badge>
                )}
              </div>
            </TableCell>
            <TableCell className="text-muted-foreground">{CHANNEL_LABELS[c.channel] ?? titleCase(c.channel || "—")}</TableCell>
            <TableCell className="text-right tabular-nums">{money.format(c.cost)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(c.impressions)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(c.clicks)}</TableCell>
            <TableCell className="text-right tabular-nums">{pct(ratio(c.clicks, c.impressions))}</TableCell>
            <TableCell className="pr-6 text-right tabular-nums">{fmtMoney(ratio(c.cost, c.clicks))}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** One breakdown (network, city, asset group) of Google's numbers. */
function BreakdownTable({
  nameLabel,
  rows,
  totalCost,
  money,
}: {
  nameLabel: string;
  rows: GoogleBreakdown[];
  totalCost: number;
  money: Intl.NumberFormat;
}) {
  if (!rows.length) return <p className="py-10 text-center text-sm text-muted-foreground">No data for these dates</p>;
  const fmtMoney = (n: number | null) => (n === null ? "—" : money.format(n));
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-6">{nameLabel}</TableHead>
          <TableHead className="text-right">Spent</TableHead>
          <TableHead className="text-right">Share</TableHead>
          <TableHead className="text-right">Impressions</TableHead>
          <TableHead className="text-right">Clicks</TableHead>
          <TableHead className="text-right">CTR</TableHead>
          <TableHead className="text-right">App installs</TableHead>
          <TableHead className="pr-6 text-right">Cost per install</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key || r.name}>
            <TableCell className="max-w-72 pl-6">
              <div className="flex items-center gap-2">
                <span className="truncate font-medium" title={r.name}>
                  {r.name}
                </span>
                {r.status && r.status !== "ENABLED" && (
                  <Badge variant="outline" className="shrink-0">
                    {titleCase(r.status)}
                  </Badge>
                )}
              </div>
            </TableCell>
            <TableCell className="text-right tabular-nums">{money.format(r.cost)}</TableCell>
            <TableCell className="text-right tabular-nums">{pct(ratio(r.cost, totalCost))}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(r.impressions)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(r.clicks)}</TableCell>
            <TableCell className="text-right tabular-nums">{pct(ratio(r.clicks, r.impressions))}</TableCell>
            <TableCell className="text-right tabular-nums">{conv.format(r.installs)}</TableCell>
            <TableCell className="pr-6 text-right tabular-nums">{fmtMoney(ratio(r.cost, r.installs))}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Section({ title, cols = 4, children }: { title?: string; cols?: 4 | 5; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      {title && <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>}
      <div className={`grid gap-4 [&_[data-slot=card]]:bg-muted dark:[&_[data-slot=card]]:bg-card sm:grid-cols-2 ${cols === 5 ? "lg:grid-cols-3 xl:grid-cols-5" : "lg:grid-cols-4"}`}>{children}</div>
    </section>
  );
}

type Accent = "primary" | "android" | "ios" | "others" | "signups";

function CountCard({
  name,
  totals,
  prev,
  ...props
}: {
  name: keyof GoogleTotals;
  totals: GoogleTotals;
  prev: GoogleTotals;
  icon: React.ReactNode;
  accent?: Accent;
  label: string;
  hint?: string;
}) {
  return <StatCard {...props} value={formatNumber(totals[name])} change={change(totals[name], prev[name])} />;
}

function MoneyCard({
  now,
  before,
  format,
  split,
  ...props
}: {
  now: number;
  before: number;
  format: (n: number) => string;
  icon: React.ReactNode;
  accent?: Accent;
  label: string;
  /** Shown before the previous period, e.g. how the spend splits. */
  split?: string;
}) {
  const earlier = `${format(before)} the period before`;
  return <StatCard {...props} value={format(now)} change={change(now, before)} hint={split ? `${split} · ${earlier}` : earlier} />;
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{children}</code>
);

function SetupNeeded({ missing, error }: { missing?: string[]; error?: string }) {
  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <Card>
        <CardHeader>
          <CardTitle>{error ? "Couldn’t read the Google Ads account" : "Connect Google Ads"}</CardTitle>
          <CardDescription>
            {error ??
              "Read-only access to the ad account. Uses the same Google Cloud project and OAuth client as the YouTube page. Developer tokens are no longer needed."}
          </CardDescription>
          <CardAction>
            <Badge variant="outline">Not connected</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
            <li>
              console.cloud.google.com → the project with the YouTube OAuth client → APIs &amp; Services → Library → enable
              “Google Ads API”.
            </li>
            <li>
              Google Ads API → Overview (console.cloud.google.com/google/ads-apis/overview) → Upgrade access level → apply for
              “Explorer”. Usually approved on its own; without it Google only answers for test accounts. A project on the
              Cloud free trial is turned down: upgrade its billing account first.
            </li>
            <li>
              Google Auth Platform → Data access → Add or remove scopes → add <Code>{GOOGLE_ADS_SCOPE}</Code>. Then Audience →
              make sure it’s “In production” (Publish app), not “Testing”. In Testing, the token below stops working after 7
              days.
            </li>
            <li>
              Google Auth Platform → Clients → the OAuth client (Web application) → add the redirect URI{" "}
              <Code>https://developers.google.com/oauthplayground</Code>.
            </li>
            <li>
              Open developers.google.com/oauthplayground → gear icon → “Use your own OAuth credentials” → paste the client ID
              and secret. In step 1 type the scope <Code>{GOOGLE_ADS_SCOPE}</Code>, Authorize, and sign in with a Google login
              that can see the ad account (Google asks it to use a passkey; on “Google hasn’t verified this app” click Advanced →
              Go to …). Step 2 → “Exchange authorization code for tokens” → copy the refresh token.
            </li>
            <li>
              In Google Ads, copy the ad account’s ID (top right, like 123-456-7890). If that login reaches it through a manager
              account, also copy the manager account’s ID.
            </li>
          </ol>
          <p className="text-muted-foreground">
            Then set <Code>GOOGLE_ADS_REFRESH_TOKEN</Code> and <Code>GOOGLE_ADS_CUSTOMER_ID</Code> (and{" "}
            <Code>GOOGLE_ADS_LOGIN_CUSTOMER_ID</Code> for a manager account) in .env and in Vercel, and restart the server.{" "}
            <Code>GOOGLE_OAUTH_CLIENT_ID</Code> and <Code>GOOGLE_OAUTH_CLIENT_SECRET</Code> are the ones already used for YouTube.
          </p>
          {missing && missing.length > 0 && <p className="text-xs text-muted-foreground">Still empty: {missing.join(", ")}</p>}
        </CardContent>
      </Card>
    </>
  );
}

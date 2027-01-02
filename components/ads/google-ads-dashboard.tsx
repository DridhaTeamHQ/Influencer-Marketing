import { Suspense } from "react";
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
import { BestGoogleCreatives } from "@/components/ads/best-ads";
import { CampaignRow } from "@/components/ads/campaign-row";
import { GoogleAdRow } from "@/components/ads/campaigns-card";
import { GroupRow } from "@/components/ads/group-row";
import { CampaignFilter } from "@/components/ads/campaign-filter";
import { CampaignKindTabs, type CampaignKind } from "@/components/ads/campaign-kind-tabs";
import { CampaignStateBadge, stateSummary } from "@/components/ads/campaign-state-badge";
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
  loadGoogleAppAds,
  type GoogleAppAd,
  type GoogleGroup,
  type GoogleAdsReport,
  type GoogleBreakdown,
} from "@/lib/ads/google-ads";
import { googleGroupStateKey, loadCampaignStates, type CampaignState } from "@/lib/ads/campaign-status";
import { allAdsFetchAllowance } from "@/lib/ads/fetch-allowance";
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

export async function GoogleAdsDashboard({ range, report, view }: { range: StoreRange; report?: GoogleAdsReportKey; view: CampaignKind }) {
  await connection();
  const missing = googleAdsMissingEnv();
  if (missing.length) return <SetupNeeded missing={missing} />;

  let loaded: Awaited<ReturnType<typeof loadGoogleAds>>;
  // Fetch now syncs Meta and Google together, so both show the same moment.
  const allowance = await allAdsFetchAllowance();
  let ads: GoogleAppAd[] | null;
  let states: Record<string, CampaignState> | null;
  try {
    [loaded, { google: states }, ads] = await Promise.all([
      loadGoogleAds(range),
      loadCampaignStates(),
      view === "installs" ? loadGoogleAppAds(range).catch(() => null) : [],
    ]);
  } catch (e) {
    return <SetupNeeded error={errorMessage(e)} />;
  }
  // Only Google's own numbers here. App campaigns are the install campaigns; the rest (Performance
  // Max, Search...) buys clicks. Each tab shows one kind and never adds the other to it.
  const { account, daily, campaigns, networks, cities, assetGroups } = loaded.data;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: account.currency, maximumFractionDigits: 2 });
  const fmtMoney = (n: number | null) => (n === null ? "—" : money.format(n));
  // Google also lists campaigns that did nothing in these dates (paused ones), with zeros: not shown.
  const list = campaigns.filter(
    (c) => (c.channel === APP_CHANNEL) === (view === "installs") && Boolean(c.cost || c.impressions || c.clicks || c.installs),
  );
  const t = {
    cost: list.reduce((s, c) => s + c.cost, 0),
    clicks: list.reduce((s, c) => s + c.clicks, 0),
    impressions: list.reduce((s, c) => s + c.impressions, 0),
    installs: list.reduce((s, c) => s + c.installs, 0),
  };
  // Installs are the App campaigns' own: any Google credits to clicks campaigns stay out of them.
  const days = daily.map((d) => ({
    date: d.date,
    spend: view === "installs" ? d.appCost : Math.max(0, d.cost - d.appCost),
    installs: d.appCampaignInstalls,
  }));
  const strayInstalls = campaigns.filter((c) => c.channel !== APP_CHANNEL).reduce((s, c) => s + c.installs, 0);
  const first = days.findIndex((d) => d.spend || (view === "installs" && d.installs));
  const shownDays = first === -1 ? [] : days.slice(first);
  const kindName = view === "installs" ? "install" : "clicks";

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
          params={report ? { platform: "google", view, report } : { platform: "google", view }}
          keys={ADS_RANGE_KEYS}
          labels={ADS_RANGE_LABELS}
        />
      </div>

      <CampaignKindTabs platform="google" range={range} view={view} extra={report ? { report } : undefined} />

      {view === "clicks" && strayInstalls > 0 && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          Google credits {conv.format(strayInstalls)} installs to these clicks campaigns. They aren’t counted in the Install campaigns tab.
        </p>
      )}

      {view === "installs" ? (
        <>
          <Section title="Spend and installs" cols={3}>
            <StatCard icon={<WalletIcon />} accent="ios" label="Install spend" value={fmtMoney(t.cost)} hint="App campaigns" />
            <StatCard icon={<DownloadIcon />} accent="android" label="Installs" value={conv.format(t.installs)} hint="As in the Installs column of Google Ads" />
            <StatCard
              icon={<WalletIcon />}
              accent="signups"
              label="Cost per install"
              invert
              value={fmtMoney(ratio(t.cost, t.installs))}
              hint={`${money.format(t.cost)} ÷ ${conv.format(t.installs)}`}
            />
          </Section>
          <Section title="What the install ads did" cols={3}>
            <StatCard icon={<EyeIcon />} accent="android" label="Impressions" value={formatNumber(t.impressions)} hint="Times the install ads were shown" />
            <StatCard
              icon={<MousePointerClickIcon />}
              accent="others"
              label="Clicks"
              value={formatNumber(t.clicks)}
              hint={`${fmtMoney(ratio(t.cost, t.clicks))} per click`}
            />
            <StatCard icon={<PercentIcon />} label="CTR" value={pct(ratio(t.clicks, t.impressions))} hint="Clicks ÷ impressions" />
          </Section>
        </>
      ) : (
        <>
          <Section title="Spend and clicks" cols={3}>
            <StatCard
              icon={<WalletIcon />}
              accent="ios"
              label="Clicks spend"
              value={fmtMoney(t.cost)}
              hint={list.filter((c) => c.cost > 0).map((c) => `“${c.name}”`).join(", ") || "No clicks campaigns"}
            />
            <StatCard icon={<MousePointerClickIcon />} accent="others" label="Clicks" value={formatNumber(t.clicks)} hint="Clicks on the ads, as Google counts them" />
            <StatCard
              icon={<WalletIcon />}
              accent="signups"
              label="Cost per click"
              invert
              value={fmtMoney(ratio(t.cost, t.clicks))}
              hint={`${money.format(t.cost)} ÷ ${formatNumber(t.clicks)}`}
            />
          </Section>
          <Section title="What the clicks ads did" cols={3}>
            <StatCard icon={<EyeIcon />} accent="android" label="Impressions" value={formatNumber(t.impressions)} hint="Times the clicks ads were shown" />
            <StatCard icon={<PercentIcon />} label="CTR" value={pct(ratio(t.clicks, t.impressions))} hint="Clicks ÷ impressions" />
            <StatCard icon={<GaugeIcon />} label="CPM" invert value={fmtMoney(ratio(t.cost * 1000, t.impressions))} hint="Cost per 1,000 impressions" />
          </Section>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{view === "installs" ? "Install spend and installs" : "Clicks spend"}</CardTitle>
          <CardDescription>
            {view === "installs"
              ? "Spend per day on App campaigns, and the app installs Google credits to that day’s ads"
              : "Spend per day on clicks campaigns"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {t.cost > 0 ? (
            <SpendChart
              data={days.map((d) => ({ date: d.date, spend: d.spend, installs: d.installs }))}
              currency={account.currency}
              lines={view === "installs" ? [{ key: "installs", label: "App installs (Google’s count)" }] : []}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No {kindName} spend in these dates</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-baseline gap-x-2">
            {view === "installs" ? "Install campaigns" : "Clicks campaigns"}
            <span className="text-sm font-normal text-muted-foreground">{stateSummary(list.map((c) => states?.[c.id]))}</span>
          </CardTitle>
          <CardDescription>
            Campaigns with the highest spend appear first. Open a campaign to see its groups.
            {view === "installs" && (ads === null
              ? " Google ad details are temporarily unavailable."
              : " Open an ad group to see the ads and links to available videos and images.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <CampaignFilter states={list.map((c) => states?.[c.id]?.active)}>
            <CampaignsTable
              campaigns={list}
              groups={[...loaded.data.adGroups, ...assetGroups]}
              ads={ads ?? []}
              money={money}
              view={view}
              states={states}
            />
          </CampaignFilter>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Day by day</CardTitle>
          <CardDescription>Newest first, {view === "installs" ? "App campaigns" : "clicks campaigns"} only, as Google reports each day.</CardDescription>
        </CardHeader>
        <CardContent className="max-h-[28rem] overflow-y-auto px-0">
          {shownDays.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Day</TableHead>
                  <TableHead className={`text-right${view === "clicks" ? " pr-6" : ""}`}>Spent</TableHead>
                  {view === "installs" && (
                    <>
                      <TableHead className="text-right">App installs</TableHead>
                      <TableHead className="pr-6 text-right">Cost per install</TableHead>
                    </>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...shownDays].reverse().map((d) => (
                  <TableRow key={d.date}>
                    <TableCell className="pl-6">{shortDate(d.date)}</TableCell>
                    <TableCell className={`text-right tabular-nums${view === "clicks" ? " pr-6" : ""}`}>{money.format(d.spend)}</TableCell>
                    {view === "installs" && (
                      <>
                        <TableCell className="text-right tabular-nums">{conv.format(d.installs)}</TableCell>
                        <TableCell className="pr-6 text-right tabular-nums">{fmtMoney(ratio(d.spend, d.installs))}</TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No {kindName} spend in these dates</p>
          )}
        </CardContent>
      </Card>

      <GoogleReports range={range} report={report} view={view} money={money} data={{ networks, cities, assetGroups }} totalCost={loaded.data.totals.cost} />
    </div>
  );
}

/** The extra reports, one at a time, picked with ?report= like the Meta page's. They cover all campaigns. */
export const GOOGLE_REPORTS = {
  creatives: "Best videos and texts",
  networks: "Where the ads ran",
  cities: "Cities",
  assets: "Asset groups",
} as const;

export type GoogleAdsReportKey = keyof typeof GOOGLE_REPORTS;

export function parseGoogleAdsReport(value: string | string[] | undefined): GoogleAdsReportKey | undefined {
  if (typeof value === "string" && Object.hasOwn(GOOGLE_REPORTS, value)) return value as GoogleAdsReportKey;
}

const REPORT_NOTES: Record<GoogleAdsReportKey, string> = {
  creatives: "Every video, headline and description in the ads, the one with the most results first.",
  networks: "Spend and installs by Google network, most spent first.",
  cities: "Where the people who saw the ads were, as Google matched them. Most spent first.",
  assets: "Each group of ad creatives (images, videos, headlines) in Performance Max, most spent first.",
};

function GoogleReports({
  range,
  report = "creatives",
  view,
  money,
  data,
  totalCost,
}: {
  range: StoreRange;
  report?: GoogleAdsReportKey;
  view: CampaignKind;
  money: Intl.NumberFormat;
  data: Pick<GoogleAdsReport, "networks" | "cities" | "assetGroups">;
  totalCost: number;
}) {
  const query = new URLSearchParams({ platform: "google", view });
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
        {report !== "creatives" && <CardDescription>This covers all Google campaigns, install and clicks.</CardDescription>}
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
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">{REPORT_NOTES[report]}</p>
          {report === "creatives" ? (
            <Suspense key={`${view}:${range.from}:${range.to}`} fallback={<p role="status" className="text-sm text-muted-foreground">Loading the ads…</p>}>
              <BestGoogleCreatives range={range} view={view} money={money} />
            </Suspense>
          ) : (
            <div className="max-h-[28rem] overflow-y-auto rounded-lg border">
              <BreakdownTable
                nameLabel={report === "networks" ? "Network" : report === "cities" ? "City" : "Asset group"}
                rows={report === "networks" ? data.networks : report === "cities" ? data.cities : data.assetGroups}
                totalCost={totalCost}
                money={money}
              />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function CampaignsTable({
  groups,
  ads,
  campaigns,
  money,
  view,
  states,
}: {
  groups: GoogleGroup[];
  ads: GoogleAppAd[];
  campaigns: GoogleAdsReport["campaigns"];
  money: Intl.NumberFormat;
  view: CampaignKind;
  /** Live status by campaign ID; null when Google couldn't be asked. */
  states: Record<string, CampaignState> | null;
}) {
  if (!campaigns.length) {
    return <p className="py-10 text-center text-sm text-muted-foreground">No {view === "installs" ? "install" : "clicks"} campaigns ran in these dates</p>;
  }
  const byCampaign = Map.groupBy(groups, (g) => g.campaignId);
  const byGroup = Map.groupBy(ads, (ad) => ad.groupId);
  const fmtMoney = (n: number | null) => (n === null ? "—" : money.format(n));
  const metrics = (c: Pick<GoogleBreakdown, "cost" | "clicks" | "impressions" | "installs">) => (
    <>
      <TableCell className="text-right tabular-nums">{money.format(c.cost)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatNumber(c.impressions)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatNumber(c.clicks)}</TableCell>
      <TableCell className="text-right tabular-nums">{pct(ratio(c.clicks, c.impressions))}</TableCell>
      {view === "installs" ? (
        <>
          <TableCell className="text-right tabular-nums">{conv.format(c.installs)}</TableCell>
          <TableCell className="pr-6 text-right tabular-nums">{fmtMoney(ratio(c.cost, c.installs))}</TableCell>
        </>
      ) : (
        <TableCell className="pr-6 text-right tabular-nums">{fmtMoney(ratio(c.cost, c.clicks))}</TableCell>
      )}
    </>
  );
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
          {view === "installs" ? (
            <>
              <TableHead className="text-right">Installs</TableHead>
              <TableHead className="pr-6 text-right">CPI</TableHead>
            </>
          ) : (
            <TableHead className="pr-6 text-right">Avg. CPC</TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {campaigns.map((c) => {
          const children = byCampaign.get(c.id) ?? [];
          return (
            <CampaignRow
              key={c.id}
              name={c.name}
              active={states?.[c.id]?.active}
              groupCount={children.length}
              groupKind={children[0]?.kind === "assetGroup" ? "asset group" : "ad group"}
              badge={<CampaignStateBadge state={states?.[c.id]} />}
              cells={
                <>
                  <TableCell className="text-muted-foreground">{CHANNEL_LABELS[c.channel] ?? titleCase(c.channel || "—")}</TableCell>
                  {metrics(c)}
                </>
              }
            >
              {children.map((g) => {
                const key = googleGroupStateKey(g.kind, g.key);
                const groupAds = g.kind === "adGroup" ? byGroup.get(g.key) ?? [] : [];
                return (
                  <GroupRow
                    key={key}
                    kind={g.kind === "adGroup" ? "Ad group" : "Asset group"}
                    name={g.name}
                    adCount={groupAds.length}
                    badge={<CampaignStateBadge state={states?.[key]} />}
                    cells={<><TableCell />{metrics(g)}</>}
                  >
                    {groupAds.map((ad) => <GoogleAdRow key={ad.id} ad={ad} />)}
                  </GroupRow>
                );
              })}
            </CampaignRow>
          );
        })}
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

function Section({ title, cols = 4, children }: { title?: string; cols?: 3 | 4 | 5; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      {title && <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>}
      <div className={`grid gap-4 [&_[data-slot=card]]:bg-muted dark:[&_[data-slot=card]]:bg-card sm:grid-cols-2 ${cols === 5 ? "lg:grid-cols-3 xl:grid-cols-5" : cols === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>{children}</div>
    </section>
  );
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

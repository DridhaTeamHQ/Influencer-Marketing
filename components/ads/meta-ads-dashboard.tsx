import { connection } from "next/server";
import { MetaAdsConsoleError } from "@/components/ads/meta-ads-console-error";
import {
  DownloadIcon,
  EyeIcon,
  GaugeIcon,
  MousePointerClickIcon,
  PercentIcon,
  WalletIcon,
} from "lucide-react";
import { CampaignKindTabs, type CampaignKind } from "@/components/ads/campaign-kind-tabs";
import { CampaignFilter } from "@/components/ads/campaign-filter";
import { CampaignRow } from "@/components/ads/campaign-row";
import { CampaignStateBadge, stateSummary } from "@/components/ads/campaign-state-badge";
import { AdRow, GroupRow } from "@/components/ads/group-row";
import { MetaAdsReports } from "@/components/ads/meta-ads-reports";
import { SpendChart } from "@/components/ads/spend-chart";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { FetchNowButton } from "@/components/social/fetch-now-button";
import { allAdsFetchAllowance } from "@/lib/ads/fetch-allowance";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ACCOUNT_STATUS,
  loadMetaAds,
  type MetaAdsReportKey,
} from "@/lib/ads/meta-ads";
import { loadAdsByAdSet } from "@/lib/ads/best-ads";
import { loadCampaignStates, type CampaignState } from "@/lib/ads/campaign-status";
import { loadMetaAdSets, loadMetaCampaignInstalls, loadMetaInstallDays, loadMetaInstallSpend } from "@/lib/ads/overview";
import { metaAdsMissingEnv } from "@/lib/ads/meta-ads-sync";
import { formatNumber, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { ADS_RANGE_KEYS, ADS_RANGE_LABELS, type StoreRange } from "@/lib/stores/range";
import { errorMessage } from "@/lib/stores/shared";

const TITLE = "Meta Ads";
const DESCRIPTION =
  "What our Facebook and Instagram ads spent and did, as Meta reports it.";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** a ÷ b, or null when b is 0. */
const ratio = (a: number | null | undefined, b: number | null | undefined) =>
  a != null && b ? a / b : null;
const pct = (r: number | null) =>
  r === null ? "—" : `${(r * 100).toFixed(2)}%`;

export function MetaAdsDashboardSkeleton() {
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

export async function MetaAdsDashboard({
  range,
  report,
  view,
}: {
  range: StoreRange;
  report?: MetaAdsReportKey;
  view: CampaignKind;
}) {
  await connection();
  const missing = metaAdsMissingEnv();
  if (missing.length) return <SetupNeeded missing={missing} />;

  let loaded: Awaited<ReturnType<typeof loadMetaAds>>;
  try {
    loaded = await loadMetaAds(range);
  } catch (e) {
    return <SetupNeeded error={errorMessage(e)} />;
  }
  const { allowance } = loaded;
  // Fetch now syncs Meta and Google together, so both show the same moment.
  const syncAllowance = await allAdsFetchAllowance();
  const rangeParams: Record<string, string> = report
    ? { platform: "meta", report }
    : { platform: "meta" };
  if (!loaded.data || !loaded.fetchedAt) {
    return (
      <div className="space-y-4">
        <PageHeader title={TITLE} description={DESCRIPTION}>
          <FetchNowButton platform="allAds" {...syncAllowance} />
        </PageHeader>
        <StoreRangeFilter
          range={range}
          basePath={routes.ads}
          params={rangeParams}
          keys={ADS_RANGE_KEYS}
          labels={ADS_RANGE_LABELS}
        />
        <Card>
          <CardHeader>
            <CardTitle>
              {loaded.coverage
                ? "No saved Meta Ads data for these dates"
                : "Meta Ads is waiting for its first sync"}
            </CardTitle>
            <CardDescription>
              {loaded.error ??
                allowance.blocked ??
                (loaded.coverage
                  ? `Choose dates between ${shortDate(loaded.coverage.from)} and ${shortDate(loaded.coverage.to)}.`
                  : "Fetch now loads all reports and saves them for future visits. Production also syncs daily.")}
            </CardDescription>
          </CardHeader>
        </Card>
        {loaded.error && (
          <MetaAdsConsoleError message={consoleMessage(loaded.error)} />
        )}
      </div>
    );
  }
  const { account, daily, campaigns } = loaded.data;
  const money = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: account.currency,
    maximumFractionDigits: 2,
  });
  const fmtMoney = (n: number | null) => (n === null ? "—" : money.format(n));

  // Only Meta's own numbers here. App-install campaigns vs the rest (Traffic...), by campaign
  // objective; each tab shows one kind and never adds the other to it.
  const [metaInstallDays, installSpend, campaignInstalls, adSets, states, adsByAdSet] = await Promise.all([
    loadMetaInstallDays(range).catch(() => null),
    loadMetaInstallSpend(range).catch(() => null),
    loadMetaCampaignInstalls(range).catch(() => null),
    loadMetaAdSets(range).catch(() => null),
    // Active or paused right now, as Meta says.
    loadCampaignStates().then((s) => s.meta, () => null),
    loadAdsByAdSet(range),
  ]);
  const clickIds = new Set(installSpend?.clickIds ?? []);
  const list = campaigns.filter((c) => clickIds.has(c.id) === (view === "clicks") && Boolean(c.spend || c.impressions || c.linkClicks));
  const t = {
    spend: list.reduce((s, c) => s + c.spend, 0),
    impressions: list.reduce((s, c) => s + c.impressions, 0),
    clicks: list.reduce((s, c) => s + c.linkClicks, 0),
  };
  const installsByCampaign = new Map(campaignInstalls ?? []);
  const installsByDay = new Map(metaInstallDays ?? []);
  const installSpendByDay = new Map(installSpend?.days ?? []);
  const appInstalls = metaInstallDays ? metaInstallDays.reduce((s, [, n]) => s + n, 0) : null;
  const installSpendTotal = installSpend ? installSpend.days.reduce((s, [, n]) => s + n, 0) : null;
  // Cost per install looks only at days with both install spend and Meta's install count, like the
  // Overview. Without campaign types every campaign counts as an install campaign.
  const matched = installSpend ? daily.filter((d) => installSpendByDay.has(d.date) && installsByDay.has(d.date)) : [];
  const cpi = installSpend
    ? {
        spend: matched.reduce((s, d) => s + (installSpendByDay.get(d.date) ?? 0), 0),
        installs: matched.reduce((s, d) => s + (installsByDay.get(d.date) ?? 0), 0),
      }
    : { spend: t.spend, installs: appInstalls ?? 0 };
  // Installs Meta credits to clicks campaigns (none so far). Its daily count is for the whole account,
  // so they can't be left out of the install numbers: say so instead.
  const strayInstalls = campaigns.filter((c) => clickIds.has(c.id)).reduce((s, c) => s + (installsByCampaign.get(c.id) ?? 0), 0);

  const days = daily.map((d) => {
    const inst = installSpendByDay.get(d.date) ?? null;
    return {
      date: d.date,
      spend: inst === null ? null : view === "installs" ? inst : Math.max(0, d.spend - inst),
      installs: installsByDay.get(d.date) ?? null,
    };
  });
  const first = days.findIndex((d) => d.spend || (view === "installs" && d.installs));
  const shownDays = first === -1 ? [] : days.slice(first);
  const kindName = view === "installs" ? "install" : "clicks";

  return (
    <div className="space-y-6">
      <PageHeader
        title={TITLE}
        description={
          <>
            {account.name} · {account.currency} · Updated{" "}
            {timeAgo(loaded.fetchedAt)}
          </>
        }
      >
        {account.status !== 1 && (
          <Badge variant="destructive">
            {ACCOUNT_STATUS[account.status] ?? `Status ${account.status}`}
          </Badge>
        )}
        <FetchNowButton platform="allAds" {...syncAllowance} />
      </PageHeader>

      {(loaded.error || allowance.blocked) && (
        <p
          role="status"
          className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400"
        >
          {loaded.error
            ? `Showing saved Meta Ads data. ${loaded.error}`
            : allowance.blocked}
        </p>
      )}
      {loaded.error && (
        <MetaAdsConsoleError message={consoleMessage(loaded.error)} />
      )}
      {loaded.partial && loaded.coverage && (
        <p
          role="status"
          className="rounded-lg bg-muted p-3 text-sm text-muted-foreground"
        >
          Totals use saved dates only. Meta Ads coverage is{" "}
          {shortDate(loaded.coverage.from)} to {shortDate(loaded.coverage.to)}.
        </p>
      )}
      {!installSpend && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          Couldn’t read the campaign types yet, so every campaign shows under Install campaigns.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {shortDate(range.from)} – {shortDate(range.to)}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {range.days} days
          </span>
        </h2>
        <StoreRangeFilter
          range={range}
          basePath={routes.ads}
          params={{ ...rangeParams, view }}
          keys={ADS_RANGE_KEYS}
          labels={ADS_RANGE_LABELS}
        />
      </div>

      <CampaignKindTabs platform="meta" range={range} view={view} extra={report ? { report } : undefined} />

      {strayInstalls > 0 && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          {view === "installs"
            ? `The install count includes ${formatNumber(strayInstalls)} installs Meta credits to clicks campaigns: Meta gives installs per day only for the whole account.`
            : `Meta credits ${formatNumber(strayInstalls)} installs to these clicks campaigns. Its daily install count can’t leave them out, so they’re also in the Install campaigns tab.`}
        </p>
      )}

      {view === "installs" ? (
        <>
          <Section title="Spend and installs">
            <StatCard
              icon={<WalletIcon />}
              accent="ios"
              label="Install spend"
              value={fmtMoney(installSpendTotal ?? t.spend)}
              hint="App-install campaigns"
            />
            <StatCard
              icon={<DownloadIcon />}
              accent="android"
              label="Installs"
              value={appInstalls === null ? "—" : formatNumber(appInstalls)}
              hint={appInstalls === null ? "Meta’s install count couldn’t be read" : "App installs, as Meta counts them"}
            />
            <StatCard
              icon={<WalletIcon />}
              accent="signups"
              label="Cost per install"
              invert
              value={fmtMoney(ratio(cpi.spend, cpi.installs))}
              hint={cpi.installs ? `${money.format(cpi.spend)} ÷ ${formatNumber(cpi.installs)}` : "No installs yet"}
            />
          </Section>
          <Section title="What the install ads did">
            <StatCard icon={<EyeIcon />} accent="android" label="Impressions" value={formatNumber(t.impressions)} hint="Times the install ads were shown" />
            <StatCard
              icon={<MousePointerClickIcon />}
              accent="others"
              label="Link clicks"
              value={formatNumber(t.clicks)}
              hint={`${fmtMoney(ratio(t.spend, t.clicks))} per link click`}
            />
            <StatCard icon={<PercentIcon />} label="CTR (link)" value={pct(ratio(t.clicks, t.impressions))} hint="Link clicks ÷ impressions" />
          </Section>
        </>
      ) : (
        <>
          <Section title="Spend and clicks">
            <StatCard
              icon={<WalletIcon />}
              accent="ios"
              label="Clicks spend"
              value={fmtMoney(t.spend)}
              hint={list.length ? list.map((c) => `“${c.name}”`).join(", ") : "No clicks campaigns"}
            />
            <StatCard
              icon={<MousePointerClickIcon />}
              accent="others"
              label="Link clicks"
              value={formatNumber(t.clicks)}
              hint="Clicks on the ad’s link, as Meta counts them"
            />
            <StatCard
              icon={<WalletIcon />}
              accent="signups"
              label="Cost per click"
              invert
              value={fmtMoney(ratio(t.spend, t.clicks))}
              hint={`${money.format(t.spend)} ÷ ${formatNumber(t.clicks)}`}
            />
          </Section>
          <Section title="What the clicks ads did">
            <StatCard icon={<EyeIcon />} accent="android" label="Impressions" value={formatNumber(t.impressions)} hint="Times the clicks ads were shown" />
            <StatCard icon={<PercentIcon />} label="CTR (link)" value={pct(ratio(t.clicks, t.impressions))} hint="Link clicks ÷ impressions" />
            <StatCard
              icon={<GaugeIcon />}
              label="CPM"
              invert
              value={fmtMoney(ratio(t.spend * 1000, t.impressions))}
              hint="Cost per 1,000 impressions"
            />
          </Section>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{view === "installs" ? "Install spend and app installs" : "Clicks spend"}</CardTitle>
          <CardDescription>
            {view === "installs"
              ? "Spend per day on install campaigns, and the app installs Meta counts for that day"
              : "Spend per day on clicks campaigns"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {days.some((d) => d.spend) ? (
            <SpendChart
              data={days.map((d) => ({ date: d.date, spend: d.spend ?? 0, installs: d.installs }))}
              currency={account.currency}
              lines={view === "installs" ? [{ key: "installs", label: "App installs (Meta’s count)" }] : []}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">
              No {kindName} spend in these dates
            </p>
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
            {loaded.campaignsPartial
              ? "Campaign coverage is incomplete for these dates. Showing available saved rows."
              : `${view === "installs" ? "Install" : "Clicks"} campaigns that ran in these dates, most spent first.${list.some((c) => adSets?.[c.id]) ? " Click a campaign to see its ad sets, and an ad set to see its ads." : ""}`}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {list.length ? (
            <CampaignFilter states={list.map((c) => states?.[c.id]?.active)}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Campaign</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Spent</TableHead>
                  <TableHead className="text-right">Impressions</TableHead>
                  <TableHead className="text-right">Reach</TableHead>
                  <TableHead className="text-right">Link clicks</TableHead>
                  <TableHead className="text-right">CTR</TableHead>
                  {view === "installs" ? (
                    <>
                      <TableHead className="text-right">Installs</TableHead>
                      <TableHead className="pr-6 text-right">CPI</TableHead>
                    </>
                  ) : (
                    <TableHead className="pr-6 text-right">Cost per click</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((c) => {
                  const groups = adSets?.[c.id] ?? [];
                  const inst = campaignInstalls ? (installsByCampaign.get(c.id) ?? 0) : null;
                  return (
                    <CampaignRow
                      key={c.id}
                      name={c.name}
                      active={states?.[c.id]?.active}
                      groupCount={groups.length}
                      cells={<MetricCells state={states?.[c.id]} row={c} installs={inst} view={view} fmtMoney={fmtMoney} />}
                    >
                      {groups.map((g) => (
                        <GroupRow
                          key={g.id}
                          kind="Ad set"
                          name={g.name}
                          adCount={adsByAdSet.get(g.id)?.length}
                          cells={<MetricCells state={states?.[g.id]} row={g} installs={g.installs} view={view} fmtMoney={fmtMoney} />}
                        >
                          {adsByAdSet.get(g.id)?.map((ad) => (
                            <AdRow
                              key={ad.id}
                              name={ad.name}
                              cells={<MetricCells state={states?.[ad.id]} row={ad} installs={ad.installs} view={view} fmtMoney={fmtMoney} />}
                            />
                          ))}
                        </GroupRow>
                      ))}
                    </CampaignRow>
                  );
                })}
              </TableBody>
            </Table>
            </CampaignFilter>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No {kindName} campaigns ran in these dates
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Day by day</CardTitle>
          <CardDescription>
            Newest first, {view === "installs" ? "install campaigns" : "clicks campaigns"} only, as Meta reports each day. “—” means the
            day isn’t saved yet.
          </CardDescription>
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
                    <TableCell className={`text-right tabular-nums${view === "clicks" ? " pr-6" : ""}`}>{fmtMoney(d.spend)}</TableCell>
                    {view === "installs" && (
                      <>
                        <TableCell className="text-right tabular-nums">{d.installs === null ? "—" : formatNumber(d.installs)}</TableCell>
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
      <MetaAdsReports
        range={range}
        report={report}
        view={view}
        currency={account.currency}
      />
    </div>
  );
}

/** The status and number cells of a campaign, ad set or ad row. */
function MetricCells({
  state,
  row,
  installs,
  view,
  fmtMoney,
}: {
  state: CampaignState | null | undefined;
  row: { spend: number; impressions: number; reach: number | null; linkClicks: number };
  installs: number | null;
  view: CampaignKind;
  fmtMoney: (n: number | null) => string;
}) {
  return (
    <>
      <TableCell>{state ? <CampaignStateBadge state={state} /> : "—"}</TableCell>
      <TableCell className="text-right tabular-nums">{fmtMoney(row.spend)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatNumber(row.impressions)}</TableCell>
      <TableCell className="text-right tabular-nums">{row.reach == null ? "—" : formatNumber(row.reach)}</TableCell>
      <TableCell className="text-right tabular-nums">{formatNumber(row.linkClicks)}</TableCell>
      <TableCell className="text-right tabular-nums">{pct(ratio(row.linkClicks, row.impressions))}</TableCell>
      {view === "installs" ? (
        <>
          <TableCell className="text-right tabular-nums">{installs === null ? "—" : formatNumber(installs)}</TableCell>
          <TableCell className="pr-6 text-right tabular-nums">{fmtMoney(ratio(row.spend, installs))}</TableCell>
        </>
      ) : (
        <TableCell className="pr-6 text-right tabular-nums">{fmtMoney(ratio(row.spend, row.linkClicks))}</TableCell>
      )}
    </>
  );
}

function Section({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      {title && (
        <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      )}
      <div className="grid gap-4 [&_[data-slot=card]]:bg-muted dark:[&_[data-slot=card]]:bg-card sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

const SETUP_STEPS = [
  "Open business.facebook.com → Business settings → Users → System users → Add. Any name, role “Employee”.",
  "With that system user selected: Assign assets → Ad accounts → your ad account → turn on “View performance” (Manage campaigns isn’t needed).",
  "Assign assets → Apps → your Meta app (the one used for the Facebook page) → View.",
  "Click “Generate new token”, pick that app, set expiry to “Never”, tick ads_read, and copy the token.",
  "Find the ad account ID: in Ads Manager, the number after “act=” in the address bar.",
];

function consoleMessage(error: string) {
  const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
  const message = token ? error.replaceAll(token, "[redacted]") : error;
  return message.replace(/https?:\/\/[^\s]+/gi, "[URL redacted]");
}

function SetupNeeded({
  missing,
  error,
}: {
  missing?: string[];
  error?: string;
}) {
  return (
    <>
      {error && <MetaAdsConsoleError message={consoleMessage(error)} />}
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <Card>
        <CardHeader>
          <CardTitle>
            {error ? "Couldn’t read the ad account" : "Connect Meta Ads"}
          </CardTitle>
          <CardDescription>
            {error ??
              "Read-only access to the ad account, once a day. It takes about 10 minutes in Meta Business settings."}
          </CardDescription>
          <CardAction>
            <Badge variant="outline">Not connected</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            {SETUP_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="text-muted-foreground">
            Then put the ad account ID in{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
              META_ADS_ACCOUNT_ID
            </code>{" "}
            and the token in{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
              META_ADS_ACCESS_TOKEN
            </code>
            , in .env and in Vercel, and restart the server.
          </p>
          {missing && missing.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Still empty: {missing.join(", ")}
            </p>
          )}
        </CardContent>
      </Card>
    </>
  );
}

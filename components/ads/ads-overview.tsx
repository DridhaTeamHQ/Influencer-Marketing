import { connection } from "next/server";
import {
  DownloadIcon,
  EyeIcon,
  InfoIcon,
  MousePointerClickIcon,
  PercentIcon,
  TicketIcon,
  TicketXIcon,
  UsersIcon,
  WalletIcon,
} from "lucide-react";
import { CampaignKindTabs, type CampaignKind } from "@/components/ads/campaign-kind-tabs";
import { CampaignFilter } from "@/components/ads/campaign-filter";
import { CampaignRow } from "@/components/ads/campaign-row";
import { AdRow, GroupRow } from "@/components/ads/group-row";
import { CampaignStateBadge, stateSummary } from "@/components/ads/campaign-state-badge";
import { SpendChart } from "@/components/ads/spend-chart";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { FetchNowButton } from "@/components/social/fetch-now-button";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { allAdsFetchAllowance } from "@/lib/ads/fetch-allowance";
import { CHANNEL_LABELS } from "@/lib/ads/google-ads";
import { loadAdsByAdSet } from "@/lib/ads/best-ads";
import { loadCampaignStates } from "@/lib/ads/campaign-status";
import { getAppInstallsByDay } from "@/lib/app-users/stats";
import { getAdsOverview, type AdsOverviewData, type OverviewCampaign, type PlatformKey, type PlatformSummary } from "@/lib/ads/overview";
import { formatNumber, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { ADS_RANGE_KEYS, ADS_RANGE_LABELS, type StoreRange } from "@/lib/stores/range";

const TITLE = "Ads overview";
const DESCRIPTION = "All our ads in one place: what Meta and Google spent, what the ads did, and the installs they brought.";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const titleCase = (value: string) => value.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const channelLabel = (channel: string) => CHANNEL_LABELS[channel] ?? titleCase(channel || "—");

/** a ÷ b, or null when either is missing or b is 0. */
const ratio = (a: number | null | undefined, b: number | null | undefined) => (a == null || !b ? null : a / b);
const pct = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(2)}%`);
/** A share of spend, rounded: cards stay short (the tables keep two decimals). */
const share = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const money = (n: number | null) => (n === null ? "—" : inr.format(n));
/** Google can split one install between ads, so its counts can have decimals. */
const count = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const installs = (n: number | null) => (n === null ? "—" : count.format(n));

export function AdsOverviewSkeleton() {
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

/** Spend on one kind of campaign for a platform's day: install campaigns, or everything else (clicks). */
const kindSpend = (day: { spend: number; installSpend: number | null } | undefined, view: CampaignKind) => {
  if (!day || day.installSpend === null) return null;
  return view === "installs" ? day.installSpend : Math.max(0, day.spend - day.installSpend);
};

export async function AdsOverview({ range, view }: { range: StoreRange; view: CampaignKind }) {
  await connection();
  const [o, allowance, appInstalls, states, metaAds] = await Promise.all([
    getAdsOverview(range, channelLabel, { withGroups: true }),
    allAdsFetchAllowance(),
    // New accounts in the app (App Users page), shown beside the ad platforms' install counts, never added to them.
    getAppInstallsByDay(range.from, range.to),
    loadCampaignStates(),
    loadAdsByAdSet(range),
  ]);
  /** The ads inside a group: only Meta's ad sets have them, Google mixes videos and texts itself. */
  const adsOf = (platform: PlatformKey, groupId: string) => (platform === "meta" ? (metaAds.get(groupId) ?? []) : []);
  const { included } = o;
  const notes = platformNotes(o.platforms, range);

  // Campaigns split by kind: install campaigns (Meta App-install, Google App) count installs; clicks
  // campaigns (Meta Traffic, Google Performance Max / Search) buy clicks to our tracked links.
  // The two are kept apart: nothing on this page adds one kind to the other. A campaign with nothing
  // in these dates (Google lists paused ones with zeros) isn't shown.
  const ran = (c: OverviewCampaign) => Boolean(c.spend || c.impressions || c.clicks || c.installs);
  const campaigns = o.campaigns.filter((c) => c.kind === view && ran(c));
  const kindNotes = strayInstallNotes(o.campaigns, view);

  // Each day's spend on this kind of campaign, per platform.
  const days = o.days.map((d) => {
    const meta = kindSpend(included.find((p) => p.key === "meta")?.days.get(d.date), view);
    const google = kindSpend(included.find((p) => p.key === "google")?.days.get(d.date), view);
    const parts = included.map((p) => (p.key === "meta" ? meta : google));
    return { ...d, meta, google, kindSpend: parts.some((x) => x === null) ? null : parts.reduce<number>((s, x) => s + (x ?? 0), 0) };
  });
  const active = (d: (typeof days)[number]) =>
    Boolean(d.kindSpend || d.meta || d.google || (view === "installs" && (d.installs || d.metaInstalls || d.googleInstalls)));
  const first = days.findIndex(active);
  const shownDays = first === -1 ? [] : days.slice(first);
  const metaOn = included.some((p) => p.key === "meta");
  const googleOn = included.some((p) => p.key === "google");

  return (
    <div className="space-y-6">
      <PageHeader title={TITLE} description={DESCRIPTION}>
        <FetchNowButton platform="allAds" {...allowance} />
      </PageHeader>

      {notes.length > 0 && (
        <div role="status" className="space-y-1 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {shortDate(range.from)} – {shortDate(range.to)}
          <span className="ml-2 text-sm font-normal text-muted-foreground">{range.days} days</span>
        </h2>
        <StoreRangeFilter range={range} basePath={routes.ads} params={{ platform: "overview", view }} keys={ADS_RANGE_KEYS} labels={ADS_RANGE_LABELS} />
      </div>

      <CampaignKindTabs platform="overview" range={range} view={view} />

      {kindNotes.length > 0 && (
        <div role="status" className="space-y-1 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          {kindNotes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      )}

      {view === "installs" ? <InstallStats o={o} campaigns={campaigns} /> : <ClickStats o={o} campaigns={campaigns} />}

      <Card>
        <CardHeader>
          <CardTitle>{view === "installs" ? "Install spend and installs" : "Clicks spend"}</CardTitle>
          <CardDescription>
            {view === "installs"
              ? "Spend per day on install campaigns by platform, and the installs each platform counts for that day."
              : "Spend per day on clicks campaigns by platform."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {days.some((d) => d.kindSpend || d.meta || d.google) ? (
            <SpendChart
              data={days.map((d) => ({
                date: d.date,
                spend: d.kindSpend ?? 0,
                meta: d.meta,
                google: d.google,
                metaInstalls: d.metaInstalls,
                googleInstalls: d.googleInstalls,
              }))}
              currency="INR"
              bars={included.map((p) => ({ key: p.key, label: `${p.label} spend` }))}
              lines={view === "installs" ? included.map((p) => ({ key: `${p.key}Installs`, label: `${p.label} installs` })) : []}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No spend in these dates</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-baseline gap-x-2">
            {view === "installs" ? "Install campaigns" : "Clicks campaigns"}
            <span className="text-sm font-normal text-muted-foreground">{stateSummary(campaigns.map((c) => c.state))}</span>
          </CardTitle>
          <CardDescription>
            {view === "installs"
              ? "Every install campaign that ran in these dates, most spent first. Installs are each platform’s own count; CPI is spend ÷ installs."
              : "Every clicks campaign that ran in these dates, most spent first. CPC is spend ÷ clicks."}
            {campaigns.some((c) => c.groups.length) ? " Click a campaign to see the groups inside it, and a Meta ad set to see its ads." : ""}
            {included.some((p) => p.campaignsPartial) ? " Meta’s campaign numbers don’t cover every day yet." : ""}
          </CardDescription>
          <CardAction className="space-y-0.5 text-right text-sm">
            {included.map((p) => (
              <p key={p.key} className="tabular-nums">
                <span className="text-muted-foreground">{p.label}:</span> {dataUpTo(p)}
              </p>
            ))}
          </CardAction>
        </CardHeader>
        <CardContent className="px-0">
          {campaigns.length ? (
            <CampaignFilter states={campaigns.map((c) => c.state?.active)}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Campaign</TableHead>
                  <TableHead>Platform</TableHead>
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
                    <TableHead className="pr-6 text-right">CPC</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((c) => (
                  <CampaignRow
                    key={`${c.platform}:${c.id}`}
                    name={c.name}
                    active={c.state?.active}
                    groupCount={c.groups.length}
                    groupKind={c.groups[0]?.kind}
                    badge={<CampaignStateBadge state={c.state} />}
                    cells={
                      <>
                        <TableCell className="text-muted-foreground">
                          {c.platform === "meta" ? "Meta" : "Google"}
                          {c.type ? ` · ${c.type}` : ""}
                        </TableCell>
                        <MetricCells row={c} view={view} />
                      </>
                    }
                  >
                    {c.groups.map((g) => (
                      <GroupRow
                        key={g.id}
                        kind={titleCase(g.kind)}
                        name={g.name}
                        adCount={adsOf(c.platform, g.id).length}
                        badge={<CampaignStateBadge state={g.state} />}
                        cells={
                          <>
                            <TableCell />
                            <MetricCells row={g} view={view} />
                          </>
                        }
                      >
                        {adsOf(c.platform, g.id).map((ad) => (
                          <AdRow
                            key={ad.id}
                            name={ad.name}
                            badge={<CampaignStateBadge state={states.meta?.[ad.id]} />}
                            cells={
                              <>
                                <TableCell />
                                <MetricCells row={{ ...ad, clicks: ad.linkClicks }} view={view} />
                              </>
                            }
                          />
                        ))}
                      </GroupRow>
                    ))}
                  </CampaignRow>
                ))}
              </TableBody>
            </Table>
            </CampaignFilter>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No {view === "installs" ? "install" : "clicks"} campaigns ran in these dates
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Day by day</CardTitle>
          <CardDescription>
            Newest first, from the first day with {view === "installs" ? "install spend or installs" : "clicks spend"}. “—” means that
            platform has no numbers for the day yet.
          </CardDescription>
        </CardHeader>
        <CardContent className="max-h-[32rem] overflow-y-auto px-0">
          {shownDays.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Day</TableHead>
                  {metaOn && <TableHead className="text-right">Meta spend</TableHead>}
                  {googleOn && <TableHead className="text-right">Google spend</TableHead>}
                  <TableHead className={`text-right${view === "clicks" ? " pr-6" : ""}`}>Total spend</TableHead>
                  {view === "installs" && (
                    <>
                      {metaOn && <TableHead className="text-right">Meta installs</TableHead>}
                      {googleOn && <TableHead className="text-right">Google installs</TableHead>}
                      <TableHead className="text-right">Total installs</TableHead>
                      <TableHead className="text-right">
                        <span className="inline-flex items-center gap-1">
                          App installs
                          <Tooltip>
                            <TooltipTrigger
                              render={<button type="button" aria-label="About app installs" className="text-muted-foreground hover:text-foreground" />}
                            >
                              <InfoIcon className="size-3.5" />
                            </TooltipTrigger>
                            <TooltipContent className="max-w-72 text-left">
                              New accounts in the app (from the DailyMattr admin API). Up to Dec 17, 2026: with an influencer’s
                              referral code + without one = all new accounts. From Dec 18, all new accounts only. Hover a split number
                              to see which it is.
                            </TooltipContent>
                          </Tooltip>
                        </span>
                      </TableHead>
                      <TableHead className="pr-6 text-right">Cost per install</TableHead>
                    </>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...shownDays].reverse().map((d) => (
                  <TableRow key={d.date}>
                    <TableCell className="pl-6 whitespace-nowrap">{shortDate(d.date)}</TableCell>
                    {metaOn && <Num value={money(d.meta)} muted={d.meta === null} />}
                    {googleOn && <Num value={money(d.google)} muted={d.google === null} />}
                    <Num value={money(d.kindSpend)} muted={d.kindSpend === null} last={view === "clicks"} />
                    {view === "installs" && (
                      <>
                        {metaOn && <Num value={installs(d.metaInstalls)} muted={d.metaInstalls === null} />}
                        {googleOn && <Num value={installs(d.googleInstalls)} muted={d.googleInstalls === null} />}
                        <Num value={installs(d.installs)} muted={d.installs === null} />
                        <AppInstallsCell date={d.date} day={appInstalls.get(d.date)} />
                        <Num value={money(ratio(d.installSpend, d.installs))} muted={d.installSpend === null || !d.installs} last />
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No {view === "installs" ? "install" : "clicks"} ad activity in these dates</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const short = (p: PlatformSummary) => (p.key === "meta" ? "Meta" : "Google");

/**
 * Installs a platform credits to clicks campaigns (none so far), said out loud rather than added in
 * silently. Google's are left out of the install numbers; Meta's daily count is for the whole account,
 * so it can't leave them out.
 */
function strayInstallNotes(campaigns: OverviewCampaign[], view: CampaignKind) {
  const stray = (key: PlatformKey) =>
    campaigns.filter((c) => c.platform === key && c.kind === "clicks").reduce((s, c) => s + (c.installs ?? 0), 0);
  const meta = stray("meta");
  const google = stray("google");
  const notes: string[] = [];
  if (meta) {
    notes.push(
      view === "installs"
        ? `Meta’s install count includes ${installs(meta)} installs it credits to clicks campaigns: Meta gives installs per day only for the whole account.`
        : `Meta credits ${installs(meta)} installs to these clicks campaigns. Its daily install count can’t leave them out, so they’re also in the Install campaigns tab.`,
    );
  }
  if (google && view === "clicks") {
    notes.push(`Google credits ${installs(google)} installs to these clicks campaigns. They aren’t counted in the Install campaigns tab.`);
  }
  return notes;
}

/** What "clicks" means for the platforms in a list: Meta counts link clicks. */
const clicksMeaning = (list: OverviewCampaign[]) =>
  [...new Set(list.map((c) => c.platform))].map((k) => (k === "meta" ? "Meta link clicks" : "Google clicks")).join(" + ");
const sumOf = (list: OverviewCampaign[]) => ({
  spend: list.reduce((t, c) => t + c.spend, 0),
  impressions: list.reduce((t, c) => t + c.impressions, 0),
  clicks: list.reduce((t, c) => t + c.clicks, 0),
});

/** Install campaigns only: their spend, the installs they brought, and cost per install. */
function InstallStats({ o, campaigns }: { o: AdsOverviewData; campaigns: OverviewCampaign[] }) {
  const { included, counted } = o;
  const installPlatforms = included.filter((p) => p.installs);
  const countedDays = o.days.filter((d) => d.installSpend !== null && d.installs !== null);
  const countedBy = (key: "metaInstalls" | "googleInstalls") => countedDays.reduce((s, d) => s + (d[key] ?? 0), 0);
  const reach = sumOf(campaigns);
  const installSpendHint = `${installPlatforms.map((p) => `${short(p)} ${inr.format(p.installs!.spend)}`).join(" + ")} = ${inr.format(
    counted.spend,
  )} ÷ ${installs(counted.installs)} installs`;
  return (
    <div className="space-y-4">
      <Section title="Spend" cols={3}>
        <Tip lines={installPlatforms.map((p) => `${p.label}: ${inr.format(p.installs!.spend)}`)}>
          <StatCard icon={<WalletIcon />} accent="ios" label="Install spend" value={money(counted.spend)} hint={installPlatforms.map(short).join(" + ") || "No install campaigns"} />
        </Tip>
        {installPlatforms.map((p) => (
          <StatCard
            key={p.key}
            icon={<WalletIcon />}
            accent={p.key === "meta" ? "others" : "android"}
            label={`${short(p)} spend`}
            value={money(p.installs!.spend)}
            hint={`${share(ratio(p.installs!.spend, counted.spend))} of install spend${p.updatedAt ? ` · updated ${timeAgo(p.updatedAt)}` : ""}`}
          />
        ))}
      </Section>
      <Section title="Installs">
        <StatCard
          icon={<DownloadIcon />}
          accent="signups"
          label="Total installs"
          value={counted.through ? installs(counted.installs) : "—"}
          hint={
            counted.through
              ? installPlatforms.map((p) => `${installs(countedBy(p.key === "meta" ? "metaInstalls" : "googleInstalls"))} ${short(p)}`).join(" + ")
              : "No install counts yet"
          }
        />
        {o.platforms.map((p) => (
          <StatCard
            key={p.key}
            icon={<DownloadIcon />}
            accent={p.key === "meta" ? "others" : "android"}
            label={`${p.label} installs`}
            value={installs(p.installs?.count ?? null)}
            hint={p.missing ?? (p.installs ? `${money(p.installs.costPerInstall)} CPI · ${short(p)}’s own count` : "No install count for these days yet")}
          />
        ))}
        <Tip lines={counted.through ? [installSpendHint] : []}>
          <StatCard
            icon={<WalletIcon />}
            accent="signups"
            label="Cost per install"
            invert
            value={money(counted.costPerInstall)}
            hint={counted.through ? `${inr.format(counted.spend)} ÷ ${installs(counted.installs)}` : "No install counts yet"}
          />
        </Tip>
      </Section>
      <Section title="What the install ads did" cols={3}>
        <StatCard icon={<EyeIcon />} accent="android" label="Impressions" value={formatNumber(reach.impressions)} hint="Times the install ads were shown" />
        <StatCard icon={<MousePointerClickIcon />} accent="others" label="Clicks" value={formatNumber(reach.clicks)} hint={clicksMeaning(campaigns) || "Clicks on the install ads"} />
        <StatCard icon={<PercentIcon />} label="CTR" value={pct(ratio(reach.clicks, reach.impressions))} hint="Clicks ÷ impressions" />
      </Section>
    </div>
  );
}

/** Clicks campaigns only: their spend, the clicks they bought, and cost per click. */
function ClickStats({ o, campaigns }: { o: AdsOverviewData; campaigns: OverviewCampaign[] }) {
  const platforms = o.included.filter((p) => campaigns.some((c) => c.platform === p.key));
  const of = (p: PlatformSummary) => sumOf(campaigns.filter((c) => c.platform === p.key));
  const t = sumOf(campaigns);
  return (
    <div className="space-y-4">
      <Section title="Spend" cols={3}>
        <Tip lines={platforms.map((p) => `${p.label}: ${inr.format(of(p).spend)}`)}>
          <StatCard icon={<WalletIcon />} accent="ios" label="Clicks spend" value={money(t.spend)} hint={platforms.map(short).join(" + ") || "No clicks campaigns"} />
        </Tip>
        {platforms.map((p) => (
          <Tip key={p.key} lines={campaigns.filter((c) => c.platform === p.key).map((c) => `${c.name}: ${inr.format(c.spend)}`)}>
            <StatCard
              icon={<WalletIcon />}
              accent={p.key === "meta" ? "others" : "android"}
              label={`${short(p)} spend`}
              value={money(of(p).spend)}
              hint={`${share(ratio(of(p).spend, t.spend))} of clicks spend${p.updatedAt ? ` · updated ${timeAgo(p.updatedAt)}` : ""}`}
            />
          </Tip>
        ))}
      </Section>
      <Section title="Clicks">
        <StatCard
          icon={<MousePointerClickIcon />}
          accent="signups"
          label="Total clicks"
          value={formatNumber(t.clicks)}
          hint={platforms.map((p) => `${formatNumber(of(p).clicks)} ${short(p)}`).join(" + ") || undefined}
        />
        {platforms.map((p) => (
          <StatCard
            key={p.key}
            icon={<MousePointerClickIcon />}
            accent={p.key === "meta" ? "others" : "android"}
            label={`${p.label} clicks`}
            value={formatNumber(of(p).clicks)}
            hint={`${money(ratio(of(p).spend, of(p).clicks))} CPC`}
          />
        ))}
        <StatCard
          icon={<WalletIcon />}
          accent="signups"
          label="Cost per click"
          invert
          value={money(ratio(t.spend, t.clicks))}
          hint={`${inr.format(t.spend)} ÷ ${formatNumber(t.clicks)}`}
        />
      </Section>
      <Section title="What the clicks ads did" cols={3}>
        <StatCard icon={<EyeIcon />} accent="android" label="Impressions" value={formatNumber(t.impressions)} hint="Times the clicks ads were shown" />
        <StatCard icon={<PercentIcon />} label="CTR" value={pct(ratio(t.clicks, t.impressions))} hint="Clicks ÷ impressions" />
        <StatCard icon={<EyeIcon />} label="Cost per 1,000 impressions" invert value={money(ratio(t.spend, t.impressions / 1000))} hint="Spend ÷ impressions × 1,000" />
      </Section>
    </div>
  );
}

/** What the reader should know before trusting the totals: platforms left out, saved copies, days not in yet. */
function platformNotes(platforms: PlatformSummary[], range: StoreRange) {
  const notes: string[] = [];
  for (const p of platforms) {
    if (p.missing) notes.push(`${p.label} isn’t in these totals: ${p.missing}.`);
    else {
      if (p.stale) notes.push(`Showing saved ${p.label} numbers from ${p.updatedAt ? timeAgo(p.updatedAt) : "earlier"}: the latest read didn’t work.`);
      if (p.unknownCampaigns) {
        notes.push(`Couldn’t read the type of ${p.unknownCampaigns} ${p.label} campaign(s) yet, so they show under Install campaigns for now.`);
      }
      if (p.through && p.through < range.to) {
        notes.push(`${p.label} is saved up to ${shortDate(p.through)}, so later days have no total or cost per install until it syncs.`);
      }
    }
  }
  return notes;
}

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const istDateTime = (d: Date) =>
  d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/**
 * How far a platform's numbers go: the moment of its last sync when that was on its last day (so
 * today so far), otherwise just its last day.
 */
function dataUpTo(p: PlatformSummary) {
  if (!p.through) return "—";
  return p.updatedAt && istDay(p.updatedAt) === p.through ? istDateTime(p.updatedAt) : shortDate(p.through);
}

/** The number cells of a campaign or group row. */
function MetricCells({ row, view }: { row: Pick<OverviewCampaign, "spend" | "impressions" | "clicks" | "installs">; view: CampaignKind }) {
  return (
    <>
      <Num value={inr.format(row.spend)} />
      <Num value={formatNumber(row.impressions)} />
      <Num value={formatNumber(row.clicks)} />
      <Num value={pct(ratio(row.clicks, row.impressions))} />
      {view === "installs" ? (
        <>
          <Num value={installs(row.installs)} muted={row.installs === null} />
          <Num value={money(ratio(row.spend, row.installs))} last />
        </>
      ) : (
        <Num value={money(ratio(row.spend, row.clicks))} last />
      )}
    </>
  );
}

function Num({ value, muted = false, last = false }: { value: string; muted?: boolean; last?: boolean }) {
  return (
    <TableCell className={`text-right tabular-nums whitespace-nowrap${last ? " pr-6" : ""}${muted ? " text-muted-foreground" : ""}`}>
      {value}
    </TableCell>
  );
}

/** From this India day on, the App installs column shows only the total, without the referral code split. */
const TOTAL_ONLY_FROM = "2026-12-18";

/**
 * A day's new app accounts as "with referral + without referral = total", each number with a badge
 * on hover saying what it counts. From TOTAL_ONLY_FROM on, just the total, with no hover badge.
 */
function AppInstallsCell({
  date,
  day,
}: {
  date: string;
  day: { total: number; withReferral: number; withoutReferral: number } | undefined;
}) {
  if (!day) return <Num value="—" muted />;
  if (date >= TOTAL_ONLY_FROM) {
    return (
      <TableCell className="text-center font-semibold tabular-nums whitespace-nowrap">{installs(day.total)}</TableCell>
    );
  }
  return (
    <TableCell className="text-right tabular-nums whitespace-nowrap">
      <span className="inline-flex items-center gap-1">
        <CountBadge value={day.withReferral} label="With referral code" icon={<TicketIcon />} className="text-emerald-600 dark:text-emerald-400" />
        <span className="text-muted-foreground">+</span>
        <CountBadge value={day.withoutReferral} label="Without referral code" icon={<TicketXIcon />} />
        <span className="text-muted-foreground">=</span>
        <CountBadge value={day.total} label="All new accounts" icon={<UsersIcon />} className="font-semibold" />
      </span>
    </TableCell>
  );
}

function CountBadge({ value, label, icon, className = "" }: { value: number; label: string; icon: React.ReactNode; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span className={`cursor-default rounded px-0.5 underline-offset-4 hover:bg-muted hover:underline hover:decoration-dotted ${className}`} />}
      >
        {installs(value)}
      </TooltipTrigger>
      <TooltipContent className="p-1.5">
        <Badge variant="secondary" className="gap-1">
          {icon}
          {label}: {installs(value)}
        </Badge>
      </TooltipContent>
    </Tooltip>
  );
}

/** A card with more detail (names, the working) on hover. */
function Tip({ lines, children }: { lines: string[]; children: React.ReactNode }) {
  if (!lines.length) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={<div className="cursor-default" />}>{children}</TooltipTrigger>
      <TooltipContent className="max-w-80 flex-col items-start gap-1 text-left">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

function Section({
  title,
  cols = 4,
  highlight,
  children,
}: {
  title?: string;
  cols?: 3 | 4 | 5;
  /** A bigger heading with an icon and a colored bar, for the main groups. */
  highlight?: { icon: React.ReactNode; tone: string };
  children: React.ReactNode;
}) {
  return (
    <section className={highlight ? "space-y-3 pt-2" : "space-y-2"}>
      {title &&
        (highlight ? (
          <h3 className={`flex items-center gap-2 border-l-4 pl-3 text-lg font-semibold tracking-tight [&_svg]:size-5 ${highlight.tone}`}>
            {highlight.icon}
            <span className="text-foreground">{title}</span>
          </h3>
        ) : (
          <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
        ))}
      <div className={`grid gap-4 [&_[data-slot=card]]:bg-muted dark:[&_[data-slot=card]]:bg-card sm:grid-cols-2 ${cols === 5 ? "lg:grid-cols-3 xl:grid-cols-5" : cols === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>{children}</div>
    </section>
  );
}

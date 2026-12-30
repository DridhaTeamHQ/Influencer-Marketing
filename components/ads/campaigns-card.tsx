import { CampaignFilter } from "@/components/ads/campaign-filter";
import type { CampaignKind } from "@/components/ads/campaign-kind-tabs";
import { CampaignRow } from "@/components/ads/campaign-row";
import { CampaignStateBadge, stateSummary } from "@/components/ads/campaign-state-badge";
import { inr, installs, money, Num, pct, ratio, shortDate, titleCase } from "@/components/ads/format";
import { AdRow, GroupRow } from "@/components/ads/group-row";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { loadAdsByAdSet } from "@/lib/ads/best-ads";
import type { CampaignStates } from "@/lib/ads/campaign-status";
import type { AdsOverviewData, OverviewCampaign, PlatformKey, PlatformSummary } from "@/lib/ads/overview";
import { formatNumber } from "@/lib/format";

/** The campaigns of one kind that did something in these dates: Google lists paused ones with zeros. */
export function campaignsOf(o: AdsOverviewData, view: CampaignKind) {
  const ran = (c: OverviewCampaign) => Boolean(c.spend || c.impressions || c.clicks || c.installs);
  return o.campaigns.filter((c) => c.kind === view && ran(c));
}

/**
 * Every campaign of one kind with its numbers, on the Ads Overview and the Dashboard. A campaign opens
 * to the groups inside it, and a Meta ad set to its ads.
 */
export function CampaignsCard({
  o,
  view,
  states,
  metaAds,
}: {
  /** Read with its groups (`withGroups`). */
  o: AdsOverviewData;
  view: CampaignKind;
  states: CampaignStates;
  metaAds: Awaited<ReturnType<typeof loadAdsByAdSet>>;
}) {
  const { included } = o;
  const campaigns = campaignsOf(o, view);
  /** The ads inside a group: only Meta's ad sets have them, Google mixes videos and texts itself. */
  const adsOf = (platform: PlatformKey, groupId: string) => (platform === "meta" ? (metaAds.get(groupId) ?? []) : []);
  return (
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
  );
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
          <Num value={row.installs === 0 ? "No installs" : money(ratio(row.spend, row.installs))} muted={!row.installs} last />
        </>
      ) : (
        <Num value={money(ratio(row.spend, row.clicks))} last />
      )}
    </>
  );
}

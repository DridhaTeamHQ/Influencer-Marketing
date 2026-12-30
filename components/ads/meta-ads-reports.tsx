import { Suspense } from "react";
import Link from "next/link";
import { BestMetaAds } from "@/components/ads/best-ads";
import type { CampaignKind } from "@/components/ads/campaign-kind-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadMetaAdsDetail, type MetaAdsReportKey } from "@/lib/ads/meta-ads";
import { routes } from "@/lib/routes";
import type { StoreRange } from "@/lib/stores/range";

const reports = {
  ads: "Best ads",
  traffic: "Traffic and frequency",
  conversions: "Actions and conversions",
  video: "Video",
  adsets: "Ad sets",
  placements: "Placements",
  demographics: "Age and gender",
  countries: "Countries",
  devices: "Devices",
} satisfies Record<MetaAdsReportKey, string>;

type DetailRow = NonNullable<Awaited<ReturnType<typeof loadMetaAdsDetail>>>["data"][number];

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

function displayNumber(value: string | undefined, formatter = number) {
  return value == null || !Number.isFinite(Number(value)) ? "—" : formatter.format(Number(value));
}

export function MetaAdsReports({ range, report = "ads", view, currency }: {
  range: StoreRange;
  /** Which ads work best is what people come for, so that one is open first. */
  report?: MetaAdsReportKey;
  /** The campaign-kind tab, kept when a report opens. */
  view: CampaignKind;
  currency: string;
}) {
  const query = new URLSearchParams({ platform: "meta", view });
  if (range.key === "custom") {
    query.set("from", range.from);
    query.set("to", range.to);
  } else {
    query.set("range", range.key);
  }

  return (
    <Card id="meta-reports">
      <CardHeader>
        <CardTitle>More Meta reports</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <nav aria-label="Meta reports" className="flex flex-wrap gap-2">
          {Object.entries(reports).map(([key, label]) => (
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
        <Suspense key={`${report}:${view}:${range.from}:${range.to}`} fallback={<p role="status" className="text-sm text-muted-foreground">Loading {reports[report].toLowerCase()}…</p>}>
          {report === "ads" ? (
            <BestMetaAds range={range} view={view} money={new Intl.NumberFormat("en-IN", { style: "currency", currency })} />
          ) : (
            <MetaAdsDetail report={report} range={range} currency={currency} />
          )}
        </Suspense>
      </CardContent>
    </Card>
  );
}

async function MetaAdsDetail({ report, range, currency }: {
  report: MetaAdsReportKey;
  range: StoreRange;
  currency: string;
}) {
  const snapshot = await loadMetaAdsDetail(report, range).catch(() => null);
  if (!snapshot) {
    return <p role="status" className="text-sm text-muted-foreground">This report has no saved data yet. It updates with the daily sync or Fetch now.</p>;
  }
  const { data, partial, stale } = snapshot;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency });

  return (
    <>
      {stale && <p role="status" className="mb-3 text-sm text-muted-foreground">Showing the last saved report.</p>}
      {partial && <p role="status" className="mb-3 text-sm text-muted-foreground">Showing saved dates only. This report has incomplete coverage for the selected range.</p>}
      {data.length ? (
        <ReportData report={report} data={data} money={money} />
      ) : (
        <p className="text-sm text-muted-foreground">{partial ? "No rows were saved for these dates." : "Meta returned no data for this report and date range."}</p>
      )}
    </>
  );
}

function ReportData({ report, data, money }: {
  report: MetaAdsReportKey;
  data: DetailRow[];
  money: Intl.NumberFormat;
}) {
  const row = data[0];
  switch (report) {
    case "traffic":
      return <MetricList metrics={[
        ["Frequency", row.frequency],
        ["Outbound clicks", row.outbound_clicks?.[0]?.value],
        ["Landing page views", row.actions?.find((action) => action.action_type === "landing_page_view")?.value],
      ]} />;
    case "video":
      return <MetricList metrics={[
        ["Video plays", row.video_play_actions?.[0]?.value],
        ["ThruPlays", row.video_thruplay_watched_actions?.[0]?.value],
        ["Average watch time (seconds)", row.video_avg_time_watched_actions?.[0]?.value],
        ["100% video plays", row.video_p100_watched_actions?.[0]?.value],
      ]} />;
    case "conversions":
      return <ActionsTable row={row} money={money} />;
    default:
      return <BreakdownTable data={data} report={report} money={money} />;
  }
}

function MetricList({ metrics }: { metrics: [string, string | undefined][] }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {metrics.map(([label, value]) => (
        <div key={label} className="rounded-lg border p-3">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="text-lg font-semibold tabular-nums">{displayNumber(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function ActionsTable({ row, money }: { row: DetailRow; money: Intl.NumberFormat }) {
  const actions = new Map(row.actions?.map(({ action_type, value }) => [action_type, value]));
  const values = new Map(row.action_values?.map(({ action_type, value }) => [action_type, value]));
  const costs = new Map(row.cost_per_action_type?.map(({ action_type, value }) => [action_type, value]));
  const types = [...new Set([...actions.keys(), ...values.keys(), ...costs.keys()])].sort();
  if (!types.length) return <p className="text-sm text-muted-foreground">Meta reported no actions or conversions for these dates.</p>;

  return (
    <>
      <p className="text-sm text-muted-foreground">Counts use Meta attribution. Action types can overlap.</p>
      <div className="max-h-[28rem] overflow-auto">
        <Table aria-label="Meta actions and conversions">
          <TableHeader>
            <TableRow>
              <TableHead>Action type</TableHead>
              <TableHead className="text-right">Count</TableHead>
              <TableHead className="text-right">Value</TableHead>
              <TableHead className="text-right">Cost per action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {types.map((type) => (
              <TableRow key={type}>
                <TableCell className="whitespace-normal break-all">{type}</TableCell>
                <TableCell className="text-right tabular-nums">{displayNumber(actions.get(type))}</TableCell>
                <TableCell className="text-right tabular-nums">{displayNumber(values.get(type), money)}</TableCell>
                <TableCell className="text-right tabular-nums">{displayNumber(costs.get(type), money)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

const breakdownColumns = {
  adsets: ["Ad set", "adset_name", "campaign_name"],
  ads: ["Ad", "ad_name", "adset_name"],
  placements: ["Placement", "publisher_platform", "platform_position"],
  demographics: ["Age and gender", "age", "gender"],
  countries: ["Country", "country", null],
  devices: ["Device", "device_platform", null],
} as const;

function BreakdownTable({ data, report, money }: {
  data: DetailRow[];
  report: keyof typeof breakdownColumns;
  money: Intl.NumberFormat;
}) {
  const [heading, nameField, detailField] = breakdownColumns[report];
  const sorted = [...data].sort((a, b) => Number(b.spend ?? 0) - Number(a.spend ?? 0));
  return (
    <div className="max-h-[28rem] overflow-auto">
      <Table aria-label={reports[report]}>
        {data.every((row) => row.reach == null) && (
          <caption className="caption-bottom py-2 text-left text-xs text-muted-foreground">Reach is shown for single-day breakdowns.</caption>
        )}
        <TableHeader>
          <TableRow>
            <TableHead>{heading}</TableHead>
            <TableHead className="text-right">Spend</TableHead>
            <TableHead className="text-right">Impressions</TableHead>
            <TableHead className="text-right">Reach</TableHead>
            <TableHead className="text-right">Link clicks</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((row) => {
            const name = row[nameField] ?? "Unknown";
            const detail = detailField ? row[detailField] : undefined;
            return (
              <TableRow key={row.ad_id ?? row.adset_id ?? JSON.stringify([name, detail])}>
                <TableCell className="whitespace-normal">
                  {name}
                  {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{displayNumber(row.spend, money)}</TableCell>
                <TableCell className="text-right tabular-nums">{displayNumber(row.impressions)}</TableCell>
                <TableCell className="text-right tabular-nums">{displayNumber(row.reach)}</TableCell>
                <TableCell className="text-right tabular-nums">{displayNumber(row.inline_link_clicks)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

import { cost, count, spent } from "@/components/app-users/daily-table";
import { NoData, PanelHeader, PanelLoading } from "@/components/dashboard/parts";
import { Section, SideTabs } from "@/components/dashboard/side-tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PhoneCounts } from "@/lib/ads/overview";
import type { GrowthSummary } from "@/lib/dashboard/growth";
import { adGridOf, type AdCell, type AdGrid } from "@/lib/dashboard/platform-costs";
import { cn } from "@/lib/utils";

/** What the table can show: one button each. */
const METRICS: { key: Exclude<keyof AdCell, "registered">; label: string; format: (n: number | null) => string }[] = [
  { key: "spend", label: "Budget spent", format: spent },
  { key: "costPerInstall", label: "Cost per install (CPI)", format: cost },
  { key: "costPerUser", label: "Cost per registered user", format: cost },
  { key: "installs", label: "Total installs", format: count },
];

/** Install ads of both platforms; null when neither has a number. */
const installSpendOf = ({ totals: t }: GrowthSummary) =>
  t.googleSpend === null && t.metaSpend === null ? null : (t.googleSpend ?? 0) + (t.metaSpend ?? 0);

export function AdSpendLoading() {
  return (
    <Section label="Ad spend">
      <PanelLoading />
    </Section>
  );
}

/** Meta and Google against Android and iOS. The buttons beside the table pick the number it shows. */
export async function AdSpendSection({
  growth,
  metaRegistered,
  href,
}: {
  growth: Promise<GrowthSummary>;
  /** The sign-ups Meta credits to its own ads. */
  metaRegistered: Promise<PhoneCounts | null>;
  href: string;
}) {
  const [summary, registered] = await Promise.all([growth, metaRegistered]);
  const { totals, platforms, missing } = summary;
  const total = installSpendOf(summary);
  const grid = adGridOf(platforms, totals, missing.map((m) => m.key), registered);
  /** A network's row in total: the last column. */
  const totalOf = (key: AdGrid["rows"][number]["key"]) => grid.rows.find((row) => row.key === key)!.cells.at(-1)!;
  const [meta, google] = [totalOf("meta"), totalOf("google")];
  // Ads whose installs the platform can't see: no cost per install, and they make the totals look expensive.
  const unseen = platforms.flatMap((p) => p.networks.filter((n) => n.spend && n.installs === 0).map((n) => ({ ...n, phone: p.label })));
  return (
    <Section label="Ad spend">
      <PanelHeader
        title={total ? `${spent(total)} spent on install ads` : "No install ads ran in these dates"}
        description="Meta and Google, on Android and iOS"
        notes={[
          "Only install ads. Clicks ads buy visits to our links, not installs, so they are left out.",
          "Installs are what Google and Meta each count for their own ads. An ad platform can’t see every install, and then its cost per install looks higher.",
          "Google’s app ads are all for Android. Meta’s are split by the platform in the campaign’s name.",
          "No platform is what Meta or Google report without saying Android or iOS.",
          "An app user’s account doesn’t say which ad brought it, so each row of the cost per registered user says how it is counted.",
        ]}
        href={href}
        page="Ads"
      />
      {platforms.length ? (
        <SideTabs
          label="Number in the table"
          items={METRICS.map((m) => ({
            key: m.key,
            label: m.label,
            content: (
              <>
                <MetricTable grid={m.key === "costPerUser" ? withAllUsers(grid) : grid} metric={m} />
                {m.key === "costPerUser" && (
                  <div className="mt-3 space-y-1 text-xs text-muted-foreground">
                    {Boolean(meta.spend) && meta.registered !== null && <p>Meta: the {count(meta.registered)} registered users Meta itself credits to its ads.</p>}
                    {Boolean(google.spend) && google.registered !== null && (
                      <p>
                        Google: it reports no registered users, so this counts all {count(google.registered)} who joined on Android on its ad days. Some
                        came without an ad, so the real cost is higher.
                      </p>
                    )}
                    <p>
                      The “All users” row counts {totals.paidUsers === null ? "all sign-ups" : `${count(totals.paidUsers)} sign-ups`} on days with install ad spend, including organic and referral sign-ups.
                    </p>
                  </div>
                )}
              </>
            ),
          }))}
        >
          <InstallSummary trend={summary.installTrend} />
          {unseen.map((n) => (
            <p key={`${n.key} ${n.phone}`} className="mt-2 text-xs text-muted-foreground">
              {n.label} reported no {n.phone} installs. The {spent(n.spend)} spent still counts towards the overall cost per install.
            </p>
          ))}
          {missing.map((p) => (
            <p key={p.key} className="mt-3 text-muted-foreground">
              {p.label}: {p.reason}
            </p>
          ))}
        </SideTabs>
      ) : (
        <NoData>{total ? "The split by platform couldn’t be read. Try again in a moment." : "No ads to show for these dates"}</NoData>
      )}
    </Section>
  );
}

type Trend = NonNullable<GrowthSummary["installTrend"]>;

function headline({ google, meta }: Trend) {
  const g = google.rate;
  const m = meta.rate;
  if (g === null || m === null) {
    if (google.now > google.before && meta.now > meta.before) return "Installs grew on both platforms.";
    if (google.now > google.before) return "Google installs grew.";
    if (meta.now > meta.before) return "Meta installs grew.";
    return "Neither platform gained installs.";
  }
  if (g > 0 && m > 0) {
    if (g === m) return "Installs grew at the same rate on both platforms.";
    return `${g > m ? "Google" : "Meta"} installs grew faster.`;
  }
  if (g > 0) return "Google installs grew.";
  if (m > 0) return "Meta installs grew.";
  if (g < 0 && m < 0) return "Installs fell on both platforms.";
  return "Neither platform gained installs.";
}

const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const period = ([from, to]: string[]) => shortDate.formatRange(new Date(from), new Date(to));

function InstallSummary({ trend }: { trend: GrowthSummary["installTrend"] }) {
  if (!trend) {
    return <p className="mt-3 text-sm text-muted-foreground">We need two full periods of Google and Meta reports to compare install growth.</p>;
  }
  return (
    <div className="mt-4 space-y-1.5">
      <p className="font-medium">{headline(trend)}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
        {(["google", "meta"] as const).map((key) => {
          const { before, now, rate } = trend[key];
          return (
            <p key={key}>
              {key === "google" ? "Google" : "Meta"}{" "}
              <span className="text-muted-foreground">{count(before)} → </span>{count(now)}
              {rate !== null && (
                <span className={cn("ml-2 font-medium", rate > 0 && "text-emerald-700 dark:text-emerald-400", rate < 0 && "text-red-700 dark:text-red-400")}>
                  {rate > 0 ? "+" : ""}{rate}%
                </span>
              )}
            </p>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">{period(trend.previous)} → {period(trend.current)} · Reported installs</p>
    </div>
  );
}

/** For the cost per user the last row isn't the two above it added up: it has everyone, also without an ad. */
const withAllUsers = (grid: AdGrid): AdGrid => ({
  ...grid,
  rows: grid.rows.map((row) => (row.key === "total" ? { ...row, label: "All users" } : row)),
});

/** The number, or in words why there is none. */
function cellText(cell: AdCell, { key, format }: (typeof METRICS)[number]) {
  if (cell[key] !== null) return format(cell[key]);
  if (cell.spend === 0) return cell.installs ? "No spend" : "No ads";
  if (key === "costPerInstall" && cell.installs === 0) return "No installs";
  return key === "costPerUser" && cell.registered === 0 ? "No sign-ups" : "No data";
}

function MetricTable({ grid, metric }: { grid: AdGrid; metric: (typeof METRICS)[number] }) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table aria-label={metric.label}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-11 px-3 lg:px-4">
              <span className="sr-only">Ad platform</span>
            </TableHead>
            {grid.columns.map((c) => (
              <TableHead key={c.key} className={cn("h-11 border-l px-3 text-right lg:px-4", c.key === "total" && "bg-muted/50")}>
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {/* A network that couldn't be read has no numbers at all: the reason is under the table. */}
          {grid.rows.filter((row) => row.cells.some((c) => c.spend !== null)).map((row) => (
            <TableRow key={row.key} className={cn("hover:bg-transparent", row.key === "total" && "bg-muted/50 hover:bg-muted/50")}>
              <TableHead scope="row" className="h-14 px-3 lg:px-4">
                {row.label}
              </TableHead>
              {row.cells.map((cell, i) => {
                const [value, column] = [cell[metric.key], grid.columns[i].key];
                const isTotal = row.key === "total" || column === "total";
                return (
                  <TableCell
                    key={column}
                    className={cn(
                      "border-l px-3 text-right text-base tabular-nums lg:px-4",
                      isTotal && "font-semibold",
                      column === "total" && row.key !== "total" && "bg-muted/50",
                      !value && "text-muted-foreground",
                      value === null && "text-sm font-normal",
                    )}
                  >
                    {cellText(cell, metric)}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

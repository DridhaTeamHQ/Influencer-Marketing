import { cost, count, spent } from "@/components/app-users/daily-table";
import { NoData, PanelHeader, PanelLoading } from "@/components/dashboard/parts";
import { Section, SideTabs } from "@/components/dashboard/side-tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { GrowthSummary } from "@/lib/dashboard/growth";
import { adGridOf, type AdCell, type AdGrid } from "@/lib/dashboard/platform-costs";
import { cn } from "@/lib/utils";

/** What the table can show: one button each. */
const METRICS: { key: keyof AdCell; label: string; format: (n: number | null) => string }[] = [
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
  metaRegistered: Promise<number | null>;
  href: string;
}) {
  const [summary, registered] = await Promise.all([growth, metaRegistered]);
  const { totals, platforms, missing } = summary;
  const total = installSpendOf(summary);
  const grid = adGridOf(platforms, totals, missing.map((m) => m.key));
  // An account doesn't say which ad brought it, so with both networks on a phone only their total is known.
  const usersGap = grid.rows.some((row) => row.key !== "total" && row.cells.some((c) => c.spend && c.costPerUser === null));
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
          "Registered users are everyone who joined on days with install ads, also people who came without an ad. The real ad cost per user is higher.",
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
                <MetricTable grid={m.key === "costPerUser" && usersGap ? totalOnly(grid) : grid} metric={m} />
                {(m.key === "costPerInstall" || m.key === "installs") &&
                  unseen.map((n) => (
                    <p key={`${n.key} ${n.phone}`} className="mt-3 text-xs text-muted-foreground">
                      {n.label} recorded 0 installs for its {n.phone} ads, which cost {spent(n.spend)}. That spend still counts in the totals’ cost per install.
                    </p>
                  ))}
                {m.key === "costPerUser" && usersGap && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    Spend ÷ everyone who registered on days with ads. An account doesn’t show which ad brought the user, so Meta and Google can’t be
                    split.
                    {registered && totals.metaSpend
                      ? ` Meta itself credits ${count(registered)} registered users to its ads: ${cost(totals.metaSpend / registered)} each.`
                      : ""}
                  </p>
                )}
              </>
            ),
          }))}
        >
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

const totalOnly = (grid: AdGrid): AdGrid => ({
  ...grid,
  rows: grid.rows.filter((row) => row.key === "total").map((row) => ({ ...row, label: "Meta + Google" })),
});

/** The number, or in words why there is none. */
function cellText(cell: AdCell, { key, format }: (typeof METRICS)[number]) {
  if (cell[key] !== null) return format(cell[key]);
  if (cell.spend === 0) return cell.installs ? "No spend" : "No ads";
  return key === "costPerInstall" && cell.installs === 0 ? "No installs" : "No data";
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

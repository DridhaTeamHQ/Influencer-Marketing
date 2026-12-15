import { connection } from "next/server";
import { DownloadIcon, EyeIcon, MousePointerClickIcon, PercentIcon, WalletIcon } from "lucide-react";
import { SpendChart } from "@/components/ads/spend-chart";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { FetchNowButton } from "@/components/social/fetch-now-button";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { allAdsFetchAllowance } from "@/lib/ads/fetch-allowance";
import { CHANNEL_LABELS } from "@/lib/ads/google-ads";
import { getAdsOverview, type AdsOverviewData, type OverviewDay, type PlatformSummary } from "@/lib/ads/overview";
import { percentChange } from "@/lib/analytics";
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
const change = (now: number | null, before: number | null) => (now !== null && before ? percentChange(now, before) : undefined);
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

export async function AdsOverview({ range }: { range: StoreRange }) {
  await connection();
  const [o, allowance] = await Promise.all([getAdsOverview(range, channelLabel), allAdsFetchAllowance()]);
  const { totals, prev, included, counted } = o;
  const names = included.map((p) => p.label).join(" + ") || "No platform";
  const notes = platformNotes(o.platforms, range);
  const countedDays = o.days.filter((d) => d.installSpend !== null && d.installs !== null);
  // Spend on campaigns that don't count installs (Meta Traffic), left out of cost per install.
  const leftOut = included.flatMap((p) => p.leftOut);
  const leftOutSpend = leftOut.reduce((s, c) => s + c.spend, 0);
  const countedBy = (key: "metaInstalls" | "googleInstalls") => countedDays.reduce((s, d) => s + (d[key] ?? 0), 0);
  const metaOn = included.some((p) => p.key === "meta");
  const googleOn = included.some((p) => p.key === "google");

  // Leading days before any ad ran (the range starts on Jan 1) would fill the table with zeros.
  const active = (d: OverviewDay) => Boolean(d.spend || d.meta || d.google || d.installs || d.metaInstalls || d.googleInstalls);
  const first = o.days.findIndex(active);
  const shownDays = first === -1 ? [] : o.days.slice(first);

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
        <StoreRangeFilter range={range} basePath={routes.ads} params={{ platform: "overview" }} keys={ADS_RANGE_KEYS} labels={ADS_RANGE_LABELS} />
      </div>

      <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
        Every number here comes straight from Meta and Google, added together. Installs are each platform’s own count: the installs
        it can link to its own ads (Meta’s “App installs”, Google’s installs of our app). So the total can differ from what the
        stores show. Cost per install only counts spend on campaigns that count installs: Meta counts installs for its App-install
        campaigns only, so spend on its other campaigns (like Traffic) stays in total spend but not in cost per install.
      </p>

      <Section title="Spend">
        <StatCard
          icon={<WalletIcon />}
          accent="ios"
          label="Total ad spend"
          value={money(totals?.spend ?? null)}
          change={change(totals?.spend ?? null, prev?.spend ?? null)}
          hint={totals ? names : "No ad platform is connected"}
        />
        {o.platforms.map((p) => (
          <StatCard
            key={p.key}
            icon={<WalletIcon />}
            accent={p.key === "meta" ? "others" : "android"}
            label={p.label}
            value={money(p.totals?.spend ?? null)}
            change={change(p.totals?.spend ?? null, p.prev?.spend ?? null)}
            hint={p.missing ?? `${pct(ratio(p.totals?.spend, totals?.spend))} of spend${p.updatedAt ? ` · updated ${timeAgo(p.updatedAt)}` : ""}`}
          />
        ))}
        <StatCard
          icon={<WalletIcon />}
          accent="signups"
          label="Cost per install"
          invert
          value={money(counted.costPerInstall)}
          hint={
            counted.through
              ? `${inr.format(counted.spend)} on install campaigns ÷ ${installs(counted.installs)} installs, up to ${shortDate(counted.through)}${
                  leftOutSpend > 0 ? `. Leaves out ${inr.format(leftOutSpend)} on ${leftOut.map((c) => `“${c.name}”`).join(", ")}` : ""
                }`
              : "No install counts for these days yet"
          }
        />
      </Section>

      <Section title="Installs">
        <StatCard
          icon={<DownloadIcon />}
          accent="signups"
          label="Total installs"
          value={counted.through ? installs(counted.installs) : "—"}
          hint={
            counted.through
              ? [metaOn && `${installs(countedBy("metaInstalls"))} Meta`, googleOn && `${installs(countedBy("googleInstalls"))} Google`]
                  .filter(Boolean)
                  .join(" + ") + `, up to ${shortDate(counted.through)}`
              : "No install counts for these days yet"
          }
        />
        {o.platforms.map((p) => (
          <StatCard
            key={p.key}
            icon={<DownloadIcon />}
            accent={p.key === "meta" ? "others" : "android"}
            label={`${p.label} installs`}
            value={installs(p.installs?.count ?? null)}
            hint={
              p.missing ??
              (p.installs
                ? `${money(p.installs.costPerInstall)} each · ${p.key === "meta" ? "Meta’s" : "Google’s"} own count`
                : "No install count for these days yet")
            }
          />
        ))}
      </Section>

      <Section title="What the ads did">
        <StatCard
          icon={<EyeIcon />}
          accent="android"
          label="Impressions"
          value={totals ? formatNumber(totals.impressions) : "—"}
          change={change(totals?.impressions ?? null, prev?.impressions ?? null)}
          hint="Times the ads were shown"
        />
        <StatCard
          icon={<MousePointerClickIcon />}
          accent="others"
          label="Ad clicks"
          value={totals ? formatNumber(totals.clicks) : "—"}
          change={change(totals?.clicks ?? null, prev?.clicks ?? null)}
          hint={[metaOn && "Meta link clicks", googleOn && "Google clicks"].filter(Boolean).join(" + ") || undefined}
        />
        <StatCard
          icon={<PercentIcon />}
          label="CTR"
          value={pct(ratio(totals?.clicks, totals?.impressions))}
          change={change(ratio(totals?.clicks, totals?.impressions), ratio(prev?.clicks, prev?.impressions))}
          hint="Clicks ÷ impressions"
        />
        <StatCard
          icon={<MousePointerClickIcon />}
          label="Average cost per click"
          invert
          value={money(ratio(totals?.spend, totals?.clicks))}
          change={change(ratio(totals?.spend, totals?.clicks), ratio(prev?.spend, prev?.clicks))}
          hint="Spend ÷ clicks"
        />
      </Section>

      <Card>
        <CardHeader>
          <CardTitle>Spend and installs</CardTitle>
          <CardDescription>Spend per day by platform, and the installs each platform counts for that day.</CardDescription>
        </CardHeader>
        <CardContent>
          {totals && totals.spend > 0 ? (
            <SpendChart
              data={o.days.map((d) => ({
                date: d.date,
                spend: d.spend ?? 0,
                meta: d.meta,
                google: d.google,
                metaInstalls: d.metaInstalls,
                googleInstalls: d.googleInstalls,
              }))}
              currency="INR"
              bars={included.map((p) => ({ key: p.key, label: `${p.label} spend` }))}
              lines={included.map((p) => ({ key: `${p.key}Installs`, label: `${p.label} installs` }))}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No spend in these dates</p>
          )}
        </CardContent>
      </Card>

      <PlatformTable o={o} />

      <Card>
        <CardHeader>
          <CardTitle>Campaigns</CardTitle>
          <CardDescription>
            Every campaign that ran in these dates, on both platforms, most spent first.
            {included.some((p) => p.campaignsPartial) ? " Meta’s campaign numbers don’t cover every day yet." : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {o.campaigns.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Campaign</TableHead>
                  <TableHead>Platform</TableHead>
                  <TableHead className="text-right">Spent</TableHead>
                  <TableHead className="text-right">Share</TableHead>
                  <TableHead className="text-right">Impressions</TableHead>
                  <TableHead className="text-right">Clicks</TableHead>
                  <TableHead className="text-right">CTR</TableHead>
                  <TableHead className="pr-6 text-right">Avg. CPC</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {o.campaigns.map((c) => (
                  <TableRow key={`${c.platform}:${c.id}`}>
                    <TableCell className="max-w-72 pl-6">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium" title={c.name}>
                          {c.name}
                        </span>
                        {c.status && (
                          <Badge variant="outline" className="shrink-0">
                            {titleCase(c.status)}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {c.platform === "meta" ? "Meta" : "Google"}
                      {c.type ? ` · ${c.type}` : ""}
                    </TableCell>
                    <Num value={inr.format(c.spend)} />
                    <Num value={pct(ratio(c.spend, totals?.spend))} />
                    <Num value={formatNumber(c.impressions)} />
                    <Num value={formatNumber(c.clicks)} />
                    <Num value={pct(ratio(c.clicks, c.impressions))} />
                    <Num value={money(ratio(c.spend, c.clicks))} last />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No campaigns ran in these dates</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Day by day</CardTitle>
          <CardDescription>
            Newest first, from the first day with spend or installs. “—” means that platform has no numbers for the day yet. Cost
            per install divides only the spend on campaigns that count installs, so it leaves out Meta Traffic spend.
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
                  <TableHead className="text-right">Total spend</TableHead>
                  {metaOn && <TableHead className="text-right">Meta installs</TableHead>}
                  {googleOn && <TableHead className="text-right">Google installs</TableHead>}
                  <TableHead className="text-right">Total installs</TableHead>
                  <TableHead className="pr-6 text-right">Cost per install</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...shownDays].reverse().map((d) => (
                  <TableRow key={d.date}>
                    <TableCell className="pl-6 whitespace-nowrap">{shortDate(d.date)}</TableCell>
                    {metaOn && <Num value={money(d.meta)} muted={d.meta === null} />}
                    {googleOn && <Num value={money(d.google)} muted={d.google === null} />}
                    <Num value={money(d.spend)} muted={d.spend === null} />
                    {metaOn && <Num value={installs(d.metaInstalls)} muted={d.metaInstalls === null} />}
                    {googleOn && <Num value={installs(d.googleInstalls)} muted={d.googleInstalls === null} />}
                    <Num value={installs(d.installs)} muted={d.installs === null} />
                    <Num value={money(ratio(d.installSpend, d.installs))} muted={d.installSpend === null || !d.installs} last />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No ad activity in these dates</p>
          )}
        </CardContent>
      </Card>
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
        notes.push(`Couldn’t read the type of ${p.unknownCampaigns} ${p.label} campaign(s) yet, so their spend still counts in cost per install.`);
      }
      if (p.through && p.through < range.to) {
        notes.push(`${p.label} is saved up to ${shortDate(p.through)}, so later days have no total or cost per install until it syncs.`);
      }
    }
  }
  return notes;
}

function PlatformTable({ o }: { o: AdsOverviewData }) {
  const rows = o.platforms.filter((p) => p.totals);
  const { totals, counted } = o;
  if (!rows.length || !totals) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Platforms side by side</CardTitle>
        <CardDescription>Each platform’s own numbers. Clicks are Meta’s link clicks and Google’s clicks.</CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Platform</TableHead>
              <TableHead className="text-right">Spent</TableHead>
              <TableHead className="text-right">Share</TableHead>
              <TableHead className="text-right">Impressions</TableHead>
              <TableHead className="text-right">Clicks</TableHead>
              <TableHead className="text-right">CTR</TableHead>
              <TableHead className="text-right">Avg. CPC</TableHead>
              <TableHead className="text-right">CPM</TableHead>
              <TableHead className="text-right">Installs</TableHead>
              <TableHead className="text-right">Cost per install</TableHead>
              <TableHead className="pr-6 text-right">Data up to</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => {
              const t = p.totals!;
              return (
                <TableRow key={p.key}>
                  <TableCell className="pl-6 font-medium">{p.label}</TableCell>
                  <Num value={inr.format(t.spend)} />
                  <Num value={pct(ratio(t.spend, totals.spend))} />
                  <Num value={formatNumber(t.impressions)} />
                  <Num value={formatNumber(t.clicks)} />
                  <Num value={pct(ratio(t.clicks, t.impressions))} />
                  <Num value={money(ratio(t.spend, t.clicks))} />
                  <Num value={money(ratio(t.spend * 1000, t.impressions))} />
                  <Num value={installs(p.installs?.count ?? null)} muted={!p.installs} />
                  <Num value={money(p.installs?.costPerInstall ?? null)} muted={!p.installs?.costPerInstall} />
                  <Num value={p.through ? shortDate(p.through) : "—"} last />
                </TableRow>
              );
            })}
          </TableBody>
          {rows.length > 1 && (
            <TableFooter>
              <TableRow>
                <TableCell className="pl-6 font-medium">Total</TableCell>
                <Num value={inr.format(totals.spend)} />
                <Num value="100.00%" />
                <Num value={formatNumber(totals.impressions)} />
                <Num value={formatNumber(totals.clicks)} />
                <Num value={pct(ratio(totals.clicks, totals.impressions))} />
                <Num value={money(ratio(totals.spend, totals.clicks))} />
                <Num value={money(ratio(totals.spend * 1000, totals.impressions))} />
                <Num value={counted.through ? installs(counted.installs) : "—"} muted={!counted.through} />
                <Num value={money(counted.costPerInstall)} muted={counted.costPerInstall === null} />
                <Num value={counted.through ? shortDate(counted.through) : "—"} last />
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </CardContent>
    </Card>
  );
}

function Num({ value, muted = false, last = false }: { value: string; muted?: boolean; last?: boolean }) {
  return (
    <TableCell className={`text-right tabular-nums whitespace-nowrap${last ? " pr-6" : ""}${muted ? " text-muted-foreground" : ""}`}>
      {value}
    </TableCell>
  );
}

function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      {title && <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

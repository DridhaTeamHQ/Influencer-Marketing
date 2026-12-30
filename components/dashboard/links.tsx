import type { ReactNode } from "react";
import Link from "next/link";
import { BreakdownList } from "@/components/analytics/breakdown-list";
import { ClicksChart } from "@/components/analytics/clicks-chart";
import { ChangeBadge } from "@/components/analytics/stat-card";
import { Facts, NoData, PanelBody, PanelHeader, ResultValue, SPLIT } from "@/components/dashboard/parts";
import { InfluencerAvatar } from "@/components/influencers/influencer-avatar";
import { NotesInfo } from "@/components/stores/accuracy-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { conversionRate, percentChange } from "@/lib/analytics";
import type { LinkRow, LinksSummary } from "@/lib/dashboard/links";
import { formatNumber } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { StoreDownloads } from "@/lib/stores/influencer-downloads";
import { cn } from "@/lib/utils";

type Props = { links: Promise<LinksSummary> };

/** Undefined without a full period before to compare with. */
const changeOf = (l: LinksSummary, now: number, before: number) => (l.comparable ? percentChange(now, before) : undefined);

export async function ClicksResult({ links }: Props) {
  const l = await links;
  return (
    <ResultValue
      value={formatNumber(l.summary.clicks)}
      change={changeOf(l, l.summary.clicks, l.summary.prevClicks)}
      hint={l.today === null ? undefined : `${formatNumber(l.today)} today`}
    />
  );
}

export async function LinksPanel({ links, href }: Props & { href: string }) {
  const l = await links;
  const { summary } = l;
  const header = { description: "Clicks per day on all our links, without bots", href, page: "Influencers" };
  if (!summary.clicks && !l.signups.signups) {
    return (
      <>
        <PanelHeader title="No link clicks in these dates" {...header} />
        <NoData>No clicks to show for these dates</NoData>
      </>
    );
  }

  const share = (n: number) => (summary.clicks ? `${Math.round((n / summary.clicks) * 100)}%` : "0%");
  return (
    <>
      <PanelHeader
        title={`${share(l.influencerClicks)} of link clicks came from influencers, ${share(l.adClicks)} from our ads`}
        {...header}
      />
      <PanelBody chart={<ClicksChart data={l.daily} />}>
        <Facts
          items={[
            { label: "From influencers", value: formatNumber(l.influencerClicks) },
            { label: "From our ads", value: formatNumber(l.adClicks) },
            ...(l.today === null ? [] : [{ label: "Today so far", value: formatNumber(l.today) }]),
            { label: "Unique visitors", value: formatNumber(summary.unique), change: changeOf(l, summary.unique, summary.prevUnique) },
            {
              label: "Referral signups",
              value: formatNumber(l.signups.signups),
              detail: `${conversionRate(l.signups.signups, summary.clicks) ?? "0%"} of clicks, entered by hand`,
            },
          ]}
        />
      </PanelBody>

      <div className={cn(SPLIT, "mt-6 border-t pt-6")}>
        <Section title="Top influencers">
          <LinksTable influencers={l.influencers} ads={l.ads} />
        </Section>
        <div className="grid min-w-0 content-start gap-6 sm:grid-cols-2 lg:grid-cols-1">
          <Section title="Devices" className="sm:col-span-2 lg:col-span-1">
            <DevicesTable links={l} share={share} />
          </Section>
          <Section title="Top countries">
            <BreakdownList items={l.countries} emptyLabel="No location data yet" />
          </Section>
          <Section title="Where clicks come from">
            <BreakdownList items={l.sources.map((s) => ({ ...s, label: s.label === "Unknown" ? "Direct / in-app" : s.label }))} />
          </Section>
        </div>
      </div>
    </>
  );
}

function Section({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    // min-w-0: a wide table scrolls inside its section on a phone, instead of being cut off by the card.
    <section className={cn("min-w-0", className)}>
      <h3 className="mb-3 font-medium">{title}</h3>
      {children}
    </section>
  );
}

function DevicesTable({ links: l, share }: { links: LinksSummary; share: (n: number) => string }) {
  const s = l.summary;
  const devices = [
    { label: "Android", clicks: s.android, before: s.prevAndroid, visitors: s.uniqueAndroid },
    { label: "iOS", clicks: s.ios, before: s.prevIos, visitors: s.uniqueIos },
    {
      label: "Other",
      detail: `Windows ${formatNumber(s.windows)}, Mac ${formatNumber(s.mac)}`,
      clicks: s.others,
      before: s.prevOthers,
      visitors: s.uniqueOthers,
    },
  ];
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="h-8 pl-0">Device</TableHead>
          <TableHead className="h-8 text-right">Clicks</TableHead>
          {l.comparable && <TableHead className="h-8 text-right">Change</TableHead>}
          <TableHead className="h-8 pr-0 text-right">Visitors</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {devices.map((d) => (
          <TableRow key={d.label} className="hover:bg-transparent">
            <TableCell className="pl-0">
              {d.label} <span className="text-xs text-muted-foreground">{share(d.clicks)}</span>
              {d.detail && <span className="block text-xs whitespace-normal text-muted-foreground">{d.detail}</span>}
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(d.clicks)}</TableCell>
            {l.comparable && (
              <TableCell className="text-right">
                <ChangeBadge change={percentChange(d.clicks, d.before)} />
              </TableCell>
            )}
            <TableCell className="pr-0 text-right tabular-nums">{formatNumber(d.visitors)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const DOWNLOADS_NOTES = [
  "Always all time, whatever dates are picked: Play Store + App Store downloads that came through each one’s own links.",
  "Not real time: Google Play and the App Store report downloads a few days late.",
  "Downloads from install ads are counted separately, so the numbers won’t match.",
];

/** The influencers with the most clicks, then our own ads' links, which aren't ranked with them. */
function LinksTable({ influencers, ads }: { influencers: LinkRow[]; ads: LinkRow[] }) {
  if (influencers.length + ads.length === 0) {
    return <p className="py-6 text-center text-muted-foreground">No clicks or signups in these dates</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="h-8 w-8 pl-0">#</TableHead>
          <TableHead className="h-8">Influencer</TableHead>
          <TableHead className="h-8 text-right">Clicks</TableHead>
          <TableHead className="h-8 text-right">Android</TableHead>
          <TableHead className="h-8 text-right">iOS</TableHead>
          <TableHead className="h-8 text-right">Other</TableHead>
          <TableHead className="h-8 pr-0 text-right">
            <span className="inline-flex items-center gap-1.5">
              Downloads
              <NotesInfo label="About downloads" notes={DOWNLOADS_NOTES} />
            </span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {influencers.map((row, i) => (
          <LinkTableRow key={row.id} row={row} rank={i + 1} />
        ))}
        {ads.length > 0 && (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={7} className="pt-5 pl-0 text-xs text-muted-foreground">
              Our own ad links
            </TableCell>
          </TableRow>
        )}
        {ads.map((row) => (
          <LinkTableRow key={row.id} row={row} />
        ))}
      </TableBody>
    </Table>
  );
}

function LinkTableRow({ row, rank }: { row: LinkRow; rank?: number }) {
  return (
    <TableRow>
      <TableCell className="pl-0 text-muted-foreground tabular-nums">{rank}</TableCell>
      <TableCell>
        <Link href={routes.influencer(row.id)} className="group flex items-center gap-2.5">
          <InfluencerAvatar name={row.name} seed={row.id} size="sm" />
          <span className="max-w-44 truncate font-medium group-hover:underline" title={row.handle ? `@${row.handle}` : undefined}>
            {row.name}
          </span>
        </Link>
      </TableCell>
      <TableCell className="text-right font-semibold tabular-nums">{formatNumber(row.clicks)}</TableCell>
      <TableCell className="text-right text-muted-foreground tabular-nums">{formatNumber(row.android)}</TableCell>
      <TableCell className="text-right text-muted-foreground tabular-nums">{formatNumber(row.ios)}</TableCell>
      <TableCell className="text-right text-muted-foreground tabular-nums">{formatNumber(row.others)}</TableCell>
      <TableCell className="pr-0 text-right tabular-nums">
        <DownloadsCell downloads={row.downloads} hasClicks={row.clicks > 0} />
      </TableCell>
    </TableRow>
  );
}

/** Store downloads from the influencer's campaign; hover for Play Store (Android) and App Store (iOS). */
function DownloadsCell({ downloads, hasClicks }: { downloads: StoreDownloads | null; hasClicks: boolean }) {
  // The stores only name a campaign once it has enough installs, so "not found" with clicks is low volume, not zero.
  const missing = hasClicks ? "Low volume" : "—";
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span />}
        className="cursor-default underline decoration-muted-foreground/40 decoration-dotted underline-offset-4"
      >
        {downloads?.found ? formatNumber(downloads.total) : <span className="text-muted-foreground">{missing}</span>}
      </TooltipTrigger>
      <TooltipContent className="flex-col items-start gap-0.5 tabular-nums">
        <span>Android {downloads?.playFound ? formatNumber(downloads.play) : missing}</span>
        <span>iOS {downloads?.appleFound ? formatNumber(downloads.apple) : missing}</span>
      </TooltipContent>
    </Tooltip>
  );
}

import { cost, count, percent, spent } from "@/components/app-users/daily-table";
import { CostChart, DownloadsChart } from "@/components/dashboard/charts";
import { Facts, NoData, PanelBody, PanelHeader, ResultValue } from "@/components/dashboard/parts";
import { SignupRate } from "@/components/dashboard/signup-rate";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { GrowthSummary } from "@/lib/dashboard/growth";
import type { PlatformCost } from "@/lib/dashboard/platform-costs";
import { cn } from "@/lib/utils";

type Props = { growth: Promise<GrowthSummary> };
/** `href`: the page with everything about the area, on the same dates. */
type PanelProps = Props & { href: string };

const dayOnly = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

const span = ({ from, to }: { from: string; to: string }) => (from === to ? dayOnly(from) : `${dayOnly(from)} – ${dayOnly(to)}`);

/** Adds up the numbers there are; null when there are none. */
const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));

// ---------- Downloads ----------

export async function DownloadsResult({ growth }: Props) {
  const { totals: t, through, change } = await growth;
  const published = [through.play, through.apple].filter((d) => d !== null).sort()[0];
  return (
    <ResultValue
      value={count(t.downloads)}
      change={change.downloads}
      hint={published ? `up to ${dayOnly(published)}` : "not published yet"}
    />
  );
}

/** What the downloads come down to. */
function downloadsTitle({ days, totals: t, perDay }: GrowthSummary) {
  if (!days.length) return "No downloads in these dates";
  if (perDay === null) return "Not every store has published these days yet";
  if (days.length === 1) return `${count(t.downloads)} downloads that day`;
  return `About ${count(Math.round(perDay))} downloads a day`;
}

export async function DownloadsPanel({ growth, href }: PanelProps) {
  const summary = await growth;
  const { days, totals: t, through } = summary;
  const upTo = (day: string | null) => (day ? `up to ${dayOnly(day)}` : "no reports yet");
  return (
    <>
      <PanelHeader
        title={downloadsTitle(summary)}
        description="First-time downloads per day, from both stores"
        notes={[
          "Google Play and the App Store publish downloads a few days late, so the newest days are still missing or grey.",
          "The average only counts days both stores have published.",
        ]}
        href={href}
        page="App Stores"
      />
      <PanelBody
        chart={
          t.downloads === null ? (
            <NoData>No downloads to show for these dates yet</NoData>
          ) : (
            <DownloadsChart
              data={days.map((d) =>
                d.downloads === null
                  ? { date: d.date, play: null, apple: null, partial: add(d.play, d.apple) }
                  : { date: d.date, play: d.play, apple: d.apple, partial: null },
              )}
            />
          )
        }
      >
        <Facts
          items={[
            { label: "Google Play", value: count(t.play), detail: upTo(through.play) },
            { label: "App Store", value: count(t.apple), detail: upTo(through.apple) },
          ]}
        />
      </PanelBody>
    </>
  );
}

// ---------- App users ----------

export async function UsersResult({ growth }: Props) {
  const { totals: t, same, change } = await growth;
  return (
    <ResultValue
      value={count(t.users)}
      change={change.users}
      hint={same?.totals.downloads ? `${percent(same.totals.users, same.totals.downloads)} of downloads` : undefined}
    />
  );
}

export async function UsersPanel({ growth, href }: PanelProps) {
  const { days, totals: t, same } = await growth;
  const known = t.android === null || t.ios === null ? null : t.android + t.ios;
  const without = t.users === null ? null : t.users - (t.referred ?? 0);
  const ofDownloads = same?.totals.downloads ? percent(same.totals.users, same.totals.downloads) : null;
  // The stores publish late, so the share can stop before the last day shown.
  const covers = ofDownloads && same && same.days < days.length ? `. The ${ofDownloads} covers ${span(same)}` : "";
  return (
    <>
      <PanelHeader
        title={
          ofDownloads
            ? `App users were ${ofDownloads} of downloads`
            : t.users
              ? `${count(t.users)} new accounts in the app`
              : "No new accounts in these dates"
        }
        description={`New accounts per day${covers}`}
        notes={[
          "App users are new accounts with a verified phone number.",
          "The share of downloads only looks at days every source has published, so it can cover fewer days than the total.",
          "The shares of Android and iOS leave out accounts whose platform is unknown.",
          "Google Play counts its days in US time, so on a single day there can be more sign-ups than downloads.",
        ]}
        href={href}
        page="App Users"
      />
      {t.users === null ? (
        <NoData>No app users to show for these dates</NoData>
      ) : (
        <PanelBody
          chart={
            <SignupRate
              days={days.map(({ date, downloads, play, apple, users, android, ios, unknown }) => ({
                date,
                downloads,
                play,
                apple,
                users,
                android,
                ios,
                unknown,
              }))}
              showUnknown={Boolean(t.unknown)}
            />
          }
        >
          <Facts
            items={[
              { label: "Android", value: count(t.android), share: percent(t.android, known) },
              { label: "iOS", value: count(t.ios), share: percent(t.ios, known) },
              ...(t.unknown ? [{ label: "Unknown platform", value: count(t.unknown) }] : []),
              { label: "With referral code", value: count(t.referred), share: percent(t.referred, t.users) },
              { label: "Without referral code", value: count(without), share: percent(without, t.users) },
            ]}
          />
        </PanelBody>
      )}
    </>
  );
}

// ---------- Ads ----------

export async function CostResult({ growth }: Props) {
  const { totals: t, change } = await growth;
  return (
    <ResultValue
      value={cost(t.costPerInstall)}
      change={change.costPerInstall}
      invert
      hint={t.ads ? `${count(t.ads)} ad installs` : "no install ads"}
    />
  );
}

export async function AdsPanel({ growth, href }: PanelProps) {
  const { days, totals: t, missing, platforms: phones } = await growth;
  const installSpend = add(t.googleSpend, t.metaSpend);
  const platforms = [
    { key: "google", label: "Google", spend: t.googleSpend, installs: t.google },
    { key: "meta", label: "Meta", spend: t.metaSpend, installs: t.meta },
  ].map((p) => ({ ...p, missing: missing.find((m) => m.key === p.key)?.reason }));
  // From the first day with install ads: before it there is nothing to draw.
  const first = days.findIndex((d) => d.costPerInstall !== null);
  const shown = first === -1 ? [] : days.slice(first);
  // A platform that couldn't be read is worth its row: it says why.
  // Ads whose installs the platform can't see, e.g. Meta's for Android: they make the others look expensive.
  const unseen = phones.flatMap((p) => p.networks.filter((n) => n.spend && n.installs === 0).map((n) => ({ ...n, phone: p.label })));
  const nothing = !installSpend && !t.ads && !t.clicksSpend && !missing.length;

  return (
    <>
      <PanelHeader
        title={installSpend ? `${spent(installSpend)} on install ads brought ${count(t.ads)} installs` : "No install ads ran in these dates"}
        description={shown.length ? `Cost per install per day${first > 0 ? `, from the first day with install ads (${dayOnly(shown[0].date)})` : ""}` : undefined}
        notes={[
          "Installs are what Google and Meta each count for their own install ads. They are already part of the store downloads, so don’t add them up.",
          "A platform only counts the installs it can track. Spend on ads whose installs it can’t see still counts, which makes its cost per install look higher.",
          "Clicks ads buy visits to our links, not installs, so they are never mixed into the install numbers.",
          ...unseen.map((n) => `${n.label} recorded 0 installs for its ${n.phone} ads, which cost ${spent(n.spend)}. That spend still counts in the costs of ${n.phone} and ${n.label}.`),
          ...(t.paidUsers === null ? [] : [`The overall cost per new user covers ${count(t.paidUsers)} app users who joined on days with install ads.`]),
          "Android and iOS: new users are everyone who joined on days with install ads for that platform, also people who came without an ad. The real ad cost per user is higher.",
        ]}
        href={href}
        page="Ads"
      />
      {nothing ? (
        <NoData>No ads to show for these dates</NoData>
      ) : (
        <PanelBody
          chart={
            shown.length ? (
              <CostChart data={shown.map((d) => ({ date: d.date, cost: d.costPerInstall, spend: d.spend, installs: d.ads }))} />
            ) : (
              <NoData>No cost per install in these dates</NoData>
            )
          }
        >
          <AdCosts phones={phones} networks={platforms.filter((p) => !p.missing)} />
          {platforms.map((p) => p.missing && <p key={p.key} className="text-muted-foreground">{p.label}: {p.missing}</p>)}
          <Facts
            items={[
              {
                label: "Cost per new user, overall",
                value: cost(t.costPerUser),
              },
              { label: "Spent on clicks ads", value: spent(t.clicksSpend) },
            ]}
          />
        </PanelBody>
      )}
    </>
  );
}

type CostColumn = { key: string; label: string; spend: number | null; installs: number | null; users?: number | null; costPerUser?: number | null; costPerInstall: number | null };

/** Two things side by side, a line per number. */
function CostComparison({ columns, withUsers }: { columns: CostColumn[]; withUsers?: boolean }) {
  const rows: { label: string; value: (c: CostColumn) => string; strong?: boolean }[] = [
    { label: "Spent", value: (c) => spent(c.spend) },
    { label: "Installs", value: (c) => count(c.installs) },
    { label: "Cost per install", value: (c) => cost(c.costPerInstall), strong: true },
    ...(withUsers
      ? [
          { label: "New users", value: (c: CostColumn) => count(c.users ?? null) },
          { label: "Cost per new user", value: (c: CostColumn) => cost(c.costPerUser ?? null), strong: true },
        ]
      : []),
  ];
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="h-9 pl-0">
            <span className="sr-only">Number</span>
          </TableHead>
          {columns.map((c) => (
            <TableHead key={c.key} className="h-9 text-right last:pr-0">
              {c.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.label} className="hover:bg-transparent">
            <TableCell className={cn("py-2.5 pl-0", !row.strong && "text-muted-foreground")}>{row.label}</TableCell>
            {columns.map((c) => (
              <TableCell key={c.key} className={cn("py-2.5 text-right tabular-nums last:pr-0", row.strong && "font-semibold")}>
                {row.value(c)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Android against iOS, or Google against Meta: one at a time. The totals are in the panel's title and the strip. */
function AdCosts({
  phones,
  networks,
}: {
  phones: PlatformCost[];
  networks: { key: string; label: string; spend: number | null; installs: number | null }[];
}) {
  const byNetwork = (
    <CostComparison
      columns={networks.map((n) => ({ ...n, costPerInstall: n.spend !== null && n.installs ? n.spend / n.installs : null }))}
    />
  );
  if (!phones.length) return networks.length ? byNetwork : null;
  return (
    <Tabs defaultValue="phones">
      <TabsList aria-label="Compare" className="w-full">
        <TabsTrigger value="phones">Android vs iOS</TabsTrigger>
        <TabsTrigger value="networks">Google vs Meta</TabsTrigger>
      </TabsList>
      <TabsContent value="phones">
        <CostComparison columns={phones} withUsers />
      </TabsContent>
      <TabsContent value="networks">{byNetwork}</TabsContent>
    </Tabs>
  );
}

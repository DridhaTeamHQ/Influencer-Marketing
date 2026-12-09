import { connection } from "next/server";
import { MetaAdsConsoleError } from "@/components/ads/meta-ads-console-error";
import {
  DownloadIcon,
  EyeIcon,
  GaugeIcon,
  MousePointerClickIcon,
  PercentIcon,
  RepeatIcon,
  SmartphoneIcon,
  UsersIcon,
  WalletIcon,
} from "lucide-react";
import { MetaAdsReports } from "@/components/ads/meta-ads-reports";
import { SpendChart } from "@/components/ads/spend-chart";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { FetchNowButton } from "@/components/social/fetch-now-button";
import { NotesInfo } from "@/components/stores/accuracy-badge";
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
  META_LINK_CODE,
  getMetaResults,
  loadMetaAds,
  type AdTotals,
  type MetaAdsReportKey,
  type MetaResults,
} from "@/lib/ads/meta-ads";
import { metaAdsMissingEnv } from "@/lib/ads/meta-ads-sync";
import { percentChange } from "@/lib/analytics";
import { formatNumber, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { ADS_RANGE_KEYS, type StoreRange } from "@/lib/stores/range";
import { errorMessage } from "@/lib/stores/shared";

const TITLE = "Meta Ads";
const DESCRIPTION =
  "Spend and results of our Facebook and Instagram ads, next to the clicks and installs they brought.";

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
const change = (now: number | null, before: number | null) =>
  now !== null && before ? percentChange(now, before) : undefined;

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
}: {
  range: StoreRange;
  report?: MetaAdsReportKey;
}) {
  await connection();
  const missing = metaAdsMissingEnv();
  if (missing.length) return <SetupNeeded missing={missing} />;

  let loaded: Awaited<ReturnType<typeof loadMetaAds>>;
  let results: MetaResults | null;
  try {
    [loaded, results] = await Promise.all([
      loadMetaAds(range),
      getMetaResults(range),
    ]);
  } catch (e) {
    return <SetupNeeded error={errorMessage(e)} />;
  }
  const { allowance } = loaded;
  const rangeParams: Record<string, string> = report
    ? { platform: "meta", report }
    : { platform: "meta" };
  if (!loaded.data || !loaded.fetchedAt) {
    return (
      <div className="space-y-4">
        <PageHeader title={TITLE} description={DESCRIPTION}>
          <FetchNowButton platform="metaAds" {...allowance} />
        </PageHeader>
        <StoreRangeFilter
          range={range}
          basePath={routes.ads}
          params={rangeParams}
          keys={ADS_RANGE_KEYS}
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
  const { account, totals, daily, campaigns } = loaded.data;
  const prev = loaded.partial ? null : loaded.data.prev;
  const money = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: account.currency,
    maximumFractionDigits: 2,
  });
  const fmtMoney = (n: number | null) => (n === null ? "—" : money.format(n));

  // Our side, per day, next to Meta's spend.
  const trackingByDate = new Map(results?.daily.map((day) => [day.date, day]));
  const days = daily.map((d) => ({
    ...d,
    ...(trackingByDate.get(d.date) ?? {
      clicks: 0,
      androidClicks: 0,
      iosClicks: 0,
      installs: null,
    }),
  }));
  const ourClicks = days.reduce((s, d) => s + d.clicks, 0);
  const androidClicks = days.reduce((s, d) => s + d.androidClicks, 0);
  const iosClicks = days.reduce((s, d) => s + d.iosClicks, 0);
  // Installs only count days Google Play has published, so cost per install uses the same days' spend.
  const withInstalls = days.filter((d) => d.installs !== null);
  const installs = withInstalls.reduce((s, d) => s + (d.installs ?? 0), 0);
  const spendWithInstalls = withInstalls.reduce((s, d) => s + d.spend, 0);
  const androidClicksWithInstalls = withInstalls.reduce(
    (s, d) => s + d.androidClicks,
    0,
  );
  const installsThrough = withInstalls.at(-1)?.date;
  const hideInstalls = range.key === "current";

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
        <FetchNowButton platform="metaAds" {...allowance} />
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
          params={rangeParams}
          keys={ADS_RANGE_KEYS}
        />
      </div>

      <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
        Meta Ads reports use saved data from the daily sync or Fetch now. Meta
        reports dates in {account.timezone}. Tracked clicks come from /r/
        {META_LINK_CODE}. Google Play installs use store listing acquisitions
        with utm_source “{results?.playSource || "—"}” (your daily Play UTM
        upload, otherwise Google’s report).
      </p>

      <Section title="From Meta">
        <MoneyCard
          icon={<WalletIcon />}
          accent="ios"
          label="Amount spent"
          now={totals.spend}
          before={prev?.spend ?? null}
          format={fmtMoney}
        />
        <CountCard
          icon={<EyeIcon />}
          accent="android"
          label="Impressions"
          name="impressions"
          totals={totals}
          prev={prev}
          hint="Times the ads were shown"
        />
        <CountCard
          icon={<UsersIcon />}
          accent="others"
          label="Reach"
          name="reach"
          totals={totals}
          prev={prev}
          hint={
            totals.reach == null
              ? "Meta couldn’t return this for these dates yet — try again later"
              : "People who saw the ads at least once"
          }
        />
        <CountCard
          icon={<MousePointerClickIcon />}
          label="Link clicks"
          name="linkClicks"
          totals={totals}
          prev={prev}
          hint="Clicks on the ad’s link, as Meta counts them"
        />
      </Section>

      <Section>
        <StatCard
          icon={<PercentIcon />}
          label="CTR (link)"
          value={pct(ratio(totals.linkClicks, totals.impressions))}
          change={change(
            ratio(totals.linkClicks, totals.impressions),
            ratio(prev?.linkClicks, prev?.impressions),
          )}
          hint="Link clicks ÷ impressions"
        />
        <StatCard
          icon={<MousePointerClickIcon />}
          label="Cost per link click"
          value={fmtMoney(ratio(totals.spend, totals.linkClicks))}
          change={change(
            ratio(totals.spend, totals.linkClicks),
            ratio(prev?.spend, prev?.linkClicks),
          )}
          hint="Spend ÷ link clicks"
        />
        <StatCard
          icon={<GaugeIcon />}
          label="CPM"
          value={fmtMoney(ratio(totals.spend * 1000, totals.impressions))}
          change={change(
            ratio(totals.spend * 1000, totals.impressions),
            prev ? ratio(prev.spend * 1000, prev.impressions) : null,
          )}
          hint="Cost per 1,000 impressions"
        />
        <StatCard
          icon={<RepeatIcon />}
          label="Frequency"
          value={ratio(totals.impressions, totals.reach)?.toFixed(2) ?? "—"}
          hint={
            totals.reach == null
              ? "Meta couldn’t return this for these dates yet — try again later"
              : "Times each person saw the ads, on average"
          }
        />
      </Section>

      {results ? (
        <Section title="What the ads brought">
          <StatCard
            icon={<MousePointerClickIcon />}
            accent="ios"
            label={`Clicks on /r/${META_LINK_CODE}`}
            value={formatNumber(ourClicks)}
            hint={`${formatNumber(androidClicks)} Android · ${formatNumber(iosClicks)} iOS · counted by us, bots left out`}
          />
          {/* "Current" runs past Google Play's latest day, so install numbers would mislead there. */}
          {!hideInstalls && (
            <>
              <StatCard
                icon={<DownloadIcon />}
                accent="android"
                label="Google Play Android installs"
                value={installsThrough ? formatNumber(installs) : "—"}
                hint={
                  installsThrough
                    ? `Up to ${shortDate(installsThrough)} (latest Google Play data)`
                    : "No Google Play data for these days yet"
                }
              />
              <StatCard
                icon={<WalletIcon />}
                accent="signups"
                label="Cost per Google Play install"
                value={fmtMoney(ratio(spendWithInstalls, installs))}
                hint={
                  installsThrough
                    ? `${money.format(spendWithInstalls)} spent ÷ ${formatNumber(installs)} installs, same days`
                    : undefined
                }
              />
              <StatCard
                icon={<SmartphoneIcon />}
                label="Click → install"
                value={pct(ratio(installs, androidClicksWithInstalls))}
                hint="Android installs ÷ Android clicks, same days"
              />
            </>
          )}
        </Section>
      ) : (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          No /r/{META_LINK_CODE} link found for tracked clicks and Google Play
          installs. Add an influencer with the link name “{META_LINK_CODE}” and
          use that link in your ads.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Spend and Google Play installs</CardTitle>
          <CardDescription>
            Spend per day, and Android installs from the ads on days Google Play
            has published
          </CardDescription>
        </CardHeader>
        <CardContent>
          {totals.spend > 0 ? (
            <SpendChart
              data={days.map((d) => ({
                date: d.date,
                spend: d.spend,
                result: d.installs,
              }))}
              currency={account.currency}
              resultLabel="Google Play installs"
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">
              No spend in these dates
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Campaigns</CardTitle>
          <CardDescription>
            {loaded.campaignsPartial
              ? "Campaign coverage is incomplete for these dates. Showing available saved rows."
              : "Campaigns that ran in these dates, most spent first."}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {campaigns.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Campaign</TableHead>
                  <TableHead className="text-right">Spent</TableHead>
                  <TableHead className="text-right">Impressions</TableHead>
                  <TableHead className="text-right">Reach</TableHead>
                  <TableHead className="text-right">Link clicks</TableHead>
                  <TableHead className="text-right">CTR</TableHead>
                  <TableHead className="pr-6 text-right">
                    Cost per click
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell
                      className="max-w-72 truncate pl-6 font-medium"
                      title={c.name}
                    >
                      {c.name}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money.format(c.spend)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(c.impressions)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.reach == null ? "—" : formatNumber(c.reach)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(c.linkClicks)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {pct(ratio(c.linkClicks, c.impressions))}
                    </TableCell>
                    <TableCell className="pr-6 text-right tabular-nums">
                      {fmtMoney(ratio(c.spend, c.linkClicks))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No campaigns ran in these dates
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Day by day</CardTitle>
          <CardDescription>
            Newest first. “—” means the source report has no value for that day.
          </CardDescription>
        </CardHeader>
        <CardContent className="max-h-[28rem] overflow-y-auto px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Day</TableHead>
                <TableHead className="text-right">Spent</TableHead>
                <TableHead className="text-right">Link clicks (Meta)</TableHead>
                <TableHead className="text-right">Clicks (ours)</TableHead>
                <TableHead className="text-right">
                  Google Play installs
                </TableHead>
                <TableHead className="pr-6 text-right">
                  <span className="inline-flex items-center gap-1">
                    Google Play cost per install
                    <NotesInfo
                      label="How Google Play cost per install is worked out"
                      notes={[
                        "Spent that day (from Meta) ÷ Google Play installs that day. Example: ₹1,099.11 ÷ 10 installs = ₹109.91.",
                        "Worked out here, not reported by Meta. Installs are Google Play store listing acquisitions that came through the ad link’s UTM.",
                        "Only Android installs through the link count, so it can read higher than the true cost. Meta and Google Play may split days in different timezones, so single days swing; longer ranges are more reliable.",
                        "“—” means Google Play hasn’t published that day yet.",
                      ]}
                    />
                  </span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...days].reverse().map((d) => (
                <TableRow key={d.date}>
                  <TableCell className="pl-6">{shortDate(d.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {money.format(d.spend)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(d.linkClicks)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(d.clicks)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {d.installs === null ? "—" : formatNumber(d.installs)}
                  </TableCell>
                  <TableCell className="pr-6 text-right tabular-nums">
                    {d.installs === null
                      ? "—"
                      : fmtMoney(ratio(d.spend, d.installs))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <MetaAdsReports
        range={range}
        report={report}
        currency={account.currency}
      />
    </div>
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
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

type Accent = "primary" | "android" | "ios" | "others" | "signups";

function CountCard({
  name,
  totals,
  prev,
  ...props
}: {
  name: keyof AdTotals;
  totals: AdTotals;
  prev: AdTotals | null;
  icon: React.ReactNode;
  accent?: Accent;
  label: string;
  hint?: string;
}) {
  const count = totals[name];
  return (
    <StatCard
      {...props}
      value={count == null ? "—" : formatNumber(count)}
      change={change(count, prev?.[name] ?? null)}
    />
  );
}

function MoneyCard({
  now,
  before,
  format,
  ...props
}: {
  now: number;
  before: number | null;
  format: (n: number) => string;
  icon: React.ReactNode;
  accent?: Accent;
  label: string;
}) {
  return (
    <StatCard
      {...props}
      value={format(now)}
      change={change(now, before)}
      hint={before == null ? undefined : `${format(before)} the period before`}
    />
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

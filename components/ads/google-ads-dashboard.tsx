import { connection } from "next/server";
import {
  DownloadIcon,
  EyeIcon,
  GaugeIcon,
  MousePointerClickIcon,
  PercentIcon,
  SmartphoneIcon,
  TargetIcon,
  WalletIcon,
} from "lucide-react";
import { SpendChart } from "@/components/ads/spend-chart";
import { StatCard } from "@/components/analytics/stat-card";
import { PageHeader } from "@/components/page-header";
import { StaleNotice } from "@/components/social/stale-notice";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LinkResults } from "@/lib/ads/link-results";
import {
  CHANNEL_LABELS,
  CUSTOMER_STATUS,
  GOOGLE_ADS_SCOPE,
  GOOGLE_LINK_CODE,
  INSTALL_CATEGORY,
  getGoogleResults,
  googleAdsMissingEnv,
  loadGoogleAds,
  type GoogleTotals,
} from "@/lib/ads/google-ads";
import { percentChange } from "@/lib/analytics";
import { formatNumber, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { ADS_RANGE_KEYS, ADS_RANGE_LABELS, type StoreRange } from "@/lib/stores/range";
import { errorMessage } from "@/lib/stores/shared";

const TITLE = "Google Ads";
const DESCRIPTION = "Spend and results of our Google ads (Search, YouTube, App and more), next to the clicks and installs they brought.";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** a ÷ b, or null when b is 0. */
const ratio = (a: number, b: number) => (b ? a / b : null);
const pct = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(2)}%`);
const change = (now: number | null, before: number | null) => (now !== null && before ? percentChange(now, before) : undefined);
/** Google splits conversions between clicks (data-driven attribution), so they can have decimals. */
const conv = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const titleCase = (value: string) => value.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function GoogleAdsDashboardSkeleton() {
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

export async function GoogleAdsDashboard({ range }: { range: StoreRange }) {
  await connection();
  const missing = googleAdsMissingEnv();
  if (missing.length) return <SetupNeeded missing={missing} />;

  let loaded: Awaited<ReturnType<typeof loadGoogleAds>>;
  let results: LinkResults | null;
  try {
    [loaded, results] = await Promise.all([loadGoogleAds(range), getGoogleResults(range)]);
  } catch (e) {
    return <SetupNeeded error={errorMessage(e)} />;
  }
  const { account, totals, prev, daily, campaigns, actions } = loaded.data;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: account.currency, maximumFractionDigits: 2 });
  const fmtMoney = (n: number | null) => (n === null ? "—" : money.format(n));

  const installActions = actions.filter((a) => a.category === INSTALL_CATEGORY);
  const googleInstalls = installActions.reduce((s, a) => s + a.conversions, 0);

  // Our /r/google link, per day, next to Google's numbers.
  // Both sides have `clicks`, so ours is kept apart as `linkClicks`.
  const days = daily.map((d, i) => {
    const ours = results?.daily[i];
    return { ...d, linkClicks: ours?.clicks ?? 0, androidClicks: ours?.androidClicks ?? 0, iosClicks: ours?.iosClicks ?? 0, installs: ours?.installs ?? null };
  });
  const ourClicks = days.reduce((s, d) => s + d.linkClicks, 0);
  const androidClicks = days.reduce((s, d) => s + d.androidClicks, 0);
  const iosClicks = days.reduce((s, d) => s + d.iosClicks, 0);
  const withInstalls = days.filter((d) => d.installs !== null);
  const playInstalls = withInstalls.reduce((s, d) => s + (d.installs ?? 0), 0);
  const androidClicksWithInstalls = withInstalls.reduce((s, d) => s + d.androidClicks, 0);
  const installsThrough = withInstalls.at(-1)?.date;
  // "Current" runs past Google Play's latest day, so install numbers would mislead there.
  const showInstalls = range.key !== "current";

  return (
    <div className="space-y-6">
      <PageHeader
        title={TITLE}
        description={
          <>
            {account.name} · {account.currency} · Updated {timeAgo(loaded.fetchedAt)}
          </>
        }
      >
        {account.status !== "ENABLED" && <Badge variant="destructive">{CUSTOMER_STATUS[account.status] ?? titleCase(account.status)}</Badge>}
      </PageHeader>

      <StaleNotice error={loaded.error} fetchedAt={loaded.fetchedAt} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {shortDate(range.from)} – {shortDate(range.to)}
          <span className="ml-2 text-sm font-normal text-muted-foreground">{range.days} days</span>
        </h2>
        <StoreRangeFilter range={range} basePath={routes.ads} params={{ platform: "google" }} keys={ADS_RANGE_KEYS} labels={ADS_RANGE_LABELS} />
      </div>

      <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
        Spend, impressions, clicks and conversions come from Google Ads, in the account’s time zone
        {account.timezone ? ` (${account.timezone})` : ""}, read again every hour; Google itself can be up to 3 hours behind.
        Conversions are what the account counts as conversions (for App campaigns, usually installs). Clicks below are counted by our
        /r/{GOOGLE_LINK_CODE} link, for ads that open a web link; App campaigns go straight to Google Play and only show in Google’s numbers.
      </p>

      <Section title="From Google Ads">
        <MoneyCard icon={<WalletIcon />} accent="ios" label="Amount spent" now={totals.cost} before={prev.cost} format={fmtMoney} />
        <CountCard icon={<EyeIcon />} accent="android" label="Impressions" name="impressions" totals={totals} prev={prev} hint="Times the ads were shown" />
        <CountCard icon={<MousePointerClickIcon />} accent="others" label="Clicks" name="clicks" totals={totals} prev={prev} hint="Clicks on the ads, as Google counts them" />
        <StatCard
          icon={<PercentIcon />}
          label="CTR"
          value={pct(ratio(totals.clicks, totals.impressions))}
          change={change(ratio(totals.clicks, totals.impressions), ratio(prev.clicks, prev.impressions))}
          hint="Clicks ÷ impressions"
        />
      </Section>

      <Section>
        <StatCard
          icon={<MousePointerClickIcon />}
          label="Average cost per click"
          invert
          value={fmtMoney(ratio(totals.cost, totals.clicks))}
          change={change(ratio(totals.cost, totals.clicks), ratio(prev.cost, prev.clicks))}
          hint="Spend ÷ clicks"
        />
        <StatCard
          icon={<GaugeIcon />}
          label="CPM"
          invert
          value={fmtMoney(ratio(totals.cost * 1000, totals.impressions))}
          change={change(ratio(totals.cost * 1000, totals.impressions), ratio(prev.cost * 1000, prev.impressions))}
          hint="Cost per 1,000 impressions"
        />
        <StatCard
          icon={<TargetIcon />}
          accent="signups"
          label="Conversions"
          value={conv.format(totals.conversions)}
          change={change(totals.conversions, prev.conversions)}
          hint={installActions.length ? `${conv.format(googleInstalls)} of them app installs` : "As counted in Google Ads"}
        />
        <StatCard
          icon={<WalletIcon />}
          label="Cost per conversion"
          invert
          value={fmtMoney(ratio(totals.cost, totals.conversions))}
          change={change(ratio(totals.cost, totals.conversions), ratio(prev.cost, prev.conversions))}
          hint="Spend ÷ conversions"
        />
      </Section>

      {results ? (
        <Section title={`What /r/${GOOGLE_LINK_CODE} brought`}>
          <StatCard
            icon={<MousePointerClickIcon />}
            accent="ios"
            label={`Clicks on /r/${GOOGLE_LINK_CODE}`}
            value={formatNumber(ourClicks)}
            hint={`${formatNumber(androidClicks)} Android · ${formatNumber(iosClicks)} iOS · counted by us, bots left out`}
          />
          {showInstalls && (
            <>
              <StatCard
                icon={<DownloadIcon />}
                accent="android"
                label="Android installs"
                value={installsThrough ? formatNumber(playInstalls) : "—"}
                hint={
                  installsThrough
                    ? `utm_source “${results.playSource || "—"}”, up to ${shortDate(installsThrough)} (latest Google Play data)`
                    : "No Google Play data for these days yet"
                }
              />
              <StatCard
                icon={<SmartphoneIcon />}
                label="Click → install"
                value={pct(ratio(playInstalls, androidClicksWithInstalls))}
                hint="Android installs ÷ Android clicks, same days"
              />
            </>
          )}
        </Section>
      ) : (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          No /r/{GOOGLE_LINK_CODE} link yet. Only needed for ads that open a web link (Search, Display, YouTube): add an
          influencer with the link name “{GOOGLE_LINK_CODE}” and use that link as the ad’s final URL to see its clicks and
          installs here. App campaigns don’t need it.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Spend and conversions</CardTitle>
          <CardDescription>Spend per day, and Google Ads conversions credited to that day’s ad clicks</CardDescription>
        </CardHeader>
        <CardContent>
          {totals.cost > 0 ? (
            <SpendChart
              data={days.map((d) => ({ date: d.date, spend: d.cost, conversions: d.conversions }))}
              currency={account.currency}
              lines={[{ key: "conversions", label: "Conversions" }]}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">No spend in these dates</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Campaigns</CardTitle>
          <CardDescription>Campaigns that ran in these dates, most spent first</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {campaigns.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Campaign</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Spent</TableHead>
                  <TableHead className="text-right">Impressions</TableHead>
                  <TableHead className="text-right">Clicks</TableHead>
                  <TableHead className="text-right">CTR</TableHead>
                  <TableHead className="text-right">Avg. CPC</TableHead>
                  <TableHead className="text-right">Conversions</TableHead>
                  <TableHead className="pr-6 text-right">Cost / conv.</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="max-w-72 pl-6">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium" title={c.name}>
                          {c.name}
                        </span>
                        {c.status && c.status !== "ENABLED" && (
                          <Badge variant="outline" className="shrink-0">
                            {titleCase(c.status)}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{CHANNEL_LABELS[c.channel] ?? titleCase(c.channel || "—")}</TableCell>
                    <TableCell className="text-right tabular-nums">{money.format(c.cost)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(c.impressions)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(c.clicks)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pct(ratio(c.clicks, c.impressions))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMoney(ratio(c.cost, c.clicks))}</TableCell>
                    <TableCell className="text-right tabular-nums">{conv.format(c.conversions)}</TableCell>
                    <TableCell className="pr-6 text-right tabular-nums">{fmtMoney(ratio(c.cost, c.conversions))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No campaigns ran in these dates</p>
          )}
        </CardContent>
      </Card>

      {actions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Conversions by action</CardTitle>
            <CardDescription>
              What the conversions were. “All conversions” also counts actions not set as a goal in Google Ads.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Action</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Conversions</TableHead>
                  <TableHead className="pr-6 text-right">All conversions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {actions.map((a) => (
                  <TableRow key={`${a.name}:${a.category}`}>
                    <TableCell className="max-w-72 truncate pl-6 font-medium" title={a.name}>
                      {a.name}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {a.category === INSTALL_CATEGORY ? "App install" : titleCase(a.category || "—")}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{conv.format(a.conversions)}</TableCell>
                    <TableCell className="pr-6 text-right tabular-nums">{conv.format(a.allConversions)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Day by day</CardTitle>
          <CardDescription>
            Newest first.{results ? " Android installs show “—” until Google Play has that day." : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="max-h-[28rem] overflow-y-auto px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Day</TableHead>
                <TableHead className="text-right">Spent</TableHead>
                <TableHead className="text-right">Impressions</TableHead>
                <TableHead className="text-right">Clicks (Google)</TableHead>
                <TableHead className={results ? "text-right" : "pr-6 text-right"}>Conversions</TableHead>
                {results && (
                  <>
                    <TableHead className="text-right">Clicks (ours)</TableHead>
                    <TableHead className="pr-6 text-right">Android installs</TableHead>
                  </>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...days].reverse().map((d) => (
                <TableRow key={d.date}>
                  <TableCell className="pl-6">{shortDate(d.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money.format(d.cost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(d.impressions)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(d.clicks)}</TableCell>
                  <TableCell className={results ? "text-right tabular-nums" : "pr-6 text-right tabular-nums"}>
                    {conv.format(d.conversions)}
                  </TableCell>
                  {results && (
                    <>
                      <TableCell className="text-right tabular-nums">{formatNumber(d.linkClicks)}</TableCell>
                      <TableCell className="pr-6 text-right tabular-nums">
                        {d.installs === null ? "—" : formatNumber(d.installs)}
                      </TableCell>
                    </>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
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

type Accent = "primary" | "android" | "ios" | "others" | "signups";

function CountCard({
  name,
  totals,
  prev,
  ...props
}: {
  name: keyof GoogleTotals;
  totals: GoogleTotals;
  prev: GoogleTotals;
  icon: React.ReactNode;
  accent?: Accent;
  label: string;
  hint?: string;
}) {
  return <StatCard {...props} value={formatNumber(totals[name])} change={change(totals[name], prev[name])} />;
}

function MoneyCard({
  now,
  before,
  format,
  ...props
}: {
  now: number;
  before: number;
  format: (n: number) => string;
  icon: React.ReactNode;
  accent?: Accent;
  label: string;
}) {
  return <StatCard {...props} value={format(now)} change={change(now, before)} hint={`${format(before)} the period before`} />;
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{children}</code>
);

function SetupNeeded({ missing, error }: { missing?: string[]; error?: string }) {
  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <Card>
        <CardHeader>
          <CardTitle>{error ? "Couldn’t read the Google Ads account" : "Connect Google Ads"}</CardTitle>
          <CardDescription>
            {error ??
              "Read-only access to the ad account. Uses the same Google Cloud project and OAuth client as the YouTube page. Developer tokens are no longer needed."}
          </CardDescription>
          <CardAction>
            <Badge variant="outline">Not connected</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
            <li>
              console.cloud.google.com → the project with the YouTube OAuth client → APIs &amp; Services → Library → enable
              “Google Ads API”.
            </li>
            <li>
              Google Ads API → Overview (console.cloud.google.com/google/ads-apis/overview) → Upgrade access level → apply for
              “Explorer”. Usually approved on its own; without it Google only answers for test accounts. A project on the
              Cloud free trial is turned down: upgrade its billing account first.
            </li>
            <li>
              Google Auth Platform → Data access → Add or remove scopes → add <Code>{GOOGLE_ADS_SCOPE}</Code>. Then Audience →
              make sure it’s “In production” (Publish app), not “Testing”. In Testing, the token below stops working after 7
              days.
            </li>
            <li>
              Google Auth Platform → Clients → the OAuth client (Web application) → add the redirect URI{" "}
              <Code>https://developers.google.com/oauthplayground</Code>.
            </li>
            <li>
              Open developers.google.com/oauthplayground → gear icon → “Use your own OAuth credentials” → paste the client ID
              and secret. In step 1 type the scope <Code>{GOOGLE_ADS_SCOPE}</Code>, Authorize, and sign in with a Google login
              that can see the ad account (Google asks it to use a passkey; on “Google hasn’t verified this app” click Advanced →
              Go to …). Step 2 → “Exchange authorization code for tokens” → copy the refresh token.
            </li>
            <li>
              In Google Ads, copy the ad account’s ID (top right, like 123-456-7890). If that login reaches it through a manager
              account, also copy the manager account’s ID.
            </li>
          </ol>
          <p className="text-muted-foreground">
            Then set <Code>GOOGLE_ADS_REFRESH_TOKEN</Code> and <Code>GOOGLE_ADS_CUSTOMER_ID</Code> (and{" "}
            <Code>GOOGLE_ADS_LOGIN_CUSTOMER_ID</Code> for a manager account) in .env and in Vercel, and restart the server.{" "}
            <Code>GOOGLE_OAUTH_CLIENT_ID</Code> and <Code>GOOGLE_OAUTH_CLIENT_SECRET</Code> are the ones already used for YouTube.
          </p>
          {missing && missing.length > 0 && <p className="text-xs text-muted-foreground">Still empty: {missing.join(", ")}</p>}
        </CardContent>
      </Card>
    </>
  );
}

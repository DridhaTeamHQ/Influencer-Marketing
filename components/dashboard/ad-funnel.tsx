import { dailySnapshot } from "@/lib/dashboard/snapshot";
import { cost, count, spent } from "@/components/app-users/daily-table";
import { NoData, PanelHeader, PanelLoading } from "@/components/dashboard/parts";
import { Section, SideTabs } from "@/components/dashboard/side-tabs";
import { RetentionDate } from "@/components/dashboard/retention-date";
import type { AdFunnel } from "@/lib/dashboard/ad-funnel";
import Link from "next/link";
import { getRetentionWindows } from "@/lib/dashboard/retention";
import { routes } from "@/lib/routes";
import type { StoreRange } from "@/lib/stores/range";
import { dbDate } from "@/lib/stores/shared";

const LABEL = "Ad funnel";

const STEPS = [
  { key: "impressions", label: "Impressions" },
  { key: "clicks", label: "Clicks" },
  { key: "installs", label: "Installs" },
  { key: "registered", label: "Registered users" },
] as const;

/** What a step cost, beside its count; the first one has the whole budget. */
function costOf(f: AdFunnel, step: (typeof STEPS)[number]["key"]): { label: string; value: string } | null {
  if (step === "impressions") return f.spend === null ? null : { label: "Budget spent", value: spent(f.spend) };
  if (step === "clicks") return f.spend && f.clicks ? { label: "Cost per click", value: cost(f.spend / f.clicks) } : null;
  if (step === "installs") return f.costPerInstall === null ? null : { label: "Cost per install", value: cost(f.costPerInstall) };
  if (step !== "registered" || f.costPerUser === null) return null;
  return { label: "Cost per registered user", value: `${f.registeredAtMost ? "From " : ""}${cost(f.costPerUser)}` };
}

/** How much narrower the funnel gets with each step, in % of its width. The shape is fixed: drawn to scale, all but the first step would be a hairline. */
const NARROWING = 11;

function FunnelBand({ index, children }: { index: number; children: React.ReactNode }) {
  const top = (index * NARROWING) / 2;
  const bottom = top + NARROWING / 2;
  return (
    <div
      aria-hidden
      className="@container flex min-h-14 items-center justify-center self-stretch bg-[#2f62e6] text-center font-medium text-white"
      style={{ clipPath: `polygon(${top}% 0, ${100 - top}% 0, ${100 - bottom}% 100%, ${bottom}% 100%)` }}
    >
      {children}
    </div>
  );
}

/** Small shares keep enough decimals to not read as 0. */
const share = (part: number, whole: number) => {
  const p = (part / whole) * 100;
  return `${p.toFixed(p >= 10 || p === 0 ? 0 : p >= 1 ? 1 : 2)}%`;
};

export function AdFunnelLoading() {
  return (
    <Section label={LABEL}>
      <PanelLoading />
    </Section>
  );
}

/** From seeing an ad to using the app, for Meta or Google: the buttons beside it pick which. Steps nobody counts are left out. */
export async function AdFunnelSection({ funnels, href, dates, today }: { today: string; funnels: Promise<AdFunnel[]>; href: string; dates: StoreRange }) {
  const [list, play, apple] = await Promise.all([
    funnels,
    dailySnapshot(today, `retention:GOOGLE_PLAY:${dates.to}`, () => getRetentionWindows("GOOGLE_PLAY", dates.to, 7)),
    dailySnapshot(today, `retention:APP_STORE:${dates.to}`, () => getRetentionWindows("APP_STORE", dates.to, 7)),
  ]);
  return (
    <Section label={LABEL}>
      <PanelHeader
        title="From ad to registered user"
        description="How many are left after each step, and what each one cost"
        notes={[
          "Only install ads. Impressions are the times the ads were shown, so one person can count more than once.",
          "Installs are what the ad platform itself credits to its ads, and so are Meta’s registered users. Google reports no registered users.",
          "Clicks are Meta’s link clicks and Google’s clicks on the ads.",
          "Each cost is the budget spent divided by that step.",
          "The percentage is the part of the step before it.",
          "Both rows sum Day 7 returns through each store’s latest report. The last 15 days include the last 7. Play measures from first open. Apple measures from download and only includes shared analytics. A device may appear in multiple Apple report rows.",
          "The funnel’s shape is fixed, not to scale.",
        ]}
        href={href}
        page="Ads"
      />
      <SideTabs
        label="Ad platform"
        items={list.map((f) => ({ key: f.key, label: f.label, content: f.missing ? <NoData>{f.missing}</NoData> : <Funnel funnel={f} /> }))}
      >
        {([7, 15] as const).map((length, index) => (
            <div key={length} className="mt-1 grid grid-cols-[minmax(0,1fr)_10.5rem] items-center gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-6">
              <FunnelBand index={STEPS.length + index}>
                <span className="text-xs @[15rem]:hidden">{length}d</span>
                <span className="hidden leading-tight @[15rem]:inline">Day 7 retention<br />Last {length} days</span>
              </FunnelBand>
              <div className="grid items-center gap-x-4 gap-y-2 py-1 lg:grid-cols-2 lg:py-0">
                <h3 className="text-xs font-semibold lg:sr-only">Day 7 retention · Last {length} days</h3>
                <StoreWeek label="Play Store" week={play[length]} />
                <StoreWeek label="App Store" week={apple[length]} />
              </div>
            </div>
        ))}
        <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <span>All channels, including organic</span>
          <Link href={`${routes.storesImport}?section=retention`} className="underline underline-offset-4">Import Play CSV</Link>
        </div>
      </SideTabs>
    </Section>
  );
}

const dateLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function StoreWeek({ label, week }: { label: string; week: Awaited<ReturnType<typeof getRetentionWindows>>[7] }) {
  return (
    <div className="text-xs text-muted-foreground">
      <div className="flex items-center gap-1 font-medium text-foreground">
        {label}
        {week && <RetentionDate store={label} range={dateLabel.formatRange(dbDate(week.start), dbDate(week.end))} />}
      </div>
      {week ? (
        <>
          <p className="flex flex-wrap items-baseline gap-x-1">
            <strong className="text-lg leading-tight font-semibold text-foreground tabular-nums">{count(week.devices)}</strong>
            {week.chartEstimate ? "Chart estimate" : label === "App Store" ? "Opt-in estimate" : "devices"}
          </p>
          {week.days < week.length && <p>{week.days} of {week.length} days reported</p>}
        </>
      ) : <p>No report by this date</p>}
    </div>
  );
}

function Funnel({ funnel }: { funnel: AdFunnel }) {
  const steps = STEPS.flatMap(({ key, label }) => {
    const value = funnel[key];
    return value === null ? [] : [{ key, label, value }];
  });
  if (!funnel.impressions && !funnel.installs) return <NoData>No install ads in these dates</NoData>;
  return (
    <>
      <ol className="space-y-1">
        {steps.map((step, i) => {
          const before = steps[i - 1];
          const price = costOf(funnel, step.key);
          return (
            <li key={step.key} className="grid grid-cols-[minmax(0,1fr)_10.5rem] items-center gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-6">
              <FunnelBand index={i}>
                <span className="hidden lg:inline">{step.label}</span>
              </FunnelBand>
              <div className="grid gap-x-4 gap-y-1 py-1.5 lg:grid-cols-2 lg:py-0">
                <div>
                  <p className="text-xs text-muted-foreground lg:sr-only">{step.label}</p>
                  <p className="text-lg leading-tight font-semibold tabular-nums">
                    {step.key === "registered" && funnel.registeredAtMost && "Up to "}
                    {count(step.value)}
                  </p>
                  {before?.value ? (
                    <p className="text-xs text-muted-foreground">
                      {share(step.value, before.value)} of {before.label.toLowerCase()}
                    </p>
                  ) : null}
                </div>
                {price && (
                  <div className="flex flex-wrap items-baseline gap-x-1.5 lg:block">
                    <p className="font-semibold tabular-nums lg:text-lg lg:leading-tight">{price.value}</p>
                    <p className="text-xs text-muted-foreground">{price.label}</p>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {funnel.registeredAtMost && funnel.registered !== null && (
        <p className="mt-4 text-xs text-muted-foreground">
          Google reports no registered users, so this counts everyone who joined on Android on its ad days. Some came without an ad: the real number is
          lower and the real cost higher.
        </p>
      )}
    </>
  );
}

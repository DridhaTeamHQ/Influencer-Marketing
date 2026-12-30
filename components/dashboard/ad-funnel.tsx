import { cost, count, spent } from "@/components/app-users/daily-table";
import { NoData, PanelHeader, PanelLoading } from "@/components/dashboard/parts";
import { Section, SideTabs } from "@/components/dashboard/side-tabs";
import type { AdFunnel } from "@/lib/dashboard/ad-funnel";

const LABEL = "Ad funnel";

const STEPS = [
  { key: "impressions", label: "Impressions" },
  { key: "clicks", label: "Clicks" },
  { key: "installs", label: "Installs" },
  { key: "registered", label: "Registered users" },
  { key: "day7", label: "Day 7 retention" },
  { key: "day30", label: "Day 30 retention" },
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
export async function AdFunnelSection({ funnels, href }: { funnels: Promise<AdFunnel[]>; href: string }) {
  const list = await funnels;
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
          "Only steps with a real count are shown: nothing records yet who still uses the app 7 or 30 days after an ad.",
          "The funnel’s shape is fixed, not to scale.",
        ]}
        href={href}
        page="Ads"
      />
      <SideTabs
        label="Ad platform"
        items={list.map((f) => ({ key: f.key, label: f.label, content: f.missing ? <NoData>{f.missing}</NoData> : <Funnel funnel={f} /> }))}
      />
    </Section>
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
          // Each step starts as wide as the one above ends.
          const [top, bottom] = [(i * NARROWING) / 2, ((i + 1) * NARROWING) / 2];
          return (
            <li key={step.key} className="grid grid-cols-[minmax(0,1fr)_10.5rem] items-center gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-6">
              <div
                aria-hidden
                className="flex min-h-14 items-center justify-center self-stretch bg-[#2f62e6] text-center font-medium text-white"
                style={{ clipPath: `polygon(${top}% 0, ${100 - top}% 0, ${100 - bottom}% 100%, ${bottom}% 100%)` }}
              >
                <span className="hidden lg:inline">{step.label}</span>
              </div>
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

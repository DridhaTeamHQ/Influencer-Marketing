"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";
import { SignupsChart } from "@/components/app-users/signups-chart";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type SignupDay = {
  date: string;
  /** First-time downloads; null while the store hasn't published the day. `downloads` needs both stores. */
  downloads: number | null;
  play: number | null;
  apple: number | null;
  users: number | null;
  android: number | null;
  ios: number | null;
  unknown: number | null;
};

const number = new Intl.NumberFormat("en");
const shortDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** Android and iOS in their colors on the other charts. */
const VIEWS = {
  all: { label: "All", downloads: "downloads", users: "users", color: "var(--foreground)" },
  android: { label: "Android", downloads: "play", users: "android", color: "var(--chart-2)" },
  ios: { label: "iOS", downloads: "apple", users: "ios", color: "var(--chart-1)" },
} as const;
type View = keyof typeof VIEWS;

/** Above this many days the shares above the bars would run into each other. */
const MAX_LABELS = 14;

const share = (users: number, downloads: number) => (downloads ? `${Math.round((users / downloads) * 100)}%` : "—");

/** The full bar is the day's downloads, the dark part the people who signed up. */
function RateChart({ days, view }: { days: SignupDay[]; view: View }) {
  const { downloads: downloadsKey, users: usersKey, color } = VIEWS[view];
  // Without the store's number a day would look as if nobody downloaded.
  const data = days.flatMap((d) => {
    const [downloads, users] = [d[downloadsKey], d[usersKey]];
    return downloads === null || users === null ? [] : [{ date: d.date, downloads, users, share: share(users, downloads) }];
  });
  if (!data.length) return <p className="py-16 text-center text-muted-foreground">The stores haven’t published these days yet</p>;

  const total = (key: "downloads" | "users") => data.reduce((s, d) => s + d[key], 0);
  const config = {
    downloads: { label: "Downloads", color: `color-mix(in oklab, ${color} 25%, transparent)` },
    users: { label: "Signed up", color },
  } satisfies ChartConfig;
  return (
    <>
      <p className="mb-3">
        <span className="font-medium tabular-nums">
          {number.format(total("users"))} signed up from {number.format(total("downloads"))} downloads ({share(total("users"), total("downloads"))})
        </span>{" "}
        <span className="text-muted-foreground">
          {data.length > 1 ? `${shortDate(data[0]!.date)} – ${shortDate(data.at(-1)!.date)}` : shortDate(data[0]!.date)}
        </span>
      </p>
      <ChartContainer config={config} className="aspect-auto h-56 w-full">
        <BarChart data={data} margin={{ left: 0, right: 8, top: 20 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDate} />
          {/* A second, hidden axis puts the sign-ups in front of the downloads instead of beside them. */}
          <XAxis xAxisId="front" dataKey="date" hide />
          <YAxis tickLine={false} axisLine={false} width={36} allowDecimals={false} />
          <ChartTooltip
            cursor={{ fill: "var(--muted)" }}
            content={
              <ChartTooltipContent
                className="min-w-44"
                labelFormatter={(v) => shortDate(String(v))}
                formatter={(value, name, item) => (
                  <div className="flex w-full justify-between gap-4">
                    <span className="text-muted-foreground">{config[name as keyof typeof config].label}</span>
                    <span className="font-mono font-medium tabular-nums">
                      {number.format(Number(value))}
                      {name === "users" && ` (${(item.payload as { share: string }).share})`}
                    </span>
                  </div>
                )}
              />
            }
          />
          <Bar dataKey="downloads" fill="var(--color-downloads)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
            {data.length <= MAX_LABELS && <LabelList dataKey="share" position="top" className="fill-muted-foreground text-[11px] tabular-nums" />}
          </Bar>
          <Bar xAxisId="front" dataKey="users" fill="var(--color-users)" maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
      <div className="mt-3 flex justify-center gap-4 text-xs">
        {(["downloads", "users"] as const).map((key) => (
          <span key={key} className="flex items-center gap-1.5">
            <span className="size-2 rounded-[2px]" style={{ backgroundColor: config[key].color }} />
            {config[key].label}
          </span>
        ))}
      </div>
    </>
  );
}

/** Do downloads become sign-ups: all, Android or iOS. The last tab is the sign-ups on their own. */
export function SignupRate({ days, showUnknown }: { days: SignupDay[]; showUnknown: boolean }) {
  const [view, setView] = useState<View | "signups">("all");
  return (
    <>
      <Tabs value={view} onValueChange={(v) => setView(v as View | "signups")} className="mb-4">
        <TabsList aria-label="Chart">
          {(Object.keys(VIEWS) as View[]).map((key) => (
            <TabsTrigger key={key} value={key} className="px-2.5">
              {VIEWS[key].label}
            </TabsTrigger>
          ))}
          <TabsTrigger value="signups" className="px-2.5">
            Sign-ups only
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {view === "signups" ? (
        <SignupsChart className="h-64" data={days} showUnknown={showUnknown} />
      ) : (
        <RateChart days={days} view={view} />
      )}
    </>
  );
}

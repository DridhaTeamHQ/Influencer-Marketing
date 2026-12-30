"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

const shortDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** `partial`: the downloads of a day one store hasn't published yet, instead of `play` and `apple`. */
export type DownloadsDay = { date: string; play: number | null; apple: number | null; partial: number | null };

/** Google Play and the App Store have the colors of Android and iOS on the other charts. */
const downloadsConfig = {
  play: { label: "Google Play", color: "var(--chart-2)" },
  apple: { label: "App Store", color: "var(--chart-1)" },
  partial: { label: "One store still missing", color: "color-mix(in oklab, var(--muted-foreground) 45%, transparent)" },
} satisfies ChartConfig;

/**
 * Downloads per day, both stores stacked. Days that only one store has published are grey: in the
 * stores' colors they would look like a sudden drop.
 */
export function DownloadsChart({ data }: { data: DownloadsDay[] }) {
  const partial = data.some((d) => d.partial !== null);
  // A gap between the stores while there's room; on a long range it would hide the thin bars.
  const gap = data.length <= 31 ? 1 : 0;
  return (
    <ChartContainer config={downloadsConfig} className="aspect-auto h-64 w-full">
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDate} />
        <YAxis tickLine={false} axisLine={false} width={36} allowDecimals={false} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)" }}
          content={<ChartTooltipContent className="min-w-44" labelFormatter={(v) => shortDate(String(v))} />}
        />
        <Bar dataKey="play" stackId="downloads" fill="var(--color-play)" stroke="var(--card)" strokeWidth={gap} maxBarSize={28} isAnimationActive={false} />
        <Bar
          dataKey="apple"
          stackId="downloads"
          fill="var(--color-apple)"
          stroke="var(--card)"
          strokeWidth={gap}
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
          isAnimationActive={false}
        />
        {partial && (
          <Bar
            dataKey="partial"
            stackId="downloads"
            fill="var(--color-partial)"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
        )}
        {/* In the order of the stack, not by name. */}
        <ChartLegend itemSorter={null} content={<ChartLegendContent />} />
      </BarChart>
    </ChartContainer>
  );
}

export type CostDay = { date: string; cost: number | null; spend: number | null; installs: number | null };

const costConfig = { cost: { label: "Cost per install", color: "var(--foreground)" } } satisfies ChartConfig;
const rupees = (digits: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits });
const [wholeRupees, exactRupees] = [rupees(0), rupees(2)];
const installsFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

/** What one install cost per day; hovering a day also shows the spend and installs behind it. */
export function CostChart({ data }: { data: CostDay[] }) {
  return (
    <ChartContainer config={costConfig} className="aspect-auto h-64 w-full">
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="fill-cost" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-cost)" stopOpacity={0.15} />
            <stop offset="100%" stopColor="var(--color-cost)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDate} />
        <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => wholeRupees.format(v)} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              className="min-w-44"
              labelFormatter={(v) => shortDate(String(v))}
              formatter={(_value, _name, item) => {
                const day = item.payload as CostDay;
                const rows = [
                  ["Cost per install", day.cost === null ? "—" : exactRupees.format(day.cost)],
                  ["Spent", day.spend === null ? "—" : wholeRupees.format(day.spend)],
                  ["Installs", day.installs === null ? "—" : installsFormat.format(day.installs)],
                ];
                return (
                  <div className="grid w-full gap-1">
                    {rows.map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="font-mono font-medium tabular-nums">{value}</span>
                      </div>
                    ))}
                  </div>
                );
              }}
            />
          }
        />
        <Area
          dataKey="cost"
          type="monotone"
          stroke="var(--color-cost)"
          strokeWidth={2}
          fill="url(#fill-cost)"
          // A dot per day while there's room, so a day with no neighbours still shows.
          dot={data.length <= 31 ? { r: 3, fill: "var(--color-cost)", fillOpacity: 1, strokeWidth: 0 } : false}
          activeDot={{ r: 5 }}
          connectNulls={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

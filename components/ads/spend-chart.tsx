"use client";

import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";

const shortDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });
const longDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** One line of what the spend brought (installs from one store, conversions): its key in the data, and its name. */
export type ResultLine = { key: string; label: string };

/** A day's spend, and one value per result line (by its key); null when not known yet. */
export type SpendDay = { date: string; spend: number; [result: string]: string | number | null };

/** Line colours in order; the spend bars use --chart-1. */
const LINE_COLORS = ["var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];
/** Colours of stacked spend bars, one per platform. */
const BAR_COLORS = ["var(--chart-1)", "var(--chart-5)"];

/**
 * Spend per day (bars, left axis) and what it brought (one line per result, right axis), e.g. Google
 * Play and App Store installs as separate lines. Used by the Meta Ads, Google Ads and Overview pages.
 * `bars` splits the spend into stacked bars (one per platform), read from those keys instead of `spend`.
 */
export function SpendChart({
  data,
  currency,
  lines,
  bars = [{ key: "spend", label: "Spend" }],
}: {
  data: SpendDay[];
  currency: string;
  lines: ResultLine[];
  bars?: ResultLine[];
}) {
  const config: ChartConfig = {
    ...Object.fromEntries(bars.map((bar, i) => [bar.key, { label: bar.label, color: BAR_COLORS[i % BAR_COLORS.length] }])),
    ...Object.fromEntries(lines.map((line, i) => [line.key, { label: line.label, color: LINE_COLORS[i % LINE_COLORS.length] }])),
  };
  const isMoney = new Set(bars.map((bar) => bar.key));
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 });
  // Only the stretch with activity: a long range with a few weeks of ads would squash them to slivers.
  const active = (d: SpendDay) => [...bars, ...lines].some((series) => Number(d[series.key] ?? 0) > 0);
  const first = data.findIndex(active);
  const last = data.findLastIndex(active);
  const shown = first === -1 ? data : data.slice(first, last + 1);
  const trimmed = shown.length < data.length;
  // Few days: wide bars and a dot on each day, so the lines read as day values, not a curve.
  const dots = shown.length <= 31;
  return (
    <div className="space-y-2">
      {trimmed && shown.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Showing {longDate(shown[0].date)} – {longDate(shown.at(-1)!.date)}, the first to last day with spend or results
        </p>
      )}
      <ChartContainer config={config} className="aspect-auto h-72 w-full">
        <ComposedChart data={shown} margin={{ left: 0, right: 0, top: 8 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDate} />
          <YAxis yAxisId="spend" tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => money.format(v)} />
          <YAxis yAxisId="result" orientation="right" tickLine={false} axisLine={false} width={32} allowDecimals={false} />
          <ChartTooltip
            cursor={{ fill: "var(--muted)" }}
            content={
              <ChartTooltipContent
                labelFormatter={(v) => shortDate(String(v))}
                formatter={(value, name) => (
                  <div className="flex w-full items-center justify-between gap-4">
                    <span className="text-muted-foreground">{config[String(name)]?.label ?? name}</span>
                    <span className="font-mono font-medium tabular-nums">
                      {isMoney.has(String(name)) ? money.format(Number(value)) : Number(value).toLocaleString("en", { maximumFractionDigits: 1 })}
                    </span>
                  </div>
                )}
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          {bars.map((bar, i) => (
            <Bar
              key={bar.key}
              yAxisId="spend"
              dataKey={bar.key}
              stackId="spend"
              fill={`var(--color-${bar.key})`}
              radius={i === bars.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
              maxBarSize={72}
            />
          ))}
          {lines.map((line) => (
            <Line
              key={line.key}
              yAxisId="result"
              dataKey={line.key}
              type="monotone"
              stroke={`var(--color-${line.key})`}
              strokeWidth={2}
              dot={dots ? { r: 3, fill: `var(--color-${line.key})`, strokeWidth: 0 } : false}
              activeDot={{ r: 5 }}
              connectNulls={false}
            />
          ))}
        </ComposedChart>
      </ChartContainer>
    </div>
  );
}

"use client";

import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";

const shortDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** `result` is what the spend brought that day (installs, conversions), null when not known yet. */
export type SpendDay = { date: string; spend: number; result: number | null };

/** Spend per day (bars, left axis) and what it brought (line, right axis). Used by the Meta Ads and Google Ads pages. */
export function SpendChart({ data, currency, resultLabel }: { data: SpendDay[]; currency: string; resultLabel: string }) {
  const config = {
    spend: { label: "Spend", color: "var(--chart-1)" },
    result: { label: resultLabel, color: "var(--chart-2)" },
  } satisfies ChartConfig;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 });
  return (
    <ChartContainer config={config} className="aspect-auto h-72 w-full">
      <ComposedChart data={data} margin={{ left: 0, right: 0, top: 8 }}>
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
                  <span className="text-muted-foreground">{config[name as keyof typeof config]?.label ?? name}</span>
                  <span className="font-mono font-medium tabular-nums">
                    {name === "spend" ? money.format(Number(value)) : Number(value).toLocaleString("en")}
                  </span>
                </div>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar yAxisId="spend" dataKey="spend" fill="var(--color-spend)" radius={[4, 4, 0, 0]} maxBarSize={20} />
        <Line yAxisId="result" dataKey="result" type="monotone" stroke="var(--color-result)" strokeWidth={2} dot={false} connectNulls={false} />
      </ComposedChart>
    </ChartContainer>
  );
}

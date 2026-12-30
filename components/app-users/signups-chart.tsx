"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { ComparisonDay } from "@/lib/app-users/comparison";
import { cn } from "@/lib/utils";

/** Same colors as Android and iOS on the influencer click charts. */
const config = {
  android: { label: "Android", color: "var(--chart-2)" },
  ios: { label: "iOS", color: "var(--chart-1)" },
  unknown: { label: "Unknown platform", color: "var(--muted-foreground)" },
} satisfies ChartConfig;

const shortDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** Sign-ups per day, stacked Android, iOS and (when there are any) unknown platform. */
export function SignupsChart({
  data,
  showUnknown,
  className = "h-80 lg:h-96",
}: {
  data: Pick<ComparisonDay, "date" | "android" | "ios" | "unknown">[];
  showUnknown: boolean;
  /** Its height. */
  className?: string;
}) {
  const series: (keyof typeof config)[] = showUnknown ? ["android", "ios", "unknown"] : ["android", "ios"];
  return (
    <ChartContainer config={config} className={cn("aspect-auto w-full", className)}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDate} />
        <YAxis tickLine={false} axisLine={false} width={36} allowDecimals={false} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)" }}
          content={<ChartTooltipContent labelFormatter={(v) => shortDate(String(v))} />}
        />
        {series.map((key, i) => (
          <Bar
            key={key}
            dataKey={key}
            stackId="signups"
            fill={`var(--color-${key})`}
            fillOpacity={key === "unknown" ? 0.45 : 1}
            radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
            maxBarSize={28}
            isAnimationActive={false}
          />
        ))}
        <ChartLegend content={<ChartLegendContent />} />
      </BarChart>
    </ChartContainer>
  );
}

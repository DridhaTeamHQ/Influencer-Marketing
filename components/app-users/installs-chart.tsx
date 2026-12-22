"use client";

import type { CSSProperties } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import type { ComparisonDay } from "@/lib/app-users/comparison";

/**
 * Google Play and App Store have the hues of Android and iOS on the sign-ups chart in light mode. The
 * five were checked together for color blindness and contrast on the light and dark card backgrounds.
 */
const config = {
  play: { label: "Google Play downloads", theme: { light: "#009689", dark: "#00a888" } },
  apple: { label: "App Store downloads", theme: { light: "#f54900", dark: "#e76624" } },
  meta: { label: "Meta ad installs", theme: { light: "#257de0", dark: "#338ced" } },
  google: { label: "Google ad installs", theme: { light: "#d6408a", dark: "#e24d8b" } },
  users: { label: "App users", theme: { light: "#6a4ce2", dark: "#9887ef" } },
} satisfies ChartConfig;

const LINES = ["meta", "google", "users"] as const;

const shortDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Store downloads per day as stacked bars, with ad installs and new app users as lines on the same scale.
 * Not animated: Recharts' reveal can leave the end of a line hidden after the dates or the width change.
 */
export function InstallsChart({ data }: { data: ComparisonDay[] }) {
  // While there's room: a dot per day, so a single known day still shows, and a gap between the two
  // stores. The gap is an outline, which would hide the thin bars of a long range on a phone.
  const roomy = data.length <= 31;
  return (
    <div className="flex h-80 flex-col gap-3 lg:h-96">
      <ChartContainer config={config} className="aspect-auto min-h-0 w-full flex-1">
        <ComposedChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDate} />
          <YAxis tickLine={false} axisLine={false} width={36} allowDecimals={false} />
          <ChartTooltip
            cursor={{ fill: "var(--muted)" }}
            content={<ChartTooltipContent className="min-w-52" labelFormatter={(v) => shortDate(String(v))} />}
          />
          <Bar
            dataKey="play"
            stackId="downloads"
            fill="var(--color-play)"
            stroke="var(--card)"
            strokeWidth={roomy ? 1 : 0}
            maxBarSize={28}
            isAnimationActive={false}
          />
          <Bar
            dataKey="apple"
            stackId="downloads"
            fill="var(--color-apple)"
            stroke="var(--card)"
            strokeWidth={roomy ? 1 : 0}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
          {LINES.map((key) => (
            <Line
              key={key}
              dataKey={key}
              type="linear"
              stroke={`var(--color-${key})`}
              strokeWidth={2}
              dot={roomy ? { r: 4, fill: `var(--color-${key})`, stroke: "var(--card)", strokeWidth: 2 } : false}
              activeDot={{ r: 5 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </ComposedChart>
      </ChartContainer>
      {/* Not Recharts' own legend: it measures its height once, at a narrow width, and leaves a gap when the names then need fewer lines. */}
      <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
        {Object.entries(config).map(([key, { label, theme }]) => (
          <li key={key} className="flex items-center gap-1.5">
            <span
              className="size-2 shrink-0 rounded-[2px] bg-(--light) dark:bg-(--dark)"
              style={{ "--light": theme.light, "--dark": theme.dark } as CSSProperties}
            />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

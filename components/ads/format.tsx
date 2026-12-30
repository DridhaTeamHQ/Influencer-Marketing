import { TableCell } from "@/components/ui/table";
import { CHANNEL_LABELS } from "@/lib/ads/google-ads";

/** How the ads tables write their numbers, dates and campaign types. */

export const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const titleCase = (value: string) => value.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
export const channelLabel = (channel: string) => CHANNEL_LABELS[channel] ?? titleCase(channel || "—");

/** a ÷ b, or null when either is missing or b is 0. */
export const ratio = (a: number | null | undefined, b: number | null | undefined) => (a == null || !b ? null : a / b);
export const pct = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(2)}%`);
export const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
export const money = (n: number | null) => (n === null ? "—" : inr.format(n));
/** Google can split one install between ads, so its counts can have decimals. */
const count = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
export const installs = (n: number | null) => (n === null ? "—" : count.format(n));

export function Num({ value, muted = false, last = false }: { value: string; muted?: boolean; last?: boolean }) {
  return (
    <TableCell className={`text-right tabular-nums whitespace-nowrap${last ? " pr-6" : ""}${muted ? " text-muted-foreground" : ""}`}>
      {value}
    </TableCell>
  );
}

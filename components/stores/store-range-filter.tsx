import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Input } from "@/components/ui/input";
import { PendingNav } from "@/components/pending-nav";
import { cn } from "@/lib/utils";
import { STORE_PAGE_RANGE_KEYS, STORE_RANGES, type StoreRange, type StoreRangeKey } from "@/lib/stores/range";

/**
 * Quick ranges (week, month, 3 and 6 months) plus a custom from–to, all as links / a GET form.
 * `params` (e.g. the store filter) are kept when the dates change.
 */
export function StoreRangeFilter({
  range,
  basePath,
  params = {},
  keys = STORE_PAGE_RANGE_KEYS,
  labels = {},
}: {
  range: StoreRange;
  basePath: string;
  params?: Record<string, string>;
  /** Quick ranges to offer; defaults to all of them. */
  keys?: readonly StoreRangeKey[];
  /** Page-specific names (and hover text) for quick ranges. */
  labels?: Partial<Record<StoreRangeKey, { label: string; title?: string }>>;
}) {
  const custom = range.key === "custom";
  // Primary border on the pickers when the shown dates came from them.
  const dateClass = cn("h-8 w-auto", custom && "border-primary ring-2 ring-primary/20");
  return (
    <PendingNav className="flex-wrap">
      <ButtonGroup aria-label="Date range">
        {keys.map((key) => (
          <Button
            key={key}
            size="sm"
            variant={key === range.key ? "default" : "outline"}
            nativeButton={false}
            render={<Link href={`${basePath}?${new URLSearchParams({ ...params, range: key })}`} scroll={false} />}
            aria-current={key === range.key ? "page" : undefined}
            title={labels[key]?.title}
          >
            {labels[key]?.label ?? STORE_RANGES[key].label}
          </Button>
        ))}
      </ButtonGroup>
      {/* Keyed by the dates so the pickers reset to them after a quick-range click. */}
      <form key={`${range.from}:${range.to}`} action={basePath} className="flex flex-wrap items-center gap-1.5">
        {Object.entries(params).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <Input type="date" name="from" defaultValue={range.from} aria-label="From" className={dateClass} required />
        <span className="text-xs text-muted-foreground">to</span>
        <Input type="date" name="to" defaultValue={range.to} aria-label="To" className={dateClass} required />
        <Button type="submit" size="sm" variant={custom ? "default" : "outline"}>
          Apply
        </Button>
      </form>
    </PendingNav>
  );
}

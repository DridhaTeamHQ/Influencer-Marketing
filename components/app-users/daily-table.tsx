import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ComparisonTotals, InstallsComparison } from "@/lib/app-users/comparison";

export const shortDate = (day: string, withYear: boolean) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    year: withYear ? "numeric" : undefined,
    timeZone: "UTC",
  });
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" });

/** Google can split one install between ads, so its counts can have decimals. */
const number = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
export const count = (n: number | null) => (n === null ? "—" : number.format(n));
export const percent = (part: number | null, whole: number | null) =>
  part === null || !whole ? "—" : `${Math.round((part / whole) * 100)}%`;

const rupees = (digits: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits });
const [whole, exact] = [rupees(0), rupees(2)];
/** Spend in whole rupees, costs with paise. */
export const spent = (n: number | null) => (n === null ? "—" : whole.format(n));
export const cost = (n: number | null) => (n === null ? "—" : exact.format(n));

/** The line between the groups of columns. */
export const EDGE = "border-l-2 border-border";
export const GROUP = "text-center text-xs font-medium whitespace-nowrap text-muted-foreground uppercase";

/**
 * A table whose own container scrolls both ways, so the headings stick to its top and the dates to its
 * left. Lines are on the cells, not the rows: shared (collapsed) borders would scroll away from them.
 * Heading and date cells have solid backgrounds, so the rest scrolls out of sight underneath; the
 * first heading row's shadows, in the same color, and the dates' 1px overhang close hairlines that
 * show at some zoom levels.
 */
export const STICKY_SCROLL = "[&>[data-slot=table-container]]:max-h-[40rem] [&>[data-slot=table-container]]:overflow-y-auto";
export const STICKY_TABLE =
  "border-separate border-spacing-0 [&_tbody_tr:last-child_td]:border-b-0 [&_td]:border-b [&_td]:px-4 [&_td]:py-2.5 [&_th]:border-b [&_th]:px-4 [&_tr>:first-child]:sticky [&_tr>:first-child]:-left-px [&_tr>:first-child]:z-1 [&_tr>:first-child]:border-r-2";
export const STICKY_HEADER =
  "sticky top-0 z-10 bg-card [&_th]:bg-card [&_tr:first-child_th]:shadow-[0_2px_0_0_var(--card),0_-2px_0_0_var(--card)]";

/**
 * Every number of the page per day: store downloads, ad installs, app users by platform and by
 * referral code, and what the ads cost. Newest first, with the total on top so a long range doesn't hide it.
 */
export function DailyTable({
  days,
  totals,
  same,
}: Pick<InstallsComparison, "days" | "totals" | "same">) {
  const showUnknown = Boolean(totals.unknown);
  // The page's heading has the year; the rows only need it when there are two.
  const withYear = days[0]?.date.slice(0, 4) !== days.at(-1)?.date.slice(0, 4);
  return (
    <div className={STICKY_SCROLL}>
      <Table className={STICKY_TABLE}>
        <TableHeader className={STICKY_HEADER}>
          <TableRow className="hover:bg-transparent">
            <TableHead />
            <TableHead colSpan={3} className={GROUP}>Store downloads</TableHead>
            <TableHead colSpan={3} className={`${EDGE} ${GROUP}`}>Ad installs</TableHead>
            <TableHead colSpan={showUnknown ? 5 : 4} className={`${EDGE} ${GROUP}`}>App users</TableHead>
            <TableHead colSpan={2} className={`${EDGE} ${GROUP}`}>Referral code</TableHead>
            <TableHead colSpan={3} className={`${EDGE} ${GROUP}`}>Ad cost</TableHead>
          </TableRow>
          <TableRow className="hover:bg-transparent [&>th:not(:first-child)]:text-right">
            <TableHead>Date</TableHead>
            <TableHead>Google Play</TableHead>
            <TableHead>App Store</TableHead>
            <TableHead>Total</TableHead>
            <TableHead className={EDGE}>Meta</TableHead>
            <TableHead>Google</TableHead>
            <TableHead>Total</TableHead>
            <TableHead className={EDGE}>Android</TableHead>
            <TableHead>iOS</TableHead>
            {showUnknown && <TableHead>Unknown</TableHead>}
            <TableHead>Total</TableHead>
            <TableHead title="App users as a share of store downloads">% of downloads</TableHead>
            <TableHead className={EDGE}>With</TableHead>
            <TableHead>Without</TableHead>
            <TableHead className={EDGE}>Spend</TableHead>
            <TableHead title="Spend ÷ installs counted by Meta and Google">Per install</TableHead>
            <TableHead title="Spend ÷ all new app users of days with spend">Per app user</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="bg-muted font-medium hover:bg-muted">
            <TableCell className="bg-inherit">Total</TableCell>
            {/* No percentage when the sources cover different days: it would compare unlike with unlike. */}
            <NumberCells d={totals} showUnknown={showUnknown} rate={same?.days === days.length} />
          </TableRow>
          {[...days].reverse().map((d) => (
            <TableRow key={d.date} className="bg-card hover:bg-muted">
              <TableCell className="bg-inherit">
                <span className="font-medium">{shortDate(d.date, withYear)}</span>
                <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">{weekday(d.date)}</span>
              </TableCell>
              <NumberCells d={d} showUnknown={showUnknown} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function NumberCells({ d, showUnknown, rate = true }: { d: ComparisonTotals; showUnknown: boolean; rate?: boolean }) {
  const cell = (value: number | null, className = "", format = count) => (
    <TableCell className={`text-right tabular-nums ${value ? "" : "text-muted-foreground"} ${className}`}>{format(value)}</TableCell>
  );
  return (
    <>
      {cell(d.play)}
      {cell(d.apple)}
      {cell(d.downloads, "font-semibold")}
      {cell(d.meta, EDGE)}
      {cell(d.google)}
      {cell(d.ads, "font-semibold")}
      {cell(d.android, EDGE)}
      {cell(d.ios)}
      {showUnknown && cell(d.unknown)}
      {cell(d.users, "font-semibold")}
      <TableCell className="text-right text-muted-foreground tabular-nums">{rate ? percent(d.users, d.downloads) : "—"}</TableCell>
      {cell(d.referred, EDGE)}
      {cell(d.users === null ? null : d.users - (d.referred ?? 0))}
      {cell(d.spend, EDGE, spent)}
      {cell(d.costPerInstall, "font-semibold", cost)}
      {cell(d.costPerUser, "font-semibold", cost)}
    </>
  );
}

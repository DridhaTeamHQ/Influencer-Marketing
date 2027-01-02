import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CostInfo } from "@/components/app-users/cost-info";
import { NotesInfo } from "@/components/stores/accuracy-badge";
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
  showReferred = true,
  through,
}: Pick<InstallsComparison, "days" | "totals" | "same"> & {
  /** Also the accounts made with a referral code, beside those without. */
  showReferred?: boolean;
  /** Says why a number is missing instead of "—": the last day each source has. */
  through?: InstallsComparison["through"];
}) {
  const showUnknown = Boolean(totals.unknown);
  const compared = through || same?.days === days.length ? same : null;
  const rateNotes = ["Sign-ups ÷ store downloads × 100"];
  if (compared) {
    const { from, to } = compared;
    const before = days.findLast((d) => d.date < from);
    const after = days.find((d) => d.date > to);
    const start = before?.users === null
      ? "Our first recorded sign-up was on this day."
      : before ? "This is the first day with enough data to compare." : "The selected data starts here.";
    const end = through?.play === to
      ? "This is the latest Google Play report."
      : through?.apple === to
        ? "This is the latest App Store report."
        : through?.users === to
          ? "This is the latest day with sign-up data."
          : after ? "Later reports are incomplete." : "The selected data ends here.";
    const date = (day: string) => new Date(day).toLocaleDateString("en-GB", {
      day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
    });
    rateNotes.push(`From ${date(from)} — ${start}`, `To ${date(to)} — ${end}`);
    const { users, downloads } = compared.totals;
    if (downloads && users !== null) {
      const rate = (users / downloads) * 100;
      const skipped = compared.days < days.length;
      rateNotes.push(
        `About ${Math.round(rate)} sign-ups per 100 downloads.`,
        ...(skipped ? [`Table total: ${count(totals.users)} sign-ups and ${count(totals.downloads)} downloads.`] : []),
        `For the ${compared.days} ${compared.days === 1 ? "day" : "days"} we could compare, we counted ${count(users)} sign-ups and ${count(downloads)} downloads.`,
        `${count(users)} ÷ ${count(downloads)} × 100 = ${rate.toFixed(2)}% ≈ ${percent(users, downloads)}`,
      );
      if (skipped) rateNotes.push("If a report is missing, we leave out both sign-ups and downloads for that day.");
    } else if (downloads === 0) {
      rateNotes.push("There were no downloads to compare with sign-ups.");
    }
  } else {
    rateNotes.push("We need reports for the same days to calculate the total.");
  }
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
            <TableHead colSpan={showReferred ? 2 : 1} className={`${EDGE} ${GROUP}`}>Referral code</TableHead>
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
            <TableHead>
              <span className="inline-flex items-center gap-1">
                % of downloads
                <NotesInfo label="How we calculate the percentage of downloads" notes={rateNotes} />
              </span>
            </TableHead>
            {showReferred && <TableHead className={EDGE}>With</TableHead>}
            <TableHead className={showReferred ? "" : EDGE}>Without</TableHead>
            <TableHead className={EDGE}>Spend</TableHead>
            <TableHead title="Spend ÷ installs counted by Meta and Google">Per install</TableHead>
            <TableHead title="Spend ÷ all new app users of days with spend">Per app user</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="bg-muted font-medium hover:bg-muted">
            <TableCell className="bg-inherit">Total</TableCell>
            {/* No percentage when the sources cover different days: it would compare unlike with unlike. */}
            <NumberCells
              d={totals}
              costDays={days}
              showUnknown={showUnknown}
              showReferred={showReferred}
              rate={same?.days === days.length}
              gaps={through && { through, date: days[0]?.date ?? "", same: same?.totals ?? null }}
            />
          </TableRow>
          {[...days].reverse().map((d) => (
            <TableRow key={d.date} className="bg-card hover:bg-muted">
              <TableCell className="bg-inherit">
                <span className="font-medium">{shortDate(d.date, withYear)}</span>
                <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">{weekday(d.date)}</span>
              </TableCell>
              <NumberCells
                d={d}
                showUnknown={showUnknown}
                showReferred={showReferred}
                gaps={through && { through, date: d.date, same: null }}
              />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** What `explained` needs: the row's (first) day, and the numbers its share of downloads compares. */
type Gaps = { through: InstallsComparison["through"]; date: string; same: Pick<ComparisonTotals, "users" | "downloads"> | null };

const PENDING = "Pending";

/**
 * The row with a reason for every number it doesn't have. A source without a number for a day either
 * hasn't published it yet, or it's a day before its first download or sign-up, and those had 0.
 */
function explained(d: ComparisonTotals, { through, date, same }: Gaps) {
  const count0 = (value: number | null, last: string | null) => value ?? (last === null || date > last ? PENDING : 0);
  const [play, apple, users] = [count0(d.play, through.play), count0(d.apple, through.apple), count0(d.users, through.users)];
  // Days from before the first sign-up are never in `same`, but nothing is missing there: compare the row itself.
  const compared = same ?? ([play, apple, users].includes(PENDING) ? null : d);
  const costOf = (value: number | null, divideBy: number | null, none: string) =>
    value ?? (d.spend === null ? PENDING : !d.spend ? "No ads" : divideBy === null ? PENDING : none);
  return {
    play,
    apple,
    downloads: d.downloads ?? (play === PENDING || apple === PENDING ? PENDING : 0),
    meta: d.meta ?? PENDING,
    google: d.google ?? PENDING,
    ads: d.ads ?? PENDING,
    android: count0(d.android, through.users),
    ios: count0(d.ios, through.users),
    unknown: count0(d.unknown, through.users),
    users,
    referred: count0(d.referred, through.users),
    without: d.users === null ? users : d.users - (d.referred ?? 0),
    rate: compared?.downloads == null ? PENDING : compared.downloads ? percent(compared.users ?? 0, compared.downloads) : "No downloads",
    spend: d.spend ?? PENDING,
    costPerInstall: costOf(d.costPerInstall, d.ads, "No installs"),
    costPerUser: costOf(d.costPerUser, d.users, "No users"),
  };
}

const dateRange = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function CostBreakdown({ days, totals }: Pick<InstallsComparison, "days" | "totals">) {
  // Daily paidUsers uses the same eligibility rule as the total, including days with zero sign-ups.
  const included = days.filter((day) => day.paidUsers !== null);
  if (!included.length || totals.users === null || totals.paidUsers === null) return null;
  const spend = included.reduce((sum, day) => sum + (day.spend ?? 0), 0);
  const period = (rows: typeof days) => dateRange.formatRange(new Date(rows[0].date), new Date(rows[rows.length - 1].date));
  const before = days.filter((day) => day.date < included[0].date).reduce((sum, day) => sum + (day.users ?? 0), 0);
  const other = totals.users - totals.paidUsers - before;
  return (
    <CostInfo>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums [&_dd]:text-right [&_dd]:font-semibold">
        <dt>All sign-ups in the selected period</dt><dd>{count(totals.users)}</dd>
        {before > 0 && <><dt>Before {shortDate(included[0].date, true)}</dt><dd>−{count(before)}</dd></>}
        {other > 0 && <><dt>Other days without install ad spend</dt><dd>−{count(other)}</dd></>}
        <dt className="font-semibold">Sign-ups on ad days</dt><dd>{count(totals.paidUsers)}</dd>
      </dl>
      <div className="space-y-1 border-y py-2">
        <p>{period(included)} · {included.length} ad {included.length === 1 ? "day" : "days"}</p>
        {(["metaSpend", "googleSpend"] as const).map((key) => {
          const active = included.filter((day) => day[key]);
          return active.length ? (
            <p key={key} className="flex justify-between gap-2 text-muted-foreground">
              <span>{key === "metaSpend" ? "Meta" : "Google"} ({active.length}d)</span>
              <span>{period(active)}</span>
            </p>
          ) : null;
        })}
        <p className="pt-1 text-sm font-semibold tabular-nums">{cost(spend)} ÷ {count(totals.paidUsers)} = {cost(totals.costPerUser)}</p>
      </div>
      <p className="text-muted-foreground">
        Only days with install ad spend and available sign-up data count. Each day counts once, even if both platforms ran ads.
        Sign-ups include organic and referral users.
      </p>
    </CostInfo>
  );
}

function NumberCells({
  d: row,
  costDays,
  showUnknown,
  showReferred,
  rate = true,
  gaps,
}: {
  d: ComparisonTotals;
  costDays?: InstallsComparison["days"];
  showUnknown: boolean;
  showReferred: boolean;
  rate?: boolean;
  gaps?: Gaps;
}) {
  const d = gaps
    ? explained(row, gaps)
    : { ...row, without: row.users === null ? null : row.users - (row.referred ?? 0), rate: rate ? percent(row.users, row.downloads) : "—" };
  const cell = (value: number | string | null, className = "", format = count) => (
    <TableCell className={`text-right tabular-nums ${value && typeof value === "number" ? "" : "text-muted-foreground"} ${className}`}>
      {typeof value === "string" ? <span className="text-xs font-normal">{value}</span> : format(value)}
    </TableCell>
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
      <TableCell
        className="text-right text-muted-foreground tabular-nums"
        title={gaps && !rate ? "Over the days that every source has numbers for" : undefined}
      >
        <span className={d.rate.endsWith("%") || d.rate === "—" ? "" : "text-xs"}>{d.rate}</span>
      </TableCell>
      {showReferred && cell(d.referred, EDGE)}
      {cell(d.without, showReferred ? "" : EDGE)}
      {cell(d.spend, EDGE, spent)}
      {cell(d.costPerInstall, "font-semibold", cost)}
      {costDays && row.costPerUser !== null ? (
        <TableCell className="text-right font-semibold tabular-nums">
          <span className="inline-flex items-center gap-1 align-middle">
            <CostBreakdown days={costDays} totals={row} />
            {cost(row.costPerUser)}
          </span>
        </TableCell>
      ) : cell(d.costPerUser, "font-semibold", cost)}
    </>
  );
}

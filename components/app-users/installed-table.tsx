import { EDGE, GROUP, STICKY_HEADER, STICKY_SCROLL, STICKY_TABLE, count, shortDate, weekday } from "@/components/app-users/daily-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { InstalledData, InstalledNumbers } from "@/lib/app-users/installed";

/** Downloads, reinstalls and deletions per day and store, newest first, with the total on top. */
export function InstalledTable({ days, android, ios }: InstalledData) {
  const withYear = days[0]?.date.slice(0, 4) !== days.at(-1)?.date.slice(0, 4);
  return (
    <div className={STICKY_SCROLL}>
      <Table className={STICKY_TABLE}>
        <TableHeader className={STICKY_HEADER}>
          <TableRow className="hover:bg-transparent">
            <TableHead />
            <TableHead colSpan={4} className={GROUP}>Android</TableHead>
            <TableHead colSpan={3} className={`${EDGE} ${GROUP}`}>iPhone</TableHead>
          </TableRow>
          <TableRow className="hover:bg-transparent [&>th:not(:first-child)]:text-right">
            <TableHead>Date</TableHead>
            <TableHead>Downloads</TableHead>
            <TableHead>Reinstalled</TableHead>
            <TableHead>Deleted</TableHead>
            <TableHead title="Phones with the app that day, counted by Google">Still installed</TableHead>
            <TableHead className={EDGE}>Downloads</TableHead>
            <TableHead>Reinstalled</TableHead>
            <TableHead title="Apple leaves out small numbers">Deleted</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="bg-muted font-medium hover:bg-muted">
            <TableCell className="bg-inherit">Total</TableCell>
            {/* Still installed isn't added up over days: the total is the latest count. */}
            <Cells android={android.totals} ios={ios.totals} />
          </TableRow>
          {[...days].reverse().map((d) => (
            <TableRow key={d.date} className="bg-card hover:bg-muted">
              <TableCell className="bg-inherit">
                <span className="font-medium">{shortDate(d.date, withYear)}</span>
                <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">{weekday(d.date)}</span>
              </TableCell>
              <Cells android={d.android} ios={d.ios} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Cells({ android, ios }: { android: InstalledNumbers; ios: InstalledNumbers }) {
  const cell = (value: number | null, className = "") => (
    <TableCell className={`text-right tabular-nums ${value ? "" : "text-muted-foreground"} ${className}`}>{count(value)}</TableCell>
  );
  return (
    <>
      {cell(android.downloads)}
      {cell(android.reinstalled)}
      {cell(android.deleted)}
      {cell(android.installed, "font-semibold")}
      {cell(ios.downloads, EDGE)}
      {cell(ios.reinstalled)}
      {cell(ios.deleted)}
    </>
  );
}

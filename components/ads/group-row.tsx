"use client";

import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { TableCell, TableRow } from "@/components/ui/table";

/**
 * A row inside an open campaign: an ad set (or Google's ad group), which opens to show its ads
 * (`children`) when it has any. `badge` sits beside the name; `cells` are its other cells.
 */
export function GroupRow({
  kind,
  name,
  adCount = 0,
  badge,
  cells,
  children,
}: {
  /** e.g. "Ad set". */
  kind: string;
  name: string;
  adCount?: number;
  badge?: React.ReactNode;
  cells: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const title = (
    <span>
      <span className="block text-xs">{kind}</span>
      <span className="block text-foreground">{name}</span>
      {adCount > 0 && (
        <span className="block text-xs">
          {open ? "Hide" : "Show"} {adCount} {adCount === 1 ? "ad" : "ads"}
        </span>
      )}
    </span>
  );
  return (
    <>
      <TableRow className="bg-muted/40 text-muted-foreground has-aria-expanded:bg-muted/40 has-aria-expanded:hover:bg-muted/60">
        <TableCell className="min-w-64 pl-12 whitespace-normal">
          <div className="flex items-start gap-2 border-l-2 border-primary/40 pl-3">
            {adCount > 0 ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="-ml-1 flex cursor-pointer items-start gap-1.5 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRightIcon aria-hidden className={`mt-4 size-4 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
                {title}
              </button>
            ) : (
              title
            )}
            {badge}
          </div>
        </TableCell>
        {cells}
      </TableRow>
      {open && children}
    </>
  );
}

/** One ad inside an open ad set. */
export function AdRow({ name, badge, cells }: { name: string; badge?: React.ReactNode; cells: React.ReactNode }) {
  return (
    <TableRow className="text-muted-foreground">
      <TableCell className="min-w-64 pl-20 whitespace-normal">
        <div className="flex items-start gap-2 border-l-2 pl-3">
          <span>
            <span className="block text-xs">Ad</span>
            <span className="block text-foreground">{name}</span>
          </span>
          {badge}
        </div>
      </TableCell>
      {cells}
    </TableRow>
  );
}

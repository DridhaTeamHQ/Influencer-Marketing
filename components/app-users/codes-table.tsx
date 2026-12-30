"use client";

import { useState } from "react";
import { SearchIcon } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { SignupCode } from "@/lib/app-users/groups";

const number = new Intl.NumberFormat("en");
const dayOnly = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** Sign-ups per referral code, most first, with a box to find one code. */
export function CodesTable({ codes }: { codes: SignupCode[] }) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const shown = codes.filter((c) => !term || c.code.toLowerCase().includes(term) || c.influencer?.toLowerCase().includes(term));
  return (
    <div className="space-y-3">
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput type="search" placeholder="Find a code" aria-label="Find a code" value={query} onChange={(e) => setQuery(e.target.value)} />
      </InputGroup>
      <div className="max-h-[28rem] overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-0">Code</TableHead>
              <TableHead className="text-right">Sign-ups</TableHead>
              <TableHead className="text-right">Android</TableHead>
              <TableHead className="text-right">iOS</TableHead>
              <TableHead className="pr-3 text-right">Last used</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((c) => (
              <TableRow key={c.code}>
                <TableCell className="pl-0">
                  <span className="font-mono">{c.code}</span>
                  {c.influencer && <span className="block text-xs text-muted-foreground">{c.influencer}</span>}
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{number.format(c.total)}</TableCell>
                <TableCell className="text-right tabular-nums">{number.format(c.android)}</TableCell>
                <TableCell className="text-right tabular-nums">{number.format(c.ios)}</TableCell>
                <TableCell className="pr-3 text-right text-muted-foreground">{dayOnly(c.last)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!shown.length && <p className="py-8 text-center text-sm text-muted-foreground">{term ? "No code like that" : "No sign-ups with a code in these dates"}</p>}
      </div>
    </div>
  );
}

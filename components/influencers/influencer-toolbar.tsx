"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SearchIcon, XIcon } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PLATFORM_LABELS } from "@/lib/format";
import {
  LIST_SIZES,
  LIST_PLATFORMS,
  LIST_SORTS,
  listQuery,
  type ListSize,
  type ListParams,
  type ListPlatform,
  type ListSort,
  type ListStatus,
} from "@/lib/list-params";

const sortItems = Object.entries(LIST_SORTS).map(([value, label]) => ({ value, label }));
const sizeItems = Object.entries(LIST_SIZES).map(([value, label]) => ({ value, label }));
const platformItems = [
  { value: "all", label: "All platforms" },
  ...LIST_PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABELS[p] })),
];

export function InfluencerToolbar({
  params,
  counts,
  dates,
}: {
  params: ListParams;
  counts: Record<ListStatus, number>;
  /** The picked dates' URL params, kept while filtering. */
  dates: Record<string, string>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(params.q);

  function go(next: Partial<ListParams>) {
    // Any change of search, filter or sort starts again from page 1.
    startTransition(() => {
      router.replace(`${pathname}${listQuery({ ...params, ...next }, dates)}`, { scroll: false });
    });
  }

  // Search as you type, after a short pause (only when the text really changed).
  useEffect(() => {
    if (query.trim() === params.q) return;
    const t = setTimeout(() => go({ q: query.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <Tabs value={params.status} onValueChange={(v) => go({ status: v as ListStatus })}>
        <TabsList>
          <TabsTrigger value="all">
            All <span className="text-muted-foreground tabular-nums">{counts.all}</span>
          </TabsTrigger>
          <TabsTrigger value="active">
            Active <span className="text-muted-foreground tabular-nums">{counts.active}</span>
          </TabsTrigger>
          <TabsTrigger value="ended">
            Ended <span className="text-muted-foreground tabular-nums">{counts.ended}</span>
          </TabsTrigger>
          <TabsTrigger value="paused">
            Paused <span className="text-muted-foreground tabular-nums">{counts.paused}</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <Select
        items={platformItems}
        value={params.platform}
        onValueChange={(v) => go({ platform: v as ListPlatform })}
      >
        <SelectTrigger className="w-full sm:w-40" aria-label="Filter by platform">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {platformItems.map((p) => (
            <SelectItem key={p.value} value={p.value}>
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select items={sizeItems} value={params.size} onValueChange={(v) => go({ size: v as ListSize })}>
        <SelectTrigger className="w-full sm:w-36" aria-label="Filter by followers">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {sizeItems.map((c) => (
            <SelectItem key={c.value} value={c.value}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="flex min-w-0 flex-1 gap-2 sm:min-w-96 sm:justify-end">
        <InputGroup className="min-w-0 flex-1 sm:max-w-xs">
          <InputGroupAddon>{pending ? <Spinner /> : <SearchIcon />}</InputGroupAddon>
          <InputGroupInput
            type="search"
            placeholder="Search name, handle, code"
            aria-label="Search influencers"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setQuery("")}>
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>

        <Select items={sortItems} value={params.sort} onValueChange={(v) => go({ sort: v as ListSort })}>
          <SelectTrigger className="w-36 shrink-0 sm:w-44" aria-label="Sort influencers">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sortItems.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

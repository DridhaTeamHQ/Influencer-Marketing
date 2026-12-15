"use client";

import { useState, useTransition } from "react";
import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { fetchAllAdsNow, fetchMetaAdsNow } from "@/lib/ads/actions";
import { fetchMetaNow } from "@/lib/social/actions";
import { cn } from "@/lib/utils";

const LABELS = { instagram: "Instagram", facebook: "Facebook", metaAds: "Meta Ads", allAds: "Meta and Google Ads" } as const;
type Platform = keyof typeof LABELS;
const ADS: Platform[] = ["metaAds", "allAds"];

const fetchFor = (platform: Platform): Promise<{ ok: true; warning?: string } | { ok: false; error: string }> =>
  platform === "metaAds"
    ? fetchMetaAdsNow()
    : platform === "allAds"
      ? fetchAllAdsNow()
      : fetchMetaNow(platform);

const DESCRIPTIONS: Partial<Record<Platform, string>> = {
  metaAds: "Refresh all Meta Ads reports together.",
  allAds: "Refresh Meta Ads and Google Ads together, up to now, so both show the same moment.",
};

/**
 * "Fetch now" beside the page title: reads the numbers from Meta again instead of today's saved
 * copy. Warns first, since Meta blocks the app when it's called too often, and only a few presses
 * are allowed per day.
 */
export function FetchNowButton({ platform, left, limit, blocked }: { platform: Platform; left: number; limit: number; blocked?: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const label = LABELS[platform];

  function fetchNow() {
    startTransition(async () => {
      const result = await fetchFor(platform).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "Try again." }));
      setOpen(false);
      if (result.ok && "warning" in result && typeof result.warning === "string") {
        toast.add({ title: `${label} partially refreshed`, description: result.warning, type: "warning" });
      } else if (result.ok) {
        toast.add({ title: `Fetched the latest from ${label}`, type: "success" });
      } else {
        toast.add({ title: "Couldn't fetch now", description: result.error, type: "error" });
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger
        render={
          <Button variant="outline" disabled={Boolean(blocked) || left === 0 || pending} title={blocked ?? (left === 0 ? "No fetches left today" : undefined)} />
        }
      >
        <RefreshCwIcon className={cn(pending && "animate-spin")} />
        Fetch now
        <span className="text-muted-foreground tabular-nums">
          {left}/{limit}
        </span>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TriangleAlertIcon className="size-4 text-amber-500" />
            Fetch from {label} now?
          </DialogTitle>
          <DialogDescription>
            {DESCRIPTIONS[platform] ?? "The numbers update once a day. Fetch now if you need newer numbers."}
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
          {left === 1
            ? `This is the last fetch allowed today (of ${limit}).`
            : `You can fetch ${left} more time${left === 1 ? "" : "s"} today (of ${limit}).`}{" "}
          {ADS.includes(platform)
            ? "The dashboard will continue showing saved data while the sync runs."
            : "It can take up to a minute. Other date ranges are fetched again when you open them."}
        </p>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
          <Button onClick={fetchNow} disabled={pending}>
            {pending ? "Fetching…" : "Fetch now"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

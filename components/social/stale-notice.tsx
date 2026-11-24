import { timeAgo } from "@/lib/format";

/** Shown when today's read from Meta failed and the page shows the last numbers we saved. */
export function StaleNotice({ error, fetchedAt }: { error: string | null; fetchedAt: Date }) {
  if (!error) return null;
  return (
    <p className="rounded-lg bg-amber-500/10 p-3 text-sm break-words text-amber-700 dark:text-amber-400">
      Couldn&apos;t fetch new numbers, so these are from {timeAgo(fetchedAt)}. We&apos;ll try again within the hour.
      <span className="mt-1 block text-xs opacity-80">{error}</span>
    </p>
  );
}

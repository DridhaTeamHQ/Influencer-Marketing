import Link from "next/link";
import { DownloadIcon, MousePointerClickIcon } from "lucide-react";
import { PendingNav } from "@/components/pending-nav";
import { routes } from "@/lib/routes";
import type { StoreRange } from "@/lib/stores/range";

/**
 * Install campaigns (Meta App-install, Google App) count installs; clicks campaigns (Meta Traffic,
 * Google Performance Max / Search) buy clicks to our tracked links. The Ads pages show one kind at a
 * time, picked with ?view=, and never add the two together.
 */
export type CampaignKind = "installs" | "clicks";

export const parseCampaignKind = (value: unknown): CampaignKind => (value === "clicks" ? "clicks" : "installs");

const KINDS: { key: CampaignKind; label: string; icon: React.ReactNode; tone: string }[] = [
  { key: "installs", label: "Install campaigns", icon: <DownloadIcon />, tone: "border-chart-2 [&_svg]:text-chart-2" },
  {
    key: "clicks",
    label: "Clicks campaigns",
    icon: <MousePointerClickIcon />,
    tone: "border-chart-1 [&_svg]:text-chart-1",
  },
];

/** The Ads page link for a platform, its dates and a campaign kind. */
export function adsHref(platform: string, range: StoreRange, view: CampaignKind, extra: Record<string, string> = {}) {
  const query = new URLSearchParams({ platform, view, ...extra });
  if (range.key === "custom") {
    query.set("from", range.from);
    query.set("to", range.to);
  } else query.set("range", range.key);
  return `${routes.ads}?${query}`;
}

export function CampaignKindTabs({
  platform,
  range,
  view,
  extra,
}: {
  platform: string;
  range: StoreRange;
  view: CampaignKind;
  /** Other params to keep (e.g. the open report). */
  extra?: Record<string, string>;
}) {
  return (
    <PendingNav className="items-end border-b">
      <nav aria-label="Campaign kind" className="flex gap-1">
        {KINDS.map((k) => {
          const on = k.key === view;
          return (
            <Link
              key={k.key}
              href={adsHref(platform, range, k.key, extra)}
              scroll={false}
              aria-current={on ? "page" : undefined}
              className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors [&_svg]:size-4 ${
                on ? `text-foreground ${k.tone}` : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {k.icon}
              {k.label}
            </Link>
          );
        })}
      </nav>
    </PendingNav>
  );
}

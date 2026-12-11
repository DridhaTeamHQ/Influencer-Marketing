import { Suspense } from "react";
import Link from "next/link";
import { LockIcon } from "lucide-react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { AdsOverview, AdsOverviewSkeleton } from "@/components/ads/ads-overview";
import { GoogleAdsDashboard, GoogleAdsDashboardSkeleton } from "@/components/ads/google-ads-dashboard";
import { MetaAdsDashboard, MetaAdsDashboardSkeleton } from "@/components/ads/meta-ads-dashboard";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Skeleton } from "@/components/ui/skeleton";
import { parseMetaAdsReport } from "@/lib/ads/meta-ads";
import { routes } from "@/lib/routes";
import { ADS_RANGE_OPTIONS, parseStoreRange } from "@/lib/stores/range";
import { indiaToday } from "@/lib/stores/shared";
import { syncStaleStoresLater } from "@/lib/stores/sync";

export const maxDuration = 180;

/** Locked until Google Ads data comes in: the Overview adds both platforms together. Set to false to open it. */
const OVERVIEW_LOCKED = true;

const platforms = [
  { key: "meta", label: "Meta Ads" },
  { key: "google", label: "Google Ads" },
  { key: "overview", label: "Overview", locked: OVERVIEW_LOCKED },
] as const;

export default function AdsPage({ searchParams }: PageProps<"/dridha/ads">) {
  return (
    <Suspense fallback={<Skeleton className="h-8 w-48" />}>
      <AdsView searchParams={searchParams} />
    </Suspense>
  );
}

async function AdsView({ searchParams }: Pick<PageProps<"/dridha/ads">, "searchParams">) {
  // Relative date ranges depend on the current day.
  await connection();
  const params = await searchParams;
  const platform = platforms.find((p) => p.key === params.platform && !("locked" in p && p.locked))?.key ?? "meta";
  // The ad accounts report in India time, so "today" is India's date.
  const range = parseStoreRange(params, indiaToday(), ADS_RANGE_OPTIONS);
  // Installs come from the store reports: copy new ones after this response if they're stale.
  syncStaleStoresLater((await headers()).get("x-vercel-oidc-token"));

  return (
    <>
      <ButtonGroup aria-label="Ad platform" className="mb-4">
        {platforms.map((p) => {
          const { key, label } = p;
          if ("locked" in p && p.locked) {
            return (
              <Button key={key} size="sm" variant="outline" disabled title="Opens once Google Ads data comes in">
                <LockIcon />
                {label}
              </Button>
            );
          }
          const query = new URLSearchParams({ platform: key });
          if (range.key === "custom") {
            query.set("from", range.from);
            query.set("to", range.to);
          } else {
            query.set("range", range.key);
          }
          return (
            <Button
              key={key}
              size="sm"
              variant={key === platform ? "secondary" : "outline"}
              nativeButton={false}
              render={<Link href={`${routes.ads}?${query}`} scroll={false} />}
              aria-current={key === platform ? "page" : undefined}
            >
              {label}
            </Button>
          );
        })}
      </ButtonGroup>
      {platform === "overview" ? (
        <Suspense key="overview" fallback={<AdsOverviewSkeleton />}>
          <AdsOverview range={range} />
        </Suspense>
      ) : platform === "google" ? (
        <Suspense key="google" fallback={<GoogleAdsDashboardSkeleton />}>
          <GoogleAdsDashboard range={range} />
        </Suspense>
      ) : (
        <Suspense key="meta" fallback={<MetaAdsDashboardSkeleton />}>
          <MetaAdsDashboard range={range} report={parseMetaAdsReport(params.report)} />
        </Suspense>
      )}
    </>
  );
}

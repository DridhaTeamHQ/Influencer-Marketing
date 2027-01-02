import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { connection } from "next/server";
import { AdsOverview, AdsOverviewSkeleton } from "@/components/ads/ads-overview";
import { parseCampaignKind } from "@/components/ads/campaign-kind-tabs";
import {
  GoogleAdsDashboard,
  GoogleAdsDashboardSkeleton,
  parseGoogleAdsReport,
} from "@/components/ads/google-ads-dashboard";
import { MetaAdsDashboard, MetaAdsDashboardSkeleton } from "@/components/ads/meta-ads-dashboard";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { PendingNav } from "@/components/pending-nav";
import { Skeleton } from "@/components/ui/skeleton";
import { parseMetaAdsReport } from "@/lib/ads/meta-ads";
import { routes } from "@/lib/routes";
import { ADS_RANGE_OPTIONS, parseStoreRange } from "@/lib/stores/range";
import { indiaToday } from "@/lib/stores/shared";
import { syncStaleStoresLater } from "@/lib/stores/sync";

export const maxDuration = 180;

const platforms = [
  { key: "overview", label: "Overview" },
  { key: "meta", label: "Meta Ads" },
  { key: "google", label: "Google Ads" },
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
  const platform = platforms.find((p) => p.key === params.platform)?.key ?? (params.report ? "meta" : "overview");
  // Install or clicks campaigns: kept when switching platform.
  const view = parseCampaignKind(params.view);
  // The ad accounts report in India time, so "today" is India's date.
  // Old links say range=current; it's the same dates as "all" now (Jan 1 to today).
  const range = parseStoreRange(
    params.range === "current" ? { ...params, range: "all" } : params,
    indiaToday(),
    ADS_RANGE_OPTIONS,
  );
  // Installs come from the store reports: copy new ones after this response if they're stale.
  syncStaleStoresLater((await headers()).get("x-vercel-oidc-token"));

  return (
    <>
      <PendingNav className="mb-4">
        <ButtonGroup aria-label="Ad platform">
          {platforms.map(({ key, label }) => {
            const query = new URLSearchParams({ platform: key, view });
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
      </PendingNav>
      {platform === "overview" ? (
        <Suspense key="overview" fallback={<AdsOverviewSkeleton />}>
          <AdsOverview range={range} view={view} />
        </Suspense>
      ) : platform === "google" ? (
        <Suspense key="google" fallback={<GoogleAdsDashboardSkeleton />}>
          <GoogleAdsDashboard range={range} report={parseGoogleAdsReport(params.report)} view={view} />
        </Suspense>
      ) : (
        <Suspense key="meta" fallback={<MetaAdsDashboardSkeleton />}>
          <MetaAdsDashboard range={range} report={parseMetaAdsReport(params.report)} view={view} />
        </Suspense>
      )}
    </>
  );
}

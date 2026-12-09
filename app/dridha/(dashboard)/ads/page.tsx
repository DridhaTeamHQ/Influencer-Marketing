import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { GoogleAdsDashboard, GoogleAdsDashboardSkeleton } from "@/components/ads/google-ads-dashboard";
import { MetaAdsDashboard, MetaAdsDashboardSkeleton } from "@/components/ads/meta-ads-dashboard";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Skeleton } from "@/components/ui/skeleton";
import { parseMetaAdsReport } from "@/lib/ads/meta-ads";
import { routes } from "@/lib/routes";
import { ADS_RANGE_OPTIONS, parseStoreRange } from "@/lib/stores/range";

export const maxDuration = 180;

const platforms = [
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
  const platform = params.platform === "google" ? "google" : "meta";
  const range = parseStoreRange(params, undefined, ADS_RANGE_OPTIONS);

  return (
    <>
      <ButtonGroup aria-label="Ad platform" className="mb-4">
        {platforms.map(({ key, label }) => {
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
      {platform === "google" ? (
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

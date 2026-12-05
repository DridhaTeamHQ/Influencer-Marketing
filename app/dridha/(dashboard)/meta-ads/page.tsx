import { Suspense } from "react";
import { MetaAdsDashboard, MetaAdsDashboardSkeleton } from "@/components/ads/meta-ads-dashboard";

export default function MetaAdsPage(props: PageProps<"/dridha/meta-ads">) {
  return (
    <Suspense fallback={<MetaAdsDashboardSkeleton />}>
      <MetaAdsDashboard searchParams={props.searchParams} />
    </Suspense>
  );
}

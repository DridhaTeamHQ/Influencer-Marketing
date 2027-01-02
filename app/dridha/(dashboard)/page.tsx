import { Suspense } from "react";
import Link from "next/link";
import { after, connection } from "next/server";
import { UsersIcon } from "lucide-react";
import { channelLabel } from "@/components/ads/format";
import { AdFunnelLoading, AdFunnelSection } from "@/components/dashboard/ad-funnel";
import { AdSpendLoading, AdSpendSection } from "@/components/dashboard/ad-spend";
import { DashboardAutoRefresh } from "@/components/dashboard/auto-refresh";
import { CampaignsSection } from "@/components/dashboard/campaigns";
import { DailySection } from "@/components/dashboard/daily";
import { DashboardInsights, InsightsLoading } from "@/components/dashboard/insights";
import { ClicksResult, LinksPanel } from "@/components/dashboard/links";
import { PanelLoading, ResultLoading } from "@/components/dashboard/parts";
import { ResultPanel, ResultTab, ResultTabList, ResultTabs } from "@/components/dashboard/result-tabs";
import { FollowersResult, SocialPanel } from "@/components/dashboard/social";
import { PageHeader } from "@/components/page-header";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { getAdsOverview } from "@/lib/ads/overview";
import { catchUpDailyAds } from "@/lib/ads/daily-fetch";
import { syncAppUsersIfStale } from "@/lib/app-users/sync";
import { getAdFunnels, getMetaRegistered } from "@/lib/dashboard/ad-funnel";
import { getGrowthSummary } from "@/lib/dashboard/growth";
import { getLinksSummary } from "@/lib/dashboard/links";
import { prisma } from "@/lib/prisma";
import { canAccess } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { getCurrentUser } from "@/lib/session";
import { getSocialOverview } from "@/lib/social/overview";
import { ADS_RANGE_OPTIONS, parseStoreRange } from "@/lib/stores/range";
import { indiaToday } from "@/lib/stores/shared";

const DESCRIPTION = "What the ads cost, and the installs and app users they brought.";
const SOCIAL_DESCRIPTION = "Pick a result to see what’s behind it.";
/** The dates need more room than most headers' buttons, so they only go beside the title on a wide screen. */
const HEADER_CLASS = "sm:flex-col sm:items-start lg:flex-row lg:items-end";

/** Room for the AI to write the insights, also after the response. */
export const maxDuration = 180;

export default function DashboardPage(props: PageProps<"/dridha">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Dashboard({ searchParams }: { searchParams: PageProps<"/dridha">["searchParams"] }) {
  await connection();

  // Downloads, app users and ad spend are only for logins that can open those pages.
  const user = await getCurrentUser();
  const showGrowth = !!user && (["stores", "ads", "appUsers"] as const).every((section) => canAccess(user.role, section));

  // All time unless dates were picked, like on the App Users page. An old link such as ?range=30d
  // counts as picking those days. Days to come have no numbers yet, so dates stop at today.
  const today = indiaToday();
  const asked = parseStoreRange(await searchParams, today, { defaultKey: "all", endLagDays: 0 });
  const allTime = asked.key === "all";
  const upToToday = (day: string) => (day < today ? day : today);
  const dates = allTime ? asked : parseStoreRange({ from: upToToday(asked.from), to: upToToday(asked.to) });
  /** The same dates on the other pages. */
  const query = allTime ? "range=all" : `from=${dates.from}&to=${dates.to}`;

  // Each source streams in on its own, so a slow one holds nothing else up.
  const growth = showGrowth ? getGrowthSummary(dates, today) : null;
  // All time is the Ads Overview's own "All data". Read after `growth`, which reads the ads too: then
  // Google and Meta are asked once, not twice at the same time.
  const adDates = allTime ? parseStoreRange({}, today, ADS_RANGE_OPTIONS) : dates;
  const ads = growth && growth.catch(() => null).then(() => getAdsOverview(adDates, channelLabel, { withGroups: true }));
  const metaRegistered = growth && getMetaRegistered(adDates, today);
  const funnels = growth && ads && metaRegistered && getAdFunnels(growth, ads, metaRegistered);
  // Social numbers come in a day late: the same dates as the Social page, so both share one copy.
  // Only for logins without the numbers above, who would have an empty Dashboard otherwise.
  const social = showGrowth ? null : getSocialOverview(allTime ? parseStoreRange({ range: "all" }) : dates);
  const links = showGrowth ? null : getLinksSummary(dates);
  // Awaited further down the tree: a failure before then must not count as unhandled.
  for (const source of [growth, ads, metaRegistered, funnels, social, links]) source?.catch(() => {});
  // Reads new sign-ups after this response, so the next visit has them.
  if (showGrowth) after(() => syncAppUsersIfStale());
  if (showGrowth && asked.key !== "custom") after(catchUpDailyAds);

  if ((await prisma.influencer.count()) === 0) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UsersIcon />
            </EmptyMedia>
            <EmptyTitle>No influencers yet</EmptyTitle>
            <EmptyDescription>
              Add your first influencer to get their download link. Android and iOS clicks will show up here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button nativeButton={false} render={<Link href={routes.influencers} />}>
              Add influencer
            </Button>
          </EmptyContent>
        </Empty>
      </>
    );
  }

  return (
    <>
      {showGrowth && asked.key !== "custom" && <DashboardAutoRefresh today={today} />}
      <PageHeader
        title="Dashboard"
        description={
          showGrowth
            ? DESCRIPTION
            : allTime
              ? SOCIAL_DESCRIPTION
              : `${SOCIAL_DESCRIPTION} Percentages compare with the ${dates.days === 1 ? "day" : `${dates.days} days`} before.`
        }
        className={HEADER_CLASS}
      >
        <StoreRangeFilter range={dates} basePath={routes.dashboard} keys={["all"]} />
      </PageHeader>

      {showGrowth && (
        <Suspense fallback={<InsightsLoading />}>
          <DashboardInsights today={today} />
        </Suspense>
      )}

      {growth && metaRegistered && (
        <Suspense fallback={<AdSpendLoading />}>
          <AdSpendSection growth={growth} metaRegistered={metaRegistered} href={`${routes.ads}?platform=overview&${query}`} />
        </Suspense>
      )}

      {growth && (
        <Suspense fallback={<Skeleton className="mb-4 h-[40rem] rounded-xl" />}>
          <DailySection growth={growth} />
        </Suspense>
      )}

      {funnels && (
        <Suspense fallback={<AdFunnelLoading />}>
          <AdFunnelSection funnels={funnels} dates={dates} href={`${routes.ads}?platform=overview&${query}`} />
        </Suspense>
      )}

      {ads && (
        <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
          <CampaignsSection ads={ads} range={adDates} />
        </Suspense>
      )}

      {social && links && (
        <ResultTabs defaultValue="links">
          <ResultTabList>
            <ResultTab value="social" label="Followers">
              <Suspense fallback={<ResultLoading />}>
                <FollowersResult social={social} />
              </Suspense>
            </ResultTab>
            <ResultTab value="links" label="Link clicks">
              <Suspense fallback={<ResultLoading />}>
                <ClicksResult links={links} />
              </Suspense>
            </ResultTab>
          </ResultTabList>
          <ResultPanel value="social">
            <Suspense fallback={<PanelLoading />}>
              <SocialPanel social={social} href={`${routes.social}?${query}`} />
            </Suspense>
          </ResultPanel>
          <ResultPanel value="links">
            <Suspense fallback={<PanelLoading />}>
              <LinksPanel links={links} href={routes.influencers} />
            </Suspense>
          </ResultPanel>
        </ResultTabs>
      )}
    </>
  );
}

function DashboardSkeleton() {
  return (
    <>
      <PageHeader title="Dashboard" description={DESCRIPTION} className={HEADER_CLASS}>
        <Skeleton className="h-8 w-80 max-w-full" />
      </PageHeader>
      <Skeleton className="h-[30rem] rounded-xl" />
    </>
  );
}

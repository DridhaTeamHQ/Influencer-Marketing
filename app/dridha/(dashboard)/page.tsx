import { Suspense } from "react";
import Link from "next/link";
import { after, connection } from "next/server";
import { UsersIcon } from "lucide-react";
import {
  AdsPanel,
  CostResult,
  DownloadsPanel,
  DownloadsResult,
  UsersPanel,
  UsersResult,
} from "@/components/dashboard/growth";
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
import { syncAppUsersIfStale } from "@/lib/app-users/sync";
import { getGrowthSummary } from "@/lib/dashboard/growth";
import { getLinksSummary } from "@/lib/dashboard/links";
import { prisma } from "@/lib/prisma";
import { canAccess } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { getCurrentUser } from "@/lib/session";
import { getSocialOverview } from "@/lib/social/overview";
import { parseStoreRange } from "@/lib/stores/range";
import { indiaToday } from "@/lib/stores/shared";

const DESCRIPTION = "Pick a result to see what’s behind it.";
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
  // Social numbers come in a day late: the same dates as the Social page, so both share one copy.
  const social = getSocialOverview(allTime ? parseStoreRange({ range: "all" }) : dates);
  const links = getLinksSummary(dates);
  // Awaited further down the tree: a failure before then must not count as unhandled.
  for (const source of [growth, social, links]) source?.catch(() => {});
  // Reads new sign-ups after this response, so the next visit has them.
  if (showGrowth) after(() => syncAppUsersIfStale());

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

  // One entry per area: its result in the strip, and the panel that opens under it.
  const areas = [
    ...(growth
      ? [
          {
            key: "downloads",
            label: "Downloads",
            result: <DownloadsResult growth={growth} />,
            panel: <DownloadsPanel growth={growth} href={`${routes.stores}?${query}`} />,
          },
          {
            key: "users",
            label: "App users",
            result: <UsersResult growth={growth} />,
            panel: <UsersPanel growth={growth} href={`${routes.appUsers}?${query}`} />,
          },
          {
            key: "ads",
            label: "Cost per install",
            result: <CostResult growth={growth} />,
            panel: <AdsPanel growth={growth} href={`${routes.ads}?platform=overview&${query}`} />,
          },
        ]
      : []),
    {
      key: "social",
      label: "Followers",
      result: <FollowersResult social={social} />,
      panel: <SocialPanel social={social} href={`${routes.social}?${query}`} />,
    },
    {
      key: "links",
      label: "Link clicks",
      result: <ClicksResult links={links} />,
      panel: <LinksPanel links={links} href={routes.influencers} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={
          allTime
            ? DESCRIPTION
            : `${DESCRIPTION} Percentages compare with the ${dates.days === 1 ? "day" : `${dates.days} days`} before.`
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

      <ResultTabs defaultValue={showGrowth ? "downloads" : "links"}>
        <ResultTabList>
          {areas.map((area) => (
            <ResultTab key={area.key} value={area.key} label={area.label}>
              <Suspense fallback={<ResultLoading />}>{area.result}</Suspense>
            </ResultTab>
          ))}
        </ResultTabList>
        {areas.map((area) => (
          <ResultPanel key={area.key} value={area.key}>
            <Suspense fallback={<PanelLoading />}>{area.panel}</Suspense>
          </ResultPanel>
        ))}
      </ResultTabs>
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

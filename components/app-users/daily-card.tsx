import type { ComponentProps } from "react";
import { InfoIcon } from "lucide-react";
import { DailyTable } from "@/components/app-users/daily-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** As wide as the window, because the page's column is too narrow for this many columns; on small screens the two are the same. */
const WIDE = "mx-[min(0px,calc(50%-50vw+2rem))]";

/** The day by day table in its box, on the App Users page and the Dashboard. */
export function DailyCard({
  days,
  totals,
  same,
  showReferred,
  through,
  className,
}: ComponentProps<typeof DailyTable> & { className?: string }) {
  return (
    <Card className={cn(WIDE, className)}>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          Day by day
          <Tooltip>
            <TooltipTrigger
              render={<button type="button" aria-label="How these numbers are counted" className="text-muted-foreground hover:text-foreground" />}
            >
              <InfoIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent className="max-w-80 flex-col items-start gap-1.5 text-left">
              <p>Each source counts in its own way, so they never match exactly. Ad installs are already part of store downloads: don’t add them up.</p>
              <p>Downloads are first-time downloads, without reinstalls.</p>
              <p>Ads and app users are counted in India days. The stores’ days start at another hour (Google Play’s around 1 PM in India), so compare a week or more, not single days.</p>
              <p>Ad installs are what Meta and Google credit to their install campaigns. Installs from clicks campaigns only show in the downloads.</p>
              <p>Ad cost is the spend on install campaigns only. Per install divides it by the ad installs, as on the Ads page; per app user divides it by all new app users of days with spend, also those who didn’t come from an ad.</p>
              <p>App users are new accounts with a verified phone number. Their platform comes from the device id in the CMS; “Unknown” users have none.</p>
            </TooltipContent>
          </Tooltip>
        </CardTitle>
        <CardDescription>
          {through
            ? "Newest first. “Pending” means the store hasn’t published that day yet: the App Store takes a day or two, Google Play a few more."
            : "Newest first. “—” means that source has no number for the day."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DailyTable days={days} totals={totals} same={same} showReferred={showReferred} through={through} />
      </CardContent>
    </Card>
  );
}

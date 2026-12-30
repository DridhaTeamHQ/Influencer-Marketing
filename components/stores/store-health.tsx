import { MousePointerClickIcon, StarIcon, Trash2Icon } from "lucide-react";
import { StatCard } from "@/components/analytics/stat-card";
import { AccuracyInfo } from "@/components/stores/accuracy-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber, timeAgo } from "@/lib/format";
import type { AppStore } from "@/lib/generated/prisma/enums";
import { getPlayPageRate, getStoreRating } from "@/lib/stores/ratings";
import type { StoreRange } from "@/lib/stores/range";
import type { StoreReport } from "@/lib/stores/stats";

const NAMES: Record<AppStore, { store: string; phone: string; accent: "android" | "ios" }> = {
  GOOGLE_PLAY: { store: "Play Store", phone: "Android", accent: "android" },
  APP_STORE: { store: "App Store", phone: "iPhone", accent: "ios" },
};

type Props = { stores: { store: AppStore; report: StoreReport }[]; range: StoreRange };

const share = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : "—");

/** Do people keep and like the app: one simple number per box. */
export async function StoreHealth({ stores, range }: Props) {
  const single = stores.length === 1;
  const [ratings, page] = await Promise.all([
    Promise.all(stores.map(({ store }) => getStoreRating(store).catch(() => null))),
    single && stores[0]!.store === "GOOGLE_PLAY" ? getPlayPageRate(range) : null,
  ]);
  return (
    <div className={`grid gap-4 sm:grid-cols-2 ${single ? (page ? "lg:grid-cols-3" : "") : "lg:grid-cols-4"}`}>
      {stores.map(({ store, report: { totals: t, has, accuracy } }) => {
        const installs = t.downloads + t.reinstalls;
        return (
          <StatCard
            key={store}
            icon={<Trash2Icon />}
            accent={NAMES[store].accent}
            label={single ? "Uninstall rate" : `Uninstall rate, ${NAMES[store].phone}`}
            value={has.uninstalls ? share(t.uninstalls, installs) : "—"}
            hint={has.uninstalls ? `${formatNumber(t.uninstalls)} uninstalls ÷ ${formatNumber(installs)} installs` : "Not available yet"}
            tag={
              <AccuracyInfo
                accuracy={accuracy.uninstalls}
                reason={
                  store === "APP_STORE"
                    ? "Apple leaves out small numbers and the newest days, so the real rate is higher. Don’t compare it with Android’s."
                    : "Uninstalls in these dates, also of people who installed earlier."
                }
              />
            }
          />
        );
      })}
      {page && (
        <StatCard
          icon={<MousePointerClickIcon />}
          accent="android"
          label="Page visitors who install"
          value={share(page.installs, page.visitors)}
          hint={`${formatNumber(page.installs)} installs ÷ ${formatNumber(page.visitors)} visitors of our Play page`}
        />
      )}
      {stores.map(({ store }, i) => {
        const rating = ratings[i];
        return (
          <StatCard
            key={`${store}:rating`}
            icon={<StarIcon />}
            accent={NAMES[store].accent}
            label={single ? "Rating" : `${NAMES[store].store} rating`}
            value={rating?.average ? `${rating.average.toFixed(1)} ★` : "—"}
            hint={rating ? `${formatNumber(rating.count)} ratings in India, right now` : "Couldn’t be read just now"}
          />
        );
      })}
    </div>
  );
}

export function StoreHealthSkeleton({ count }: { count: number }) {
  return (
    <div className={`grid gap-4 sm:grid-cols-2 ${count === 4 ? "lg:grid-cols-4" : ""}`}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-28 rounded-xl" />
      ))}
    </div>
  );
}

/** What people wrote in the stores, newest first. */
export async function StoreReviews({ stores }: { stores: AppStore[] }) {
  const all = await Promise.all(
    stores.map((store) =>
      getStoreRating(store).then(
        ({ reviews }) => reviews.map((r) => ({ ...r, store })),
        () => [],
      ),
    ),
  );
  const reviews = all.flat().sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Newest reviews</CardTitle>
        <CardDescription>What people wrote, whatever dates are picked</CardDescription>
      </CardHeader>
      <CardContent className="max-h-96 overflow-y-auto">
        {reviews.length ? (
          <ul className="divide-y">
            {reviews.map((r) => (
              <li key={`${r.store}:${r.id}`} className="py-3 text-sm first:pt-0 last:pb-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className={r.stars <= 3 ? "font-medium text-destructive" : "font-medium"} aria-label={`${r.stars} of 5 stars`}>
                    {"★".repeat(r.stars)}
                    <span className="text-muted-foreground/40">{"★".repeat(5 - r.stars)}</span>
                  </span>
                  {stores.length > 1 && <Badge variant="outline">{NAMES[r.store].store}</Badge>}
                  <span className="text-xs text-muted-foreground">{timeAgo(new Date(r.date))}</span>
                </p>
                {r.title && <p className="mt-1 font-medium">{r.title}</p>}
                {r.text && <p className="mt-1 text-muted-foreground">{r.text}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">No written reviews yet</p>
        )}
      </CardContent>
    </Card>
  );
}

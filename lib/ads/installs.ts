import type { LinkResults } from "@/lib/ads/link-results";

/**
 * What an ad platform's spend bought in store installs, through its tracked link: Google Play
 * installs from the link's utm_source and App Store installs from its campaign. Shared by the Meta
 * Ads and Google Ads pages so both count the same way. Spend itself is the ad platform's own number
 * and is never changed here; it's only matched to the days the stores have published.
 */

type SpendDay = { date: string; spend: number };

/** One day of the ad platform (spend and its other numbers), with each store's installs; null means that store hasn't published the day. */
export type AdInstallDay<D extends SpendDay = SpendDay> = D & {
  play: number | null;
  apple: number | null;
  /** The App Store number comes from an uploaded App Store Connect export (exact), not Apple's report. */
  appleExact: boolean;
  /** Both counted stores together; null until every counted store has the day. */
  total: number | null;
};

/** Totals over the whole range; what the install cards show. */
export type AdInstallSummary = {
  /**
   * App Store installs are counted: App Store Connect is connected and there are numbers for the
   * link's campaign in these dates. Otherwise cost per install counts Google Play only, since
   * Apple's report leaves out small campaigns and "not named" isn't 0.
   */
  appleOn: boolean;
  appleCampaign: string;
  /** What Google Play installs are matched on, e.g. utm_campaign “meta”. */
  playTag: string;
  play: { installs: number; through: string | null };
  apple: {
    installs: number;
    through: string | null;
    /** Days whose number came from an upload, so they match App Store Connect. */
    exactDays: number;
    /**
     * Days with spend whose number came from Apple's report, which can show less; first and last of
     * them. Days without spend don't change cost per install, so they don't need an upload.
     */
    reportDays: number;
    reportFrom: string | null;
    reportTo: string | null;
  };
  /** Days every counted store has published: the only days cost per install looks at. */
  counted: {
    days: number;
    spend: number;
    play: number;
    apple: number;
    installs: number;
    costPerInstall: number | null;
    through: string | null;
  };
};

export type AdInstalls<D extends SpendDay = SpendDay> = AdInstallSummary & { days: AdInstallDay<D>[] };

const sum = <T>(list: T[], value: (item: T) => number | null) => list.reduce((s, item) => s + (value(item) ?? 0), 0);

export function adInstalls<D extends SpendDay>(
  daily: D[],
  results: LinkResults | null,
  { appleConnected }: { appleConnected: boolean },
): AdInstalls<D> {
  const byDate = new Map(results?.daily.map((d) => [d.date, d]));
  const appleOn = appleConnected && Boolean(results?.appleKnown);

  const days: AdInstallDay<D>[] = daily.map((day) => {
    const r = byDate.get(day.date);
    const play = r?.installs ?? null;
    const apple = appleOn ? (r?.appleInstalls ?? null) : null;
    const total = play === null ? null : !appleOn ? play : apple === null ? null : play + apple;
    return { ...day, play, apple, appleExact: apple !== null && Boolean(r?.appleExact), total };
  });

  const withPlay = days.filter((d) => d.play !== null);
  const withApple = days.filter((d) => d.apple !== null);
  const fromReport = withApple.filter((d) => !d.appleExact && d.spend > 0);
  const counted = days.filter((d) => d.total !== null);
  const countedSpend = sum(counted, (d) => d.spend);
  const countedInstalls = sum(counted, (d) => d.total);

  return {
    days,
    appleOn,
    appleCampaign: results?.appleCampaign ?? "",
    playTag: results?.playCampaign
      ? `utm_campaign “${results.playCampaign}”`
      : `utm_source “${results?.playSource || "—"}”`,
    play: { installs: sum(withPlay, (d) => d.play), through: withPlay.at(-1)?.date ?? null },
    apple: {
      installs: sum(withApple, (d) => d.apple),
      through: withApple.at(-1)?.date ?? null,
      exactDays: withApple.filter((d) => d.appleExact).length,
      reportDays: fromReport.length,
      reportFrom: fromReport[0]?.date ?? null,
      reportTo: fromReport.at(-1)?.date ?? null,
    },
    counted: {
      days: counted.length,
      spend: countedSpend,
      play: sum(counted, (d) => d.play),
      apple: sum(counted, (d) => d.apple),
      installs: countedInstalls,
      costPerInstall: countedInstalls ? countedSpend / countedInstalls : null,
      through: counted.at(-1)?.date ?? null,
    },
  };
}

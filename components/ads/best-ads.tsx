import { TriangleAlertIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CampaignKind } from "@/components/ads/campaign-kind-tabs";
import { loadBestMetaAds } from "@/lib/ads/best-ads";
import { loadGoogleCreatives } from "@/lib/ads/google-ads";
import type { StoreRange } from "@/lib/stores/range";

type BestRow = {
  key: string;
  name: string;
  /** Under the name, e.g. the ad set, or what kind of asset it is. */
  detail: string;
  url?: string | null;
  /** Why the platform doesn't show it. */
  disapproved?: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  installs: number;
};

/** The same ad often runs for both, with very different results. */
const PHONES = { android: "Android", ios: "iOS", unknown: "" };

const count = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

/** The ads with the most installs (or clicks) first, and what each one cost. */
function BestTable({ heading, rows, view, money }: { heading: string; rows: BestRow[]; view: CampaignKind; money: Intl.NumberFormat }) {
  const resultOf = (r: BestRow) => (view === "installs" ? r.installs : r.clicks);
  const sorted = [...rows].sort((a, b) => resultOf(b) - resultOf(a) || b.spend - a.spend);
  if (!sorted.length) return <p className="py-6 text-center text-sm text-muted-foreground">Nothing ran in these dates</p>;
  return (
    <div className="max-h-[28rem] overflow-auto rounded-lg border">
      <Table>
        <TableHeader className="sticky top-0 bg-card">
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">{heading}</TableHead>
            <TableHead className="text-right">{view === "installs" ? "Installs" : "Clicks"}</TableHead>
            <TableHead className="text-right">{view === "installs" ? "Cost per install" : "Cost per click"}</TableHead>
            <TableHead className="text-right">Spent</TableHead>
            <TableHead className="pr-4 text-right">Impressions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((r) => (
            <TableRow key={r.key}>
              <TableCell className="min-w-64 pl-4 whitespace-normal">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noreferrer" className="hover:underline">
                      {r.name}
                    </a>
                  ) : (
                    r.name
                  )}
                  {r.disapproved && (
                    <Badge variant="destructive" title={r.disapproved}>
                      Disapproved
                    </Badge>
                  )}
                </span>
                <span className="block text-xs text-muted-foreground">{r.detail}</span>
              </TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{count.format(resultOf(r))}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{resultOf(r) ? money.format(r.spend / resultOf(r)) : "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{money.format(r.spend)}</TableCell>
              <TableCell className="pr-4 text-right tabular-nums">{count.format(r.impressions)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const Unread = ({ platform }: { platform: string }) => (
  <p role="status" className="text-sm text-muted-foreground">
    {platform} couldn’t be asked about single ads just now. Try again later.
  </p>
);

export async function BestMetaAds({ range, view, money }: { range: StoreRange; view: CampaignKind; money: Intl.NumberFormat }) {
  const ads = await loadBestMetaAds(range).catch(() => null);
  if (!ads) return <Unread platform="Meta" />;
  return (
    <BestTable
      heading="Ad"
      view={view}
      money={money}
      rows={ads
        .filter((a) => a.kind === view && (a.spend || a.installs))
        .map((a) => ({ ...a, key: a.id, detail: [PHONES[a.phone], a.adSet].filter(Boolean).join(" · "), clicks: a.linkClicks }))}
    />
  );
}

export async function BestGoogleCreatives({ range, view, money }: { range: StoreRange; view: CampaignKind; money: Intl.NumberFormat }) {
  const creatives = await loadGoogleCreatives(range).then((s) => s.data, () => null);
  if (!creatives) return <Unread platform="Google" />;
  const own = creatives.filter((c) => c.app === (view === "installs"));
  const disapproved = own.filter((c) => c.disapproved);
  return (
    <div className="space-y-3">
      {disapproved.length > 0 && (
        <div role="alert" className="flex gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">
              Google disapproved {disapproved.length === 1 ? "1 of these" : `${disapproved.length} of these`}. Fix or replace {disapproved.length === 1 ? "it" : "them"} in Google Ads.
            </p>
            <ul className="mt-1 space-y-0.5">
              {disapproved.map((c) => (
                <li key={c.key}>
                  {c.name}: {c.disapproved}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <BestTable
        heading="Video or text"
        view={view}
        money={money}
        rows={own.filter((c) => c.spend || c.installs || c.disapproved).map((c) => ({ ...c, detail: c.kind }))}
      />
      <p className="text-xs text-muted-foreground">Google shows several of these together in one ad, so don’t add the rows up.</p>
    </div>
  );
}

import Link from "next/link";
import { PanelHeader, ResultValue } from "@/components/dashboard/parts";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";
import { PLATFORMS, engagementRate, isConnected, type ConnectedSummary, type PlatformSummary } from "@/lib/social/overview";

type Props = { social: Promise<PlatformSummary[]> };

const signed = (n: number | null) => (n === null ? "—" : `${n > 0 ? "+" : ""}${formatNumber(n)}`);
const rate = (r: number | null) => (r === null ? "—" : `${r}%`);

function socialTotals(overview: PlatformSummary[]) {
  const connected = overview.filter(isConnected);
  const sum = (pick: (s: ConnectedSummary) => number | null) => connected.reduce((total, s) => total + (pick(s) ?? 0), 0);
  return {
    connected: connected.length,
    followers: sum((s) => s.followers),
    netFollowers: sum((s) => s.current.netFollowers),
    views: sum((s) => s.current.views),
    interactions: sum((s) => s.current.interactions),
    /** Platforms whose numbers couldn't be read, so they're not in the totals. */
    failed: overview.filter((s) => s.status === "error").map((s) => PLATFORMS[s.platform].label),
  };
}

export async function FollowersResult({ social }: Props) {
  const t = socialTotals(await social);
  if (!t.connected) return <ResultValue value="—" hint="no account connected" />;
  return (
    <ResultValue
      value={formatNumber(t.followers)}
      hint={`${signed(t.netFollowers)} new`}
      aside={t.failed.length ? `(no ${t.failed.join(", ")})` : undefined}
    />
  );
}

export async function SocialPanel({ social, href }: Props & { href: string }) {
  const overview = await social;
  const t = socialTotals(overview);
  const net = t.netFollowers;
  return (
    <>
      <PanelHeader
        title={
          !t.connected
            ? "No social account could be read"
            : net > 0
              ? `${formatNumber(net)} new followers in these dates`
              : net < 0
                ? `${formatNumber(-net)} followers lost in these dates`
                : "No change in followers in these dates"
        }
        description="Followers are as of now; the rest is for these dates"
        href={href}
        page="Social"
      />
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-0">Platform</TableHead>
            <TableHead className="text-right">Followers</TableHead>
            <TableHead className="text-right">New</TableHead>
            <TableHead className="text-right">Views</TableHead>
            <TableHead className="text-right">Interactions</TableHead>
            <TableHead className="pr-0 text-right">Engagement</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {overview.map((s) => {
            const { label, href: page } = PLATFORMS[s.platform];
            return (
              <TableRow key={s.platform} className="hover:bg-transparent">
                <TableCell className="py-3 pl-0">{label}</TableCell>
                {isConnected(s) ? (
                  <>
                    <TableCell className="text-right tabular-nums">{s.followers === null ? "Hidden" : formatNumber(s.followers)}</TableCell>
                    <TableCell className="text-right tabular-nums">{signed(s.current.netFollowers)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(s.current.views)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(s.current.interactions)}</TableCell>
                    <TableCell className="pr-0 text-right tabular-nums">{rate(engagementRate(s.current))}</TableCell>
                  </>
                ) : (
                  <TableCell colSpan={5} className="pr-0 text-muted-foreground sm:text-right">
                    {/* On a phone the table scrolls sideways: narrow enough to be read without that. */}
                    <span className="block max-w-36 whitespace-normal sm:max-w-none">
                      {s.status === "error" ? "Couldn’t load the numbers." : "Not connected."}{" "}
                      <Link href={page} className="font-medium text-foreground underline underline-offset-4">
                        {s.status === "error" ? "See why" : "Connect"}
                      </Link>
                    </span>
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
        {t.connected > 1 && (
          <TableFooter className="bg-transparent">
            <TableRow className="hover:bg-transparent">
              <TableCell className="py-3 pl-0 whitespace-normal">
                {t.failed.length ? `Total without ${t.failed.join(", ")}` : "Total"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(t.followers)}</TableCell>
              <TableCell className="text-right tabular-nums">{signed(t.netFollowers)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(t.views)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(t.interactions)}</TableCell>
              <TableCell className="pr-0 text-right tabular-nums">{rate(engagementRate(t))}</TableCell>
            </TableRow>
          </TableFooter>
        )}
      </Table>
    </>
  );
}

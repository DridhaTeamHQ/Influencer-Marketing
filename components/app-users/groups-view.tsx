import { CodesTable } from "@/components/app-users/codes-table";
import { NotesInfo } from "@/components/stores/accuracy-badge";
import { StoreRangeFilter } from "@/components/stores/store-range-filter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getSignupGroups, type SignupPeriod } from "@/lib/app-users/groups";
import { syncAppUsersIfStale } from "@/lib/app-users/sync";
import { formatNumber } from "@/lib/format";
import { routes } from "@/lib/routes";
import { shiftStoreDay, type StoreRange } from "@/lib/stores/range";

const dayOnly = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });
const monthOf = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

/** App users by when they joined and by the referral code they entered. */
export async function GroupsView({ range, today }: { range: StoreRange; today: string }) {
  await syncAppUsersIfStale();
  const to = range.to < today ? range.to : today;
  const { weeks, months, codes } = await getSignupGroups({ from: range.from, to });
  /** The first and last week can stick out of the picked dates. */
  const weekLabel = ({ start }: SignupPeriod) => {
    const [a, b] = [start < range.from ? range.from : start, shiftStoreDay(start, 6)];
    return `${dayOnly(a)} – ${dayOnly(b > to ? to : b)}`;
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">{range.key === "all" ? "All time" : `${dayOnly(range.from)} – ${dayOnly(to)}`}</h2>
        <StoreRangeFilter range={range} basePath={routes.appUsers} params={{ tab: "groups" }} keys={["all"]} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <Tabs defaultValue="weeks" className="gap-4">
            <CardHeader>
              <CardTitle>
                When people joined{" "}
                <NotesInfo
                  label="How sign-ups are counted"
                  notes={[
                    "A sign-up is one new account in the app with a verified phone number, on the India day it was made.",
                    "Sign-ups = Android + iOS + accounts whose phone type isn’t recorded, so Android and iOS can add up to a little less.",
                    "“With a code” is the part of the sign-ups that typed a referral code.",
                  ]}
                />
              </CardTitle>
              <CardDescription>New app users per week or month, newest first</CardDescription>
            </CardHeader>
            <CardContent>
              <TabsList className="mb-3">
                <TabsTrigger value="weeks" className="px-2.5">Week</TabsTrigger>
                <TabsTrigger value="months" className="px-2.5">Month</TabsTrigger>
              </TabsList>
              <TabsContent value="weeks">
                <PeriodTable rows={weeks} label={weekLabel} heading="Week" />
              </TabsContent>
              <TabsContent value="months">
                <PeriodTable rows={months} label={({ start }) => monthOf(start)} heading="Month" />
              </TabsContent>
            </CardContent>
          </Tabs>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              Referral codes{" "}
              <NotesInfo
                label="How sign-ups per code are counted"
                notes={[
                  "How many new accounts typed this code when they signed up in the app.",
                  "Sign-ups = Android + iOS + accounts whose phone type isn’t recorded, so Android and iOS can add up to a little less.",
                ]}
              />
            </CardTitle>
            <CardDescription>
              {formatNumber(codes.reduce((s, c) => s + c.total, 0))} sign-ups with {formatNumber(codes.length)} different codes
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CodesTable codes={codes} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function PeriodTable({ rows, label, heading }: { rows: SignupPeriod[]; label: (row: SignupPeriod) => string; heading: string }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">No sign-ups in these dates</p>;
  return (
    <div className="max-h-[28rem] overflow-auto">
      <Table>
        <TableHeader className="sticky top-0 bg-card">
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-0">{heading}</TableHead>
            <TableHead className="text-right">Sign-ups</TableHead>
            <TableHead className="text-right">Android</TableHead>
            <TableHead className="text-right">iOS</TableHead>
            <TableHead className="pr-3 text-right">With a code</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.start}>
              <TableCell className="pl-0">{label(r)}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{formatNumber(r.total)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(r.android)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(r.ios)}</TableCell>
              <TableCell className="pr-3 text-right tabular-nums">{formatNumber(r.referred)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

import { stateTone, type CampaignState } from "@/lib/ads/campaign-status";

const TONES = {
  active: { badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400", dot: "bg-emerald-500" },
  paused: { badge: "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-400", dot: "bg-orange-500" },
  stopped: { badge: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400", dot: "bg-red-500" },
};

/** Active (green), Paused (orange), Ended / Removed (red), as Meta or Google says right now. Nothing when it couldn't be read. */
export function CampaignStateBadge({ state }: { state: CampaignState | null | undefined }) {
  if (!state) return null;
  const tone = TONES[stateTone(state)];
  return (
    <span
      title={state.detail}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone.badge}`}
    >
      <span className={`size-1.5 rounded-full ${tone.dot}`} />
      {state.label}
    </span>
  );
}

/** "1 active · 2 paused" for a list of campaigns; empty when no state is known. */
export function stateSummary(states: (CampaignState | null | undefined)[]) {
  const known = states.filter((s): s is CampaignState => Boolean(s));
  const count = (tone: string) => known.filter((s) => stateTone(s) === tone).length;
  return [
    count("active") && `${count("active")} active`,
    count("paused") && `${count("paused")} paused`,
    count("stopped") && `${count("stopped")} stopped`,
  ]
    .filter(Boolean)
    .join(" · ");
}

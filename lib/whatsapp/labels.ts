/** Used by the page and its client forms, so nothing server-only here. */
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** 0 -> "12:00 AM", 13 -> "1:00 PM". */
export const hourLabel = (hour: number) => `${hour % 12 || 12}:00 ${hour < 12 ? "AM" : "PM"}`;

export function scheduleLabel(s: { frequency: "DAILY" | "WEEKLY"; hour: number; weekday: number | null }) {
  const day = s.frequency === "WEEKLY" && s.weekday !== null ? `Every ${WEEKDAYS[s.weekday]}` : "Every day";
  return `${day} at ${hourLabel(s.hour)}`;
}

/** What the link route streams to the page while a number is being linked. */
export type LinkEvent =
  | { type: "qr"; image: string }
  | { type: "scanned" }
  | { type: "linked"; phoneNumber: string }
  | { type: "error"; message: string };

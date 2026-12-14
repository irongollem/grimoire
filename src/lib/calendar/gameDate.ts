import { isBlankCalendar } from "@/settings/index";

interface GameDateAdapter {
  id: string;
  epochName: string;
  months: ReadonlyArray<{ num: number; name: string }>;
}

/** "14 Mirtul 1492 DR": the month is looked up by `num`, the epoch appended only if non-empty. */
export function formatGameDate(adapter: GameDateAdapter, year: number, month: number, day: number): string {
  const monthName = adapter.months.find((m) => m.num === month)?.name;
  const parts = [String(day)];
  if (monthName) parts.push(monthName);
  parts.push(String(year));
  if (adapter.epochName) parts.push(adapter.epochName);
  return parts.join(" ");
}

/**
 * The campaign's in-game today as players read it, or null while the DM has not set one (#1437 y7).
 *
 * "Set" means a calendar is chosen. The date columns are never empty (they default to 1, 1, 1), so a
 * campaign with no calendar read as "Month 1 1, 1" in the player header. A new campaign cannot be
 * saved without a calendar and takes its year from it, so a campaign on the blank calendar is one
 * whose DM has not got to the calendar yet; its date is shown again once they choose one.
 */
export function campaignDateLabel(adapter: GameDateAdapter, year: number, month: number, day: number): string | null {
  if (isBlankCalendar(adapter)) return null;
  return formatGameDate(adapter, year, month, day);
}

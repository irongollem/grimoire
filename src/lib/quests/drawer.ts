/** The quest drawer's width bounds, in rem (#1183). */
export const DRAWER_MIN_REM = 20;
export const DRAWER_MAX_REM = 40;
export const DRAWER_DEFAULT_REM = 25;

/** Keeps a dragged or stored width inside the bounds; anything unreadable is the default. */
export function clampDrawerWidth(rem: number): number {
  if (!Number.isFinite(rem)) return DRAWER_DEFAULT_REM;
  return Math.min(DRAWER_MAX_REM, Math.max(DRAWER_MIN_REM, rem));
}

/**
 * What the drawer's wide part holds, said on the control that opens it. A bare chevron hid it so well that its own
 * author forgot the payoffs were there (10 Dec 2026), so the tab names the contents instead of "Open wide".
 * The quest's own payoffs and a beat's both include unlocking another quest.
 */
export function wideHint(mode: "quest" | "beat"): string {
  return mode === "beat" ? "Payoffs, loot and prep" : "Payoffs, clocks and sub-quests";
}

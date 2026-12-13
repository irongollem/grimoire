/**
 * How long a session may run before the app says so. A session forgotten overnight buries the next week's session:
 * the new evening cannot start while the old one is open, and every reveal in between posts to players' chat.
 * Eight hours is past a long evening and well short of "the DM closed the laptop on Thursday". The one place the
 * number lives: the live chip, the dashboard widget and the app-load prompt all ask `isStaleSession`.
 */
export const STALE_SESSION_HOURS = 8;

const STALE_MS = STALE_SESSION_HOURS * 60 * 60 * 1000;

/** True when a session that started at `startedAt` has been open for more than `STALE_SESSION_HOURS`. */
export function isStaleSession(startedAt: string | null, now: number = Date.now()): boolean {
  if (!startedAt) return false;
  const started = Date.parse(startedAt);
  if (Number.isNaN(started)) return false;
  return now - started > STALE_MS;
}

/** "Running since Sun 11:03", in the same en-GB day and clock the session log uses. */
export function runningSinceLabel(startedAt: string): string {
  const at = new Date(startedAt);
  const day = at.toLocaleDateString("en-GB", { weekday: "short" });
  const clock = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `Running since ${day} ${clock}`;
}

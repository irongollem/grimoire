// The door page's seats: who is at the next sitting and how (`agent_session_seats`, rules in `public/seats.ts`).
import { allowedPresence, defaultPresence, isPresence, type Presence, type SpeechConsent } from "@/aiTable/public/seats";

export interface SeatMember {
  id: string;
  consent: SpeechConsent;
}

/**
 * The seat map with a seat for every member who has none yet: the one their last sitting gave them, else the default
 * (there, and speaking where the AI may speak for them). A seat already chosen is left alone, so the page can fill in
 * a party member who joined since without undoing what the player picked.
 */
export function fillSeats(
  chosen: Readonly<Record<string, Presence>>,
  members: readonly SeatMember[],
  previous: Readonly<Record<string, Presence>>,
): Record<string, Presence> {
  const out: Record<string, Presence> = { ...chosen };
  for (const m of members) {
    if (out[m.id] === undefined) out[m.id] = allowedPresence(previous[m.id] ?? defaultPresence(m.consent), m.consent);
  }
  return out;
}

/** The rows of `agent_session_seats` as a map by party member; a value outside the three presences is not a seat. */
export function seatMap(rows: ReadonlyArray<{ party_member_id: string; presence: string }>): Record<string, Presence> {
  const out: Record<string, Presence> = {};
  for (const r of rows) if (isPresence(r.presence)) out[r.party_member_id] = r.presence;
  return out;
}

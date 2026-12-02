// Who sits at a sitting of the AI table (2 Dec 2026). The player chooses, before sitting down, for each of the rest
// of the party: away, there and only acting, or there and speaking for themselves. A seat is a row of
// `agent_session_seats`, so a multiplayer table can later give a seat to a person.
//
// Pure, and edge-safe: `supabase/functions/agent-turn` imports it by relative path, so its imports stay relative.

/** Away from the party this sitting; at the table and only acting (the Narrator tells what they do); or speaking. */
export type Presence = "absent" | "present" | "speaking";

export const PRESENCES: readonly Presence[] = ["absent", "present", "speaking"];

export function isPresence(value: unknown): value is Presence {
  return typeof value === "string" && (PRESENCES as readonly string[]).includes(value);
}

/** What decides whether the AI may speak for a party member: their player's word, and whether anyone plays them. */
export interface SpeechConsent {
  /** `party_members.ai_speaks`: their player's word that the AI may speak for them. */
  aiSpeaks: boolean;
  /** `party_members.is_dm_managed`. */
  dmManaged: boolean;
  /** `party_members.owner_user_id` is set. */
  owned: boolean;
  /** A member of the campaign holds this character (`campaign_members.party_member_id`). */
  claimed: boolean;
}

/**
 * Whether the AI may speak as this party member. The consent is their player's (`ai_speaks`, set on the sheet): a
 * voice made up for someone else's character is the one thing the table must not do. A character nobody plays (the
 * Dungeon Master's own, with no owner and no claim, as the runner tells them apart) has no one else to ask: it is the
 * DM's, and the DM is the one at the table. Requiring the switch for those left a demo's whole party mute while the
 * player begged them for a word (2 Dec 2026).
 */
export function aiMaySpeak(c: SpeechConsent): boolean {
  const played = !c.dmManaged && (c.owned || c.claimed);
  return !played || c.aiSpeaks;
}

/** The seat a party member takes when the player has not chosen: there, and speaking where the AI may speak for them. */
export function defaultPresence(c: SpeechConsent): Presence {
  return aiMaySpeak(c) ? "speaking" : "present";
}

/** A chosen seat within what is allowed: speaking only where the AI may speak for them, else present. */
export function allowedPresence(chosen: Presence, c: SpeechConsent): Presence {
  return chosen === "speaking" && !aiMaySpeak(c) ? "present" : chosen;
}

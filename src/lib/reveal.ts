import type { Ref } from "vue";
import type { Audience, AudienceValue } from "@/types/audience.types";

/**
 * Revealing an entity to players means two independent things, and both matter:
 *
 *   **who** — which party members can see it at all
 *   **what** — how much of it they see (an NPC's fields, a monster's stat
 *              block, a location's description / NPCs / inventory)
 *
 * "Who" is identical everywhere and belongs in one control. "What" differs per
 * entity and belongs in a slot. Losing the second half is the failure mode to
 * guard against: several surfaces today offer only "who", which silently makes
 * the reveal less useful than the one next to it.
 *
 * Beneath "who" there are two storage models — the audience value (`audience` + `audience_members`) on
 * the world tables, beats and discoveries, and a `player_visible_to[]` column on the seven tables that
 * keep it until #1292 PR 6c/6d. The control must not know which it is talking to, hence this adapter:
 * four operations that both models can implement. `useMonsterVisibility` already exposes exactly these
 * names, so it satisfies the interface as-is.
 */
export interface RevealAdapter {
  isMemberVisible(memberId: string): boolean;
  toggleMember(memberId: string): void;
  /** Reveal to the whole party in one action. */
  setWholeParty(): void;
  /** Hide from everyone. */
  unshare(): void;
  /**
   * How widely it is revealed, when the stored value already says so (#1292: an audience of `party` or `nobody`).
   * Without it the control derives the state from the loaded party, which reads a whole-party row as hidden while
   * the party is still loading, or in a campaign with no characters yet.
   */
  storedState?(): PartyRevealState | null;
}

/**
 * Which shape the reveal control wears. The presentations themselves are
 * documented on `RevealControl`'s `form` prop; the union lives here because six
 * components declare it — the control plus one wrapper per storage model — and
 * when it was written out six times, adding `inline` to the control left the
 * five wrappers unable to pass it through.
 */
export type RevealForm = "button" | "overlay" | "inline";

/** How widely an entity is currently revealed. Drives the button's appearance. */
export type PartyRevealState = "private" | "partial" | "everyone";

export function revealState(
  partyIds: readonly string[],
  isMemberVisible: (id: string) => boolean,
): PartyRevealState {
  if (!partyIds.length) return "private";
  const seen = partyIds.filter(isMemberVisible).length;
  if (seen === 0) return "private";
  return seen === partyIds.length ? "everyone" : "partial";
}

/**
 * Button text. Names the audience rather than the mechanism — a DM is deciding
 * who is looking at something, not operating a visibility system. An entry in
 * the Open Book (#1085) is the widest audience there is, so it outranks the
 * party states; it is a flag beside them rather than a fourth `PartyRevealState`
 * because the book is not part of the party and only some controls can know it.
 */
export function revealLabel(state: PartyRevealState, sharedCount: number, inBook = false): string {
  if (inBook) return "In the book";
  if (state === "everyone") return "Whole party";
  if (state === "partial") return `${sharedCount} player${sharedCount === 1 ? "" : "s"}`;
  return "Hidden";
}

/**
 * Adapter over a `player_visible_to: string[]` column, which the seven tables not yet on the audience value keep
 * (notes, puzzles, recipes, handouts, NPC memories, canon entries and lore passages) until #1292 PR 6c/6d.
 *
 * `partyIds` is a getter rather than a value because the party can load after
 * the control mounts, and "reveal to the whole party" must mean the party as it
 * is at the moment of the click.
 *
 * `onChange` fires once per user action, with the new list. Persisting belongs
 * here rather than in a watcher on `visibleTo`, and the difference is not
 * stylistic: a watcher that saves will re-fire when the save's refetch pushes a
 * fresh array back into the ref, because the identity changed even though the
 * contents did not. That is an endless write loop — and on entities that
 * re-embed on save, an endless loop of edge-function calls behind it.
 *
 * Omit `onChange` where a parent owns saving, such as an editor with its own
 * Save button.
 */
export function arrayRevealAdapter(
  visibleTo: Ref<string[]>,
  partyIds: () => readonly string[],
  onChange?: (next: string[]) => void,
): RevealAdapter {
  const apply = (next: string[]) => {
    visibleTo.value = next;
    onChange?.(next);
  };
  return {
    isMemberVisible: (id) => visibleTo.value.includes(id),
    toggleMember: (id) =>
      apply(
        visibleTo.value.includes(id)
          ? visibleTo.value.filter((existing) => existing !== id)
          : [...visibleTo.value, id],
      ),
    setWholeParty: () => apply([...partyIds()]),
    unshare: () => apply([]),
  };
}

// ── The stored audience (#1292 PR 6a) ─────────────────────────────────────────────────────────────────────────────
// A discovery and a quest beat hold their audience as a value: nobody, the party, or named members. Every DM screen
// reads and writes it through these four functions, so none re-derives "the whole party" from a list of ids.

export interface AudienceMember {
  id: string;
  name: string;
}

/** The party itself, not today's list of it: a character who joins later is in it without a write. */
export function wholePartyAudience(): AudienceValue {
  return { audience: "party", audience_members: [] };
}

/** Nobody: the row is kept but no character reads it. */
export function nobodyAudience(): AudienceValue {
  return { audience: "nobody", audience_members: [] };
}

/**
 * The value for a set of ticked characters. None is nobody; every character of the party is the party (ticking all
 * the boxes means the party, so a character who joins later is shown it too, #1259); anything else is those members.
 * An empty `party` (not loaded yet) never turns a list into "the party".
 */
export function audienceFromMembers(chosen: readonly string[], party: readonly string[]): AudienceValue {
  const ids = [...new Set(chosen)];
  if (ids.length === 0) return nobodyAudience();
  if (party.length > 0 && party.every((id) => ids.includes(id))) return wholePartyAudience();
  return { audience: "members", audience_members: ids };
}

/** Whether one character is in the audience, as the database's rule answers it for a character of the campaign. */
export function audienceIncludes(value: AudienceValue, memberId: string): boolean {
  if (value.audience === "party") return true;
  return value.audience === "members" && value.audience_members.includes(memberId);
}

/** Who is in the audience now, as ids of the given party. For a control that ticks and unticks one character. */
export function audienceMemberIds(value: AudienceValue, party: readonly string[]): string[] {
  if (value.audience === "party") return [...party];
  return value.audience === "members" ? [...value.audience_members] : [];
}

/**
 * The words for who a row is shown to: "Whole party", "No one", a name or two ("Brannigan", "Brannigan and Edda")
 * and, from three or when a name is unknown, "3 of 4".
 */
export function audienceLabel(audience: Audience, members: readonly string[], party: readonly AudienceMember[]): string {
  if (audience === "party") return "Whole party";
  if (audience === "nobody") return "No one";
  const names = members.flatMap((id) => party.find((member) => member.id === id)?.name ?? []);
  if (names.length === members.length && names.length === 1) return names[0];
  if (names.length === members.length && names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${members.length} of ${party.length}`;
}

/**
 * An exported row's audience pair made to satisfy the database's check ((audience = 'members') = members non-empty):
 * 'members' with no one names no one, so it is nobody; the other values carry no members. An unknown value is nobody,
 * the reading that widens no one's access.
 */
export function audienceFromBackupRow(audience: unknown, members: readonly string[] | null | undefined): AudienceValue {
  if (audience === "party") return wholePartyAudience();
  if (audience === "members" && members && members.length > 0) return { audience: "members", audience_members: [...members] };
  return nobodyAudience();
}

/**
 * The audience an exported row carried before #1292 6a, as the pair it is now: `visible_to` NULL meant the whole
 * party, an empty list nobody, a list those members. A backup in someone's hands is old data to translate on import,
 * the way the migration translated the rows already stored; it is not a second path through the app.
 */
export function audienceFromVisibleTo(visibleTo: readonly string[] | null | undefined): AudienceValue {
  if (visibleTo == null) return wholePartyAudience();
  if (visibleTo.length === 0) return nobodyAudience();
  return { audience: "members", audience_members: [...visibleTo] };
}

/**
 * The audience an exported row carried before #1292 6b, as the pair it is now: the `shared_with_party` latch meant
 * the whole party, otherwise a list meant those members and an empty list nobody. A list that names everyone but
 * is not latched stays members: it never becomes "the party" because it happens to name everyone. As with
 * `audienceFromVisibleTo`, this is for old data in someone's hands (a backup or a `.grimoire` bundle), not a
 * second path through the app.
 */
export function audienceFromLatch(
  playerVisibleTo: readonly string[] | null | undefined,
  sharedWithParty: boolean | null | undefined,
): AudienceValue {
  if (sharedWithParty) return wholePartyAudience();
  if (playerVisibleTo == null || playerVisibleTo.length === 0) return nobodyAudience();
  return { audience: "members", audience_members: [...playerVisibleTo] };
}

/**
 * Adapter over a stored audience value, for the reveal control of anything that holds `audience` +
 * `audience_members`. `partyIds` is a getter (the party can load after the control mounts). Ticking every
 * character makes the party (`audienceFromMembers`); "whole party" is the party itself, never today's list of it.
 * `onChange` fires once per user action with the new value, for the same reason `arrayRevealAdapter`'s does.
 */
export function audienceRevealAdapter(
  value: Ref<AudienceValue>,
  partyIds: () => readonly string[],
  onChange?: (next: AudienceValue) => void,
): RevealAdapter {
  const apply = (next: AudienceValue) => {
    value.value = next;
    onChange?.(next);
  };
  return {
    isMemberVisible: (id) => audienceIncludes(value.value, id),
    toggleMember: (id) => {
      const party = partyIds();
      // A whole-party row cannot be narrowed to "everyone but one" without the party list; writing from an
      // unloaded party would store just this one character.
      if (value.value.audience === "party" && party.length === 0) return;
      const current = audienceMemberIds(value.value, party);
      apply(audienceFromMembers(current.includes(id) ? current.filter((existing) => existing !== id) : [...current, id], party));
    },
    setWholeParty: () => apply(wholePartyAudience()),
    unshare: () => apply(nobodyAudience()),
    storedState: () => (value.value.audience === "party" ? "everyone" : value.value.audience === "nobody" ? "private" : null),
  };
}

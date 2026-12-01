// Relative, with its extension: the AI table's server reads this rule too (`_shared/agent/characterIo.ts`).
import { levelForXp } from "../types/party.types.ts";

/**
 * How a campaign's characters gain levels (#1021 row 27). With the Experience Points rule on, by XP (PHB 2014
 * "Beyond 1st Level", the advancement table); otherwise by milestone, when the story reaches a point the DM chose
 * and the campaign's party level rises past the character.
 */
export type LevellingMode = "experience" | "milestone";

export interface LevelEarnedInput {
  mode: LevellingMode;
  /** The character's level, with any level it holds and has not spent: a level the DM has granted stops the prompt. */
  level: number;
  experiencePoints: number | null | undefined;
  /** The campaign's party level; null until the DM sets one or a milestone is reached. */
  partyLevel: number | null;
}

/**
 * Whether a character may level up now: only when it holds a level to spend (#1298). Experience and milestones do not
 * make it ready; they are reasons for the DM to grant one (`levelEarned`).
 */
export function readyToLevelUp(unspentLevels: number): boolean {
  return unspentLevels > 0;
}

/**
 * Why the DM might grant this character a level, or null when there is no reason. A prompt for the DM, never
 * readiness: by XP the table's advancement is past the level, by milestone the party level is.
 */
export function levelEarned(input: LevelEarnedInput): LevellingMode | null {
  if (input.mode === "experience") return levelForXp(input.experiencePoints ?? 0) > input.level ? "experience" : null;
  return input.partyLevel !== null && input.level < input.partyLevel ? "milestone" : null;
}

/** How many levels a character is below the party level; 0 when it is level with it or the party level is unset. */
export function levelsBehindParty(input: { level: number; partyLevel: number | null }): number {
  return input.partyLevel === null ? 0 : Math.max(0, input.partyLevel - input.level);
}

/** The most levels a character can hold, spent or not. */
export const MAX_CHARACTER_LEVEL = 20;

/**
 * The state a character shows in the DM's level-up tool, in words: a level it holds, a level it earned by experience,
 * how far it is below the party level, or nothing.
 */
export function grantNote(input: { unspent: number; earned: LevellingMode | null; behind: number; partyLevel: number | null }): string | null {
  if (input.unspent > 0) return input.unspent === 1 ? "1 level to spend" : `${input.unspent} levels to spend`;
  if (input.earned === "experience") return "Earned a level (experience)";
  if (input.behind > 0 && input.partyLevel !== null) return `Below the party's level ${input.partyLevel}`;
  return null;
}

/**
 * Whether the DM presses Level Up for this character, rather than its player. The maintainer (19 Nov 2026): the
 * player presses it, and the DM only for a character nobody plays: one with no owner, or one the DM owns. Not
 * `is_dm_managed`: that marks a character the DM offered, and it stays set after a player claims the character.
 */
export function dmLevelsUp(member: { owner_user_id: string | null }, dmUserId: string | null): boolean {
  return member.owner_user_id === null || member.owner_user_id === dmUserId;
}

/**
 * Which Level Up a sheet offers its viewer: the DM's (opens the editor), the player's (the level-up flow), or none.
 * A DM sees it only for a character nobody plays; a player only on a sheet that shows player actions.
 */
export function levelUpAction(input: {
  ready: boolean;
  viewerIsDm: boolean;
  viewerId: string | null;
  member: { owner_user_id: string | null };
  hidePlayerActions: boolean;
}): "dm" | "player" | null {
  if (!input.ready) return null;
  if (input.viewerIsDm) return dmLevelsUp(input.member, input.viewerId) ? "dm" : null;
  return input.hidePlayerActions ? null : "player";
}

/**
 * What a sheet offers when the character has earned a level it does not yet hold (#1298): the DM of a character
 * nobody else plays gives it ("give"); a player is told their DM hands it out ("wait"); anyone else sees nothing.
 */
export function levelGrantAction(input: {
  ready: boolean;
  earned: LevellingMode | null;
  viewerIsDm: boolean;
  viewerId: string | null;
  member: { owner_user_id: string | null };
  hidePlayerActions: boolean;
}): "give" | "wait" | null {
  if (input.ready || input.earned === null) return null;
  if (input.viewerIsDm) return dmLevelsUp(input.member, input.viewerId) ? "give" : null;
  return input.hidePlayerActions ? null : "wait";
}

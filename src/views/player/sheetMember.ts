import type { PartyMember } from "@/types/party.types";

/**
 * Which character the sheet shows, or why it shows none. A character that is named (played at the AI table, linked
 * to the player, or passed in) but whose party has not arrived yet is `loading`, never `none`: "No character linked"
 * with a Create Character button flashed at a DM sitting down at the table.
 */
export function sheetMember(
  memberId: string | null,
  party: readonly PartyMember[] | undefined,
  partyPending: boolean,
): { state: "member"; member: PartyMember } | { state: "loading" } | { state: "none" } {
  if (!memberId) return { state: "none" };
  const member = party?.find((m) => m.id === memberId);
  if (member) return { state: "member", member };
  return partyPending ? { state: "loading" } : { state: "none" };
}

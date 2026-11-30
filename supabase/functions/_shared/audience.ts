// The audience value (#1292): who a row is shown to, held as `audience` + `audience_members` on beats, discoveries
// and (since PR 6b) the world tables. The rule is the database's `in_audience`; this is its edge twin, written once
// so no function re-derives it.
//
//   nobody   the DM alone
//   party    every character in the campaign, whoever joins later
//   members  exactly the characters in `audience_members`
//
// A list is never turned into 'party' because it names everyone: 'party' is something a DM chose.
//
// Pure: no I/O.

export type Audience = "nobody" | "party" | "members";

export interface AudienceValue {
  audience: Audience;
  audience_members: string[];
}

export const NOBODY: AudienceValue = { audience: "nobody", audience_members: [] };

/** Reads the pair off a row, whatever the driver returned; anything unreadable is nobody (fail closed). */
export function audienceOf(row: { audience?: unknown; audience_members?: unknown } | null | undefined): AudienceValue {
  const members = Array.isArray(row?.audience_members) ? row.audience_members.filter((v): v is string => typeof v === "string") : [];
  if (row?.audience === "party") return { audience: "party", audience_members: [] };
  if (row?.audience === "members" && members.length > 0) return { audience: "members", audience_members: members };
  return { audience: "nobody", audience_members: [] };
}

/** Whether this character is in the audience: the party reaches every character, 'members' only those named. */
export function audienceIncludes(value: AudienceValue, memberId: string): boolean {
  if (value.audience === "party") return true;
  return value.audience === "members" && value.audience_members.includes(memberId);
}

/** Whether the row is shown to anyone but the DM. */
export function audienceReachesPlayers(value: AudienceValue): boolean {
  return value.audience !== "nobody";
}

/** Named characters as a value: none is nobody, never the party. */
export function audienceFromMembers(ids: readonly string[]): AudienceValue {
  return ids.length === 0 ? { audience: "nobody", audience_members: [] } : { audience: "members", audience_members: [...ids] };
}

/** The value with this character added, or null when they are already in it (the party included). Only ever more. */
export function audienceWithMember(value: AudienceValue, memberId: string): AudienceValue | null {
  if (audienceIncludes(value, memberId)) return null;
  return { audience: "members", audience_members: [...value.audience_members, memberId] };
}

/**
 * APP CONVENTION (#1021 row 26): the party members the DM's runner lets the AI play, read from the party rows it already holds. For the
 * autopilot's stop and the label only: the server re-reads consent itself and refuses a `take_turn` on anyone else.
 */
export function standInIdsOf(members: readonly { id: string; ai_speaks?: boolean; ai_stands_in?: boolean }[]): ReadonlySet<string> {
  return new Set(members.filter((m) => m.ai_speaks === true && m.ai_stands_in === true).map((m) => m.id));
}

/**
 * A selection held to the number of picks the level takes. The count comes from the server and can change under an
 * open wizard (a refused level re-reads it, #1287): picks beyond the new count are dropped, oldest kept, so a step
 * that is no longer shown cannot hold Confirm shut with a pick nobody can see or clear.
 */
export function trimSelection(selected: ReadonlySet<string>, limit: number): Set<string> {
  if (selected.size <= limit) return new Set(selected);
  return new Set([...selected].slice(0, Math.max(0, limit)));
}

type Row = Record<string, unknown>;

/**
 * A backup made before #1449 names AI as a switch (`ai_enabled`); the database now has three stops. Read it the way
 * the migration read the rows: on is everything, off is smart search with the owner asked once about the middle stop,
 * and never chosen stays unchosen.
 */
export function upgradeLegacyAiLevel<T extends object>(campaign: T): T {
  if (!("ai_enabled" in campaign)) return campaign;
  const { ai_enabled, ...rest } = campaign as Row;
  if (ai_enabled === true) return { ...rest, ai_level: "everything" } as T;
  if (ai_enabled === false) return { ...rest, ai_level: "search", ai_level_reask: true } as T;
  return { ...rest, ai_level: null } as T;
}

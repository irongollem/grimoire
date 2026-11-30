// The levels a character has spent on classes. Pure and edge-importable (no imports).

/**
 * The levels a member row has spent on classes: `level` less the `unspent_levels` it holds. An effect that scales with level
 * (Barbarian Rage damage, a level-gated AC rule) counts the levels spent, as the server's fight does (`levels_spent`, the sum of
 * the class rows), so a browser building an engine subject from a member row must come to the same number rather than read
 * `member.level`, which includes the levels still unspent.
 */
export function levelsSpentOf(member: { level: number; unspent_levels: number }): number {
  return member.level - member.unspent_levels;
}

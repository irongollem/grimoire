import type { SpellcastingAbility, SpellcastingBlock, SpellcastingEntry } from "../../types/npc.types.ts";

/** What the resolver needs of a spell row; the client's `SpellIndexEntry` satisfies it structurally. */
export interface SpellNameIndexEntry {
  id: string;
  name: string;
  is_shared: boolean;
}

export interface UnmatchedSpells {
  frequency: string;
  names: string[];
}

export interface ResolvedSpellcasting {
  spellcasting: SpellcastingBlock | undefined;
  unmatched: UnmatchedSpells[];
}

const ABILITIES: readonly SpellcastingAbility[] = ["INT", "WIS", "CHA"];

/** Trailing "(5th level)" style annotations, then case, quotes, punctuation and spacing. */
export function normaliseSpellName(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/[‘’ʼ`]/g, "'")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function buildLookup(index: readonly SpellNameIndexEntry[]): Map<string, string> {
  const byName = new Map<string, SpellNameIndexEntry>();
  for (const spell of index) {
    const key = normaliseSpellName(spell.name);
    if (key === "") continue;
    const held = byName.get(key);
    // The campaign's own spell wins over a library one of the same name; otherwise the first stays.
    if (held === undefined || (held.is_shared && !spell.is_shared)) byName.set(key, spell);
  }
  return new Map([...byName].map(([key, spell]) => [key, spell.id]));
}

/**
 * Turns the model's by-name spellcasting (#1285) into the stored shape. The model's value is untrusted: a malformed
 * block yields `undefined`. Names that match nothing in the index are returned in `unmatched`, grouped by frequency,
 * never dropped silently.
 */
export function resolveAiSpellcasting(
  ai: unknown,
  index: readonly SpellNameIndexEntry[],
  options: { keepStoredIds?: boolean } = {},
): ResolvedSpellcasting {
  if (!isRecord(ai) || !Array.isArray(ai.entries)) return { spellcasting: undefined, unmatched: [] };

  const lookup = buildLookup(index);
  const entries: SpellcastingEntry[] = [];
  const unmatched: UnmatchedSpells[] = [];

  for (const raw of ai.entries) {
    if (!isRecord(raw) || typeof raw.frequency !== "string") continue;
    // `spell_ids` is the stored form a `get` returned. A writer that may send it back (the MCP) opts in; the AI
    // generator does not, because a model invents ids.
    const hasStored = options.keepStoredIds === true && Array.isArray(raw.spell_ids);
    if (!Array.isArray(raw.spells) && !hasStored) continue;
    const stored: unknown[] = hasStored ? (raw.spell_ids as unknown[]) : [];
    const names: unknown[] = Array.isArray(raw.spells) ? raw.spells : [];
    const frequency = raw.frequency.trim();
    const ids: string[] = [];
    const missed: string[] = [];
    for (const id of stored) {
      if (typeof id === "string" && id !== "" && !ids.includes(id)) ids.push(id);
    }
    for (const name of names) {
      if (typeof name !== "string" || name.trim() === "") continue;
      const id = lookup.get(normaliseSpellName(name));
      if (id === undefined) missed.push(name.trim());
      else if (!ids.includes(id)) ids.push(id);
    }
    if (ids.length > 0) entries.push({ frequency, spell_ids: ids });
    if (missed.length > 0) {
      const group = unmatched.find((g) => g.frequency === frequency);
      if (group) group.names.push(...missed);
      else unmatched.push({ frequency, names: missed });
    }
  }

  if (entries.length === 0) return { spellcasting: undefined, unmatched };

  const block: SpellcastingBlock = { entries };
  const ability = ABILITIES.find((a) => a === ai.ability);
  if (ability) block.ability = ability;
  const saveDc = finiteNumber(ai.save_dc);
  if (saveDc !== undefined) block.save_dc = saveDc;
  const attackBonus = finiteNumber(ai.attack_bonus);
  if (attackBonus !== undefined) block.attack_bonus = attackBonus;
  return { spellcasting: block, unmatched };
}

/** The special ability that tells the DM which spells were left out, or `null` when none were. */
export function unmatchedSpellsAbility(unmatched: readonly UnmatchedSpells[]): { name: string; description: string } | null {
  if (unmatched.length === 0) return null;
  const lines = unmatched.map(({ frequency, names }) => `${frequency}: ${names.join(", ")}.`);
  return {
    name: "Spells not in your library",
    description: `${lines.join(" ")} Add them in Spellcasting once they are in your library.`,
  };
}

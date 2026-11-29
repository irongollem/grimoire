/**
 * What the monster generator is told about spellcasting (#1285). The stored `monster` system prompt has no
 * `spellcasting` key in its stat block, so a caster's spells came back as prose under special abilities and the
 * editor's Spellcasting section stayed empty. This is appended to the stored prompt by the `generate-entity-text`
 * function, so the stored row needs no migration to teach it. The model names spells; it is never asked for ids
 * (it invents them), and the client resolves the names against the spell index (`src/rules/statBlock/spellcastingByName.ts`).
 * No imports: an edge function reads this file.
 */
export const MONSTER_SPELLCASTING_PROMPT = `

When the creature casts spells, including when the text you were given has a Spellcasting or Innate Spellcasting trait, return them in "stat_block.spellcasting" and NOT in "special_abilities" or "actions". "spellcasting" is an object with exactly these keys:
- "ability": "INT", "WIS" or "CHA", the spellcasting ability.
- "save_dc": the spell save DC, a number.
- "attack_bonus": the spell attack bonus, a number.
- "entries": a list of { "frequency": string, "spells": string[] }, one per line of the trait. "frequency" is how often they are cast, for example "at will", "3/day each", "Cantrips (at will)" or "1st level (4 slots)". "spells" holds each spell's name exactly as published, one spell per array element, with no annotations in the name (write "Fireball", never "Fireball (self only)" or "fireball, 5th level").
Never return spell ids. Leave "spellcasting" out entirely for a creature that casts no spells. Any non-spell text of the trait (for example "requiring no material components") may stay as one short special ability named "Spellcasting" that has no spell list in it.`;

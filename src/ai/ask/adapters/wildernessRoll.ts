/**
 * The wilderness encounter's Roll route (#1449 round 4b), as pure logic: the card's Roll draws one situation from the
 * Grimoire Tables book's table for a habitat, with no model, as rows the DM picks at before anything is saved.
 * `wildernessAskAdapter.ts` wires the reads (tables, places, the Bestiary) and the save; this file holds what is rolled.
 *
 * Mapping, in one place:
 *  - Habitat: the card's `terrain` input, else the place's own (`habitatFor`, with a place that names neither terrain nor
 *    climate inheriting its parent's), else none: the roll then asks the DM to pick one and guesses nothing.
 *  - Rows: `situation` (the rolled entry's text; rollable, pinnable) and `how_many` (typed by the DM, default "1", never
 *    rolled). The creature is not a row of its own: it follows the situation, so a reroll of the situation moves it,
 *    and it is read off the entry's `ref` as the situation's small print names it.
 *  - Start as an encounter: only when the situation as it stands is the one the table rolled (typed over, it names no
 *    creature any more), its entry links a monster, that monster is in the Bestiary the campaign can see (its book is
 *    on), and "how many" is a whole number from 1 to 20. No difficulty is worked out here: that is the advisor's.
 */
import type { RolledPart } from "@/lib/ask/askRoll";
import { habitatFor, HABITATS, type Habitat } from "@/lib/names/biome";
import { BOOK_TABLE, TABLES_BOOK } from "@/lib/rollTables/tablesBook";
import { partSeed, rollTableText, type FindTable } from "@/ai/ask/rollers/tableRoll";
import { toTiptapJson } from "@/lib/tiptap/markdownToTiptap";
import type { RollNeedsBook } from "@/lib/ask/askRoll";
import type { CombatantDef } from "@/types/encounter.types";
import type { EntryRef } from "@/types/tableQuestion.types";

/** The most of one creature a combatant line holds (the encounter editor's own +/- control stops here). */
export const MAX_HOW_MANY = 20;

/** What a place says of its land; `parent_id` lets one that says nothing borrow from its parent. */
export interface HabitatPlace {
  id: string;
  parent_id: string | null;
  terrain: string | null;
  climate: string | null;
}

/** Where the habitat came from: the card's own pick, or the place. */
export type HabitatChoice = { habitat: Habitat; from: "card" | "place" };

const isHabitat = (word: string): word is Habitat => (HABITATS as readonly string[]).includes(word);

/** A place's habitat: its own terrain and climate, each falling back to the nearest ancestor that sets one. Null when the land says none of the six. */
export function placeHabitat(place: HabitatPlace, byId: ReadonlyMap<string, HabitatPlace>): Habitat | null {
  let terrain = place.terrain;
  let climate = place.climate;
  const seen = new Set<string>([place.id]);
  let up = place.parent_id === null ? undefined : byId.get(place.parent_id);
  while (up !== undefined && !seen.has(up.id) && (terrain === null || climate === null)) {
    seen.add(up.id);
    terrain = terrain ?? up.terrain;
    climate = climate ?? up.climate;
    up = up.parent_id === null ? undefined : byId.get(up.parent_id);
  }
  return habitatFor({ terrain, climate });
}

/** The habitat to roll: the card's pick wins, then the place's, else null (the DM must pick). An unknown word on the card is no pick. */
export function chooseHabitat(card: string | null, place: HabitatPlace | null, byId: ReadonlyMap<string, HabitatPlace>): HabitatChoice | null {
  if (card !== null && isHabitat(card)) return { habitat: card, from: "card" };
  const fromPlace = place === null ? null : placeHabitat(place, byId);
  return fromPlace === null ? null : { habitat: fromPlace, from: "place" };
}

/** The Bestiary row a landed entry's link names, when the campaign can see it. */
export interface VisibleMonster {
  id: string;
  name: string;
}

export interface WildernessRollEnv {
  find: FindTable;
  /** The monster a `ref` names among the Bestiary the campaign can see (books switched on, the DM's own); null when it is not there. */
  monsterFor: (ref: EntryRef) => VisibleMonster | null;
}

/** What the roll remembers of the situations it has landed on: their links, by the text they were rolled as. */
export interface WildernessLinks {
  /** The monster the situation names, or null when the text is not one the table rolled, links no monster, or the monster is not visible. */
  monsterOf: (situation: string) => VisibleMonster | null;
}

export type WildernessRolled =
  | { ok: true; parts: RolledPart[]; reroll: (key: string, seed: number, parts: readonly RolledPart[]) => RolledPart; links: WildernessLinks }
  | { ok: false; needsBook: RollNeedsBook };

/** "Forest": a habitat as the card names it. */
export const habitatLabel = (habitat: Habitat) => `${habitat.charAt(0).toUpperCase()}${habitat.slice(1)}`;

export function rollWilderness(env: WildernessRollEnv, habitat: Habitat, seed: number): WildernessRolled {
  const tableId = BOOK_TABLE.wilderness[habitat];
  const landed = new Map<string, VisibleMonster | null>();

  function situation(partSeedValue: number): RolledPart | null {
    const rolled = rollTableText(env.find, tableId, partSeedValue);
    if (rolled === null) return null;
    const monster = rolled.ref?.kind === "monster" ? env.monsterFor(rolled.ref) : null;
    landed.set(rolled.text, monster);
    // The small print names the table, and the creature the entry links when the campaign has it.
    const source = `${TABLES_BOOK.title} · ${rolled.tableName}${monster === null ? "" : ` · ${monster.name}`}`;
    const link = monster === null ? undefined : { label: `Open ${monster.name}`, to: `/monsters/${monster.id}` };
    return { key: "situation", label: "Situation", value: rolled.text, source, rollable: true, ...(link === undefined ? {} : { link }) };
  }

  const first = situation(partSeed(seed, "situation"));
  if (first === null) return { ok: false, needsBook: TABLES_BOOK };
  const howMany: RolledPart = { key: "how_many", label: "How many", value: "1", source: null, rollable: false };

  return {
    ok: true,
    parts: [first, howMany],
    reroll(key, newSeed, current) {
      const part = current.find((p) => p.key === key);
      if (key !== "situation") return part ?? howMany;
      return situation(newSeed) ?? part ?? first;
    },
    links: { monsterOf: (text) => landed.get(text) ?? null },
  };
}

const valueOf = (parts: readonly RolledPart[], key: string) => parts.find((p) => p.key === key)?.value ?? "";

/** "How many" as typed: a whole number from 1 to 20, else null. */
export function howMany(parts: readonly RolledPart[]): number | null {
  const text = valueOf(parts, "how_many").trim();
  if (!/^\d+$/.test(text)) return null;
  const count = Number(text);
  return count >= 1 && count <= MAX_HOW_MANY ? count : null;
}

/** An encounter's name from its situation: the first sentence, cut at a word when long. */
export function encounterName(situationText: string): string {
  const first = situationText.trim().split(/(?<=[.!?;])\s/)[0] ?? "";
  const line = first.replace(/[.!?;]+$/, "");
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1))}…`;
}

export type EncounterPlan =
  | { ok: true; name: string; description: string; combatants: CombatantDef[] }
  | { ok: false; error: string };

/** What "Start this as an encounter" saves for the parts as they stand, or why it cannot. `newId` mints the combatant slot's id. */
export function encounterPlan(parts: readonly RolledPart[], links: WildernessLinks, newId: () => string): EncounterPlan {
  const text = valueOf(parts, "situation").trim();
  if (text === "") return { ok: false, error: "Roll a situation first." };
  const monster = links.monsterOf(text);
  if (monster === null) {
    return { ok: false, error: "This situation names no creature from your Bestiary to start an encounter with. Copy it, or flesh it out." };
  }
  const count = howMany(parts);
  if (count === null) return { ok: false, error: `How many is a whole number from 1 to ${MAX_HOW_MANY}.` };
  return {
    ok: true,
    name: encounterName(text),
    description: toTiptapJson(text),
    combatants: [{ id: newId(), monster_id: monster.id, npc_id: null, count, faction_id: "enemy", custom_name: null }],
  };
}

/** The hand-off to the encounter's AI card: the situation as its concept, and the place when one was kept (the contract's `location_id`). */
export function wildernessFleshOut(parts: readonly RolledPart[], locationId: string | null): { concept: string; inputs: Record<string, unknown>; generator: string } {
  return { generator: "encounter", concept: valueOf(parts, "situation").trim(), inputs: locationId === null ? {} : { location_id: locationId } };
}

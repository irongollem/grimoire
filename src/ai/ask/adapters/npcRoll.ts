/**
 * The NPC's Roll route (#1449 round 4a, design frames 02 and 03), as pure logic: the card's Roll draws an NPC from the
 * Grimoire Tables book with no model, as seven parts the DM picks at before anything is saved. `npcAskAdapter.ts` wires
 * the reads (tables, species, places) and the save; this file holds what is rolled and how it is written.
 *
 * Each part is a pure function of (its table, its seed): the name from the names engine as the Name card resolves it
 * (Automatic culture, Meaningful engine, "both" kind), the species from the card or the campaign's own peoples, the rest
 * from the book's tables. What the DM gave the card (a name, a species, a role) is kept: it is the DM's word, not
 * rollable, and has no table to credit.
 */
import { createRng } from "@/lib/rng";
import type { RollNeedsBook, RolledPart } from "@/lib/ask/askRoll";
import { npcSpecies } from "@/lib/canon/npcSpecies";
import type { People } from "@/lib/canon/peoples";
import type { Biome, Era } from "@/lib/names/biome";
import { automaticCulture } from "@/lib/names/automatic";
import { buildNames } from "@/lib/names/meaningful";
import type { CulturePin } from "@/lib/names/resolve";
import type { NameCulture } from "@/lib/names/types";
import { BOOK_TABLE, TABLES_BOOK } from "@/lib/rollTables/tablesBook";
import { partSeed, rollTablePart, type FindTable } from "@/ai/ask/rollers/tableRoll";
import type { NpcInsert } from "@/types/npc.types";

/** The book that ships the name cultures (the Name card's own: `useNameCultures`' `NAMES_BOOK`). */
const NAMES_BOOK: RollNeedsBook = { slug: "grimoire-names", title: "Grimoire Names" };

/** What the roll reads from the campaign. */
export interface NpcRollEnv {
  find: FindTable;
  /** The world's peoples, for a species the card did not name. */
  peoples: readonly People[];
  names: {
    cultures: readonly NameCulture[];
    cultureById: (id: string) => NameCulture | null;
    /** The place's pins, nearest first (the card's "Where they stand"). */
    pins: readonly CulturePin[];
    biome: Biome | null;
    era: Era;
    /** The species the Name card offers, with the culture each pins. */
    speciesCultures: readonly { label: string; cultureId: string | null }[];
    avoid?: ReadonlySet<string>;
  };
}

/** What the card carried that the DM said: each is kept, not rolled. */
export interface NpcGiven {
  name: string;
  race: string;
  role: string;
}

export type NpcRolled =
  | { ok: true; parts: RolledPart[]; reroll: (key: string, seed: number, parts: readonly RolledPart[]) => RolledPart }
  | { ok: false; needsBook: RollNeedsBook }
  | { ok: false; error: string };

const TABLE_PARTS = [
  { key: "occupation", label: "Occupation", tableId: BOOK_TABLE.occupations },
  { key: "quirk", label: "Quirk", tableId: BOOK_TABLE.quirks },
  { key: "voice", label: "Voice", tableId: BOOK_TABLE.voices },
  { key: "want", label: "Wants", tableId: BOOK_TABLE.wants },
  { key: "hook", label: "Backstory hook", tableId: BOOK_TABLE.backstoryHooks },
] as const;

const given = (key: string, label: string, value: string): RolledPart => ({ key, label, value, source: null, rollable: false });
const valueOf = (parts: readonly RolledPart[], key: string) => parts.find((p) => p.key === key)?.value ?? "";

export function rollNpc(env: NpcRollEnv, said: NpcGiven, seed: number): NpcRolled {
  const name = said.name.trim();
  const race = said.race.trim();
  const role = said.role.trim();

  const needed = TABLE_PARTS.filter((spec) => !(spec.key === "occupation" && role !== ""));
  if (needed.some((spec) => env.find(spec.tableId) === null)) return { ok: false, needsBook: TABLES_BOOK };
  if (name === "" && env.names.cultures.length === 0) return { ok: false, needsBook: NAMES_BOOK };

  /** The species part: the card's pick, else one rolled at the world's shares, seeded. */
  function speciesPart(partSeedValue: number): RolledPart {
    if (race !== "") return given("species", "Species", race);
    const rolled = npcSpecies("", env.peoples, createRng(partSeedValue)).race;
    return { key: "species", label: "Species", value: rolled, source: rolled === "" ? null : "This campaign's peoples", rollable: rolled !== "" };
  }

  /** The name part, from the culture the species and place lead to. Null when the culture has too few parts to build one. */
  function namePart(species: string, partSeedValue: number): RolledPart | null {
    const wanted = species.trim().toLowerCase();
    const speciesCultureId = env.names.speciesCultures.find((s) => s.label.trim().toLowerCase() === wanted)?.cultureId ?? null;
    const { culture } = automaticCulture({
      pins: env.names.pins,
      speciesCultureId,
      biome: env.names.biome,
      era: env.names.era,
      cultureById: env.names.cultureById,
      all: env.names.cultures,
    });
    if (culture === null) return null;
    const built = buildNames(culture, { kind: "full", count: 1, seed: partSeedValue, avoid: env.names.avoid })[0];
    if (built === undefined) return null;
    return { key: "name", label: "Name", value: built.text, source: `Grimoire Names · ${culture.name}`, rollable: true };
  }

  const species = speciesPart(partSeed(seed, "species"));
  const nameRolled = name === "" ? namePart(species.value, partSeed(seed, "name")) : given("name", "Name", name);
  if (nameRolled === null) return { ok: false, error: "The culture this name comes from has too few parts to build one." };

  const parts: RolledPart[] = [nameRolled, species];
  for (const spec of TABLE_PARTS) {
    if (spec.key === "occupation" && role !== "") {
      parts.push(given("occupation", "Occupation", role));
      continue;
    }
    const part = rollTablePart(env.find, spec, partSeed(seed, spec.key));
    // The tables were all found above, so a miss here is a table that vanished between the two reads.
    if (part === null) return { ok: false, needsBook: TABLES_BOOK };
    parts.push(part);
  }

  function reroll(key: string, newSeed: number, current: readonly RolledPart[]): RolledPart {
    const part = current.find((p) => p.key === key);
    if (part === undefined || !part.rollable) return part ?? given(key, key, "");
    if (key === "species") return speciesPart(newSeed);
    // A name follows the species as it stands now (the DM may have typed over it).
    if (key === "name") return namePart(valueOf(current, "species"), newSeed) ?? part;
    const spec = TABLE_PARTS.find((s) => s.key === key);
    return (spec && rollTablePart(env.find, spec, newSeed)) ?? part;
  }

  return { ok: true, parts, reroll };
}

/** The NPC's row from the parts as they stand (a typed-over part counts), before the card's own fields (place, attitude, age, stat block). */
export function npcRowFromParts(parts: readonly RolledPart[]): Pick<NpcInsert, "name" | "race" | "occupation" | "personality" | "voice" | "backstory"> {
  const clean = (key: string) => valueOf(parts, key).trim();
  const want = clean("want");
  const hook = clean("hook");
  // The NPC has no field for what they want: it is the first line of the backstory, so the DM finds it where they read the past.
  const backstory = [want === "" ? "" : `Wants: ${want}`, hook].filter((line) => line !== "").join("\n");
  return {
    name: clean("name"),
    race: clean("species") || null,
    occupation: clean("occupation") || null,
    personality: clean("quirk") || null,
    voice: clean("voice") || null,
    backstory: backstory || null,
  };
}

/** The hand-off to the AI card: the rows as a concept, and the inputs the NPC contract lists (`name`, `race`, `role`). */
export function npcFleshOut(parts: readonly RolledPart[]): { concept: string; inputs: Record<string, unknown> } {
  const text = (key: string) => valueOf(parts, key).trim();
  const name = text("name");
  const race = text("species");
  const role = text("occupation");
  const who = [race === "" ? "person" : race, role].filter((word) => word !== "").join(" ");
  const sentence = (label: string, value: string) => (value === "" ? "" : `${label}: ${/[.!?]$/.test(value) ? value : `${value}.`}`);
  const concept = [
    `${name}, a ${who}.`,
    sentence("Quirk", text("quirk")),
    sentence("Voice", text("voice")),
    sentence("Wants", text("want")),
    sentence("Hook", text("hook")),
  ].filter((line) => line !== "").join(" ");
  // `name`, `race` and `role` are the NPC contract's own keys (the test holds them to its schema).
  return { concept, inputs: Object.fromEntries(Object.entries({ name, race, role }).filter(([, value]) => value !== "")) };
}

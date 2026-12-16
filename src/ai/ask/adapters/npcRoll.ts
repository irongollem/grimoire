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
import { biomeOfPlace, type Biome } from "@/lib/names/biome";
import type { Era } from "@/lib/names/eras";
import { automaticCulture } from "@/lib/names/automatic";
import { buildNames } from "@/lib/names/meaningful";
import { pinsFromPlaceChain, type CulturePin } from "@/lib/names/resolve";
import type { NameAsk } from "@/lib/names/patterns";
import type { NameCulture } from "@/lib/names/types";
import { BOOK_TABLE, TABLES_BOOK } from "@/lib/rollTables/tablesBook";
import { partSeed, rollTablePart, type FindTable } from "@/ai/ask/rollers/tableRoll";
import type { NpcInsert } from "@/types/npc.types";

/** The book that ships the name cultures (the Name card's own: `useNameCultures`' `NAMES_BOOK`). */
export const NAMES_BOOK: RollNeedsBook = { slug: "grimoire-names", title: "Grimoire Names" };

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

/**
 * A name from the culture the species and the place lead to, as the Name card resolves it (Automatic culture, Meaningful
 * engine), as a `name` row; null when no culture is known or the culture has too few parts to build one. `ask` is
 * the Name card's kind: "full" for a person, "family" for what a shop is named for.
 */
export function rollNamePart(names: NpcRollEnv["names"], species: string, seedValue: number, ask: NameAsk): RolledPart | null {
  const wanted = species.trim().toLowerCase();
  const speciesCultureId = names.speciesCultures.find((s) => s.label.trim().toLowerCase() === wanted)?.cultureId ?? null;
  const { culture } = automaticCulture({
    pins: names.pins,
    speciesCultureId,
    biome: names.biome,
    era: names.era,
    cultureById: names.cultureById,
    all: names.cultures,
  });
  if (culture === null) return null;
  const built = buildNames(culture, { kind: ask, count: 1, seed: seedValue, avoid: names.avoid })[0];
  if (built === undefined) return null;
  return { key: "name", label: "Name", value: built.text, source: `Grimoire Names · ${culture.name}`, rollable: true };
}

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

  const namePart = (speciesName: string, partSeedValue: number) => rollNamePart(env.names, speciesName, partSeedValue, "full");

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

/** A place as the names engine reads it: its pins and its terrain, climate and kind. */
export interface NamePlace {
  id: string;
  name: string;
  parent_id: string | null;
  name_culture_id?: string | null;
  terrain: string | null;
  climate: string | null;
  location_type: string | null;
}

/**
 * What the roll's name engine reads from the campaign, for a person (or a shop) at `place`: the place's pins and biome, the
 * species cultures the Name card offers, and the names the campaign already uses (skipped, as the Name card and its die do).
 * The NPC's roll and the keeper of a rolled tavern or shop are written from the same one.
 */
export function npcRollNames(input: {
  cultures: readonly NameCulture[];
  speciesCultures: NpcRollEnv["names"]["speciesCultures"];
  era: Era;
  place: NamePlace | null;
  places: readonly NamePlace[];
  taken: readonly { name: string }[];
}): NpcRollEnv["names"] {
  const withCulture = (p: NamePlace) => ({ ...p, name_culture_id: p.name_culture_id ?? null });
  const placesById = new Map(input.places.map((p) => [p.id, withCulture(p)]));
  const { place } = input;
  return {
    cultures: input.cultures,
    cultureById: (id) => input.cultures.find((c) => c.id === id) ?? null,
    pins: place ? pinsFromPlaceChain(withCulture(place), placesById) : [],
    biome: place ? biomeOfPlace({ terrain: place.terrain, climate: place.climate, locationType: place.location_type }) : null,
    era: input.era,
    speciesCultures: input.speciesCultures,
    avoid: new Set(input.taken.map((r) => r.name.trim().toLowerCase())),
  };
}

/** A rolled person's record: the parts' row on top of what a person made by hand starts with. No provenance: it is not a model's (ruling Q3). */
export function rolledNpcInsert(row: ReturnType<typeof npcRowFromParts>, campaignId: string, over: Partial<NpcInsert> = {}): NpcInsert {
  return {
    ...row,
    campaign_id: campaignId,
    alignment: null,
    age: null,
    appearance: null,
    notes: null,
    status: "alive",
    relationship: "unknown",
    portrait_url: null,
    cutout_url: null,
    portrait_focal_point: null,
    tags: [],
    stat_block: null,
    location_id: null,
    scriptorium_doc_id: null,
    disguise_name: null,
    disguise_portrait_url: null,
    disguise_portrait_focal_point: null,
    is_revealed: false,
    audience: "nobody",
    audience_members: [],
    player_visible_fields: [],
    ai_provenance: null,
    ...over,
  };
}

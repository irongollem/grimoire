import { describe, expect, it } from "vitest";
import { ASK_GENERATORS } from "@edge-shared/agent/askContract";
import { npcFleshOut, npcRollNames, npcRowFromParts, rolledNpcInsert, rollNpc, type NpcRollEnv } from "./npcRoll";
import { BOOK_TABLE } from "@/lib/rollTables/tablesBook";
import type { NameCulture } from "@/lib/names/types";
import type { RolledPart } from "@/lib/ask/askRoll";
import type { RollTable } from "@/types/rollTable.types";

/** A die table whose faces each say a different word, so two seeds can be told apart. */
function table(id: string, words: string[]): RollTable {
  return {
    id,
    name: id.replace("grimoire_tables_", "").replace(/_/g, " "),
    dice: `1d${words.length}`,
    entries: words.map((label, i) => ({ id: `${id}-${i}`, min: i + 1, max: i + 1, label })),
  } as unknown as RollTable;
}
const words = (stem: string) => Array.from({ length: 12 }, (_, i) => `${stem} ${i}`);

const TABLES = [BOOK_TABLE.occupations, BOOK_TABLE.quirks, BOOK_TABLE.voices, BOOK_TABLE.wants, BOOK_TABLE.backstoryHooks].map((id) => table(id, words(id.slice(16))));
const culture = (id: string, starts: string[], ends: string[]): NameCulture => ({
  id,
  name: id,
  patterns: ["given_family"],
  parts: [...starts.map((text) => ({ text, slot: "start" as const, concept: "" })), ...ends.map((text) => ({ text, slot: "end" as const, concept: "" }))],
});
const PLAIN = culture("plain", ["al", "be", "co", "da", "el", "fa", "ga", "ha"], ["rin", "mon", "vel", "dar", "sen", "tho"]);
const ELVEN = culture("elven", ["Aer", "Syl", "Lia", "Nae"], ["ithil", "wen", "orin", "anor"]);

function env(over: Partial<NpcRollEnv> = {}, names: Partial<NpcRollEnv["names"]> = {}): NpcRollEnv {
  const cultures = [PLAIN, ELVEN];
  return {
    find: (id) => TABLES.find((t) => t.id === id) ?? null,
    peoples: [],
    names: {
      cultures,
      cultureById: (id) => cultures.find((c) => c.id === id) ?? null,
      pins: [],
      biome: null,
      era: "late medieval",
      speciesCultures: [{ label: "Elf", cultureId: "elven" }, { label: "Human", cultureId: null }],
      ...names,
    },
    ...over,
  };
}
const nothing = { name: "", race: "", role: "" };
function rolled(e: NpcRollEnv, said = nothing, seed = 7) {
  const result = rollNpc(e, said, seed);
  if (!result.ok || !("parts" in result)) throw new Error("expected a roll");
  return result;
}

const MIXED = { ...culture("mixed", ["al", "be", "co", "da", "el", "fa", "ga", "ha"], ["rin", "mon", "vel", "dar", "sen", "tho"]), patterns: ["given_short" as const, "given_family" as const] };

describe("rollNpc names", () => {
  // Bug caught: the rolled NPC getting a one-word name ("Oak") where the culture has a two-word pattern, as the name die avoids.
  it("rolls a full, two-word name wherever the culture has one", () => {
    const e = env({}, { cultures: [MIXED], cultureById: () => MIXED });
    for (let seed = 1; seed <= 25; seed++) {
      expect(rolled(e, nothing, seed).parts[0].value, `seed ${seed}`).toContain(" ");
    }
  });

  // Bug caught: a rolled name equal to a person, place or faction already in the campaign.
  it("skips a name the campaign already has", () => {
    const first = rolled(env(), nothing, 9).parts[0].value;
    const again = rolled(env({}, { avoid: new Set([first.toLowerCase()]) }), nothing, 9).parts[0].value;
    expect(again).not.toBe(first);
  });
});

describe("rollNpc", () => {
  // Bug caught: a campaign without the Grimoire Tables book rolling blank rows instead of asking to switch it on.
  it("asks for the Tables book when one of its tables is not switched on", () => {
    const e = env({ find: (id) => (id === BOOK_TABLE.quirks ? null : TABLES.find((t) => t.id === id) ?? null) });
    expect(rollNpc(e, nothing, 1)).toEqual({ ok: false, needsBook: { slug: "grimoire-tables", title: "Grimoire Tables" } });
  });

  // Bug caught: a role the DM gave still demanding the occupations table (and the book) to roll something it would not use.
  it("does not need the occupations table when the DM gave the role", () => {
    const e = env({ find: (id) => (id === BOOK_TABLE.occupations ? null : TABLES.find((t) => t.id === id) ?? null) });
    expect(rollNpc(e, { ...nothing, role: "baker" }, 1).ok).toBe(true);
  });

  // Bug caught: no name culture at all rolling an empty name; the names book is its own book.
  it("asks for the Names book when there is no culture and the DM gave no name, and not when they did", () => {
    const e = env({}, { cultures: [], cultureById: () => null });
    expect(rollNpc(e, nothing, 1)).toEqual({ ok: false, needsBook: { slug: "grimoire-names", title: "Grimoire Names" } });
    expect(rollNpc(e, { ...nothing, name: "Mira" }, 1).ok).toBe(true);
  });

  // Bug caught: a part reading the clock or Math.random, so a re-render rerolled the whole NPC.
  it("gives the same parts for the same seed and different ones for another", () => {
    const a = rolled(env(), nothing, 11).parts;
    expect(rolled(env(), nothing, 11).parts).toEqual(a);
    expect(rolled(env(), nothing, 12).parts.map((p) => p.value)).not.toEqual(a.map((p) => p.value));
  });

  it("rolls seven parts, each credited to the table or the names culture it came from", () => {
    const { parts } = rolled(env());
    expect(parts.map((p) => p.key)).toEqual(["name", "species", "occupation", "quirk", "voice", "want", "hook"]);
    expect(parts.find((p) => p.key === "quirk")?.source).toBe("Grimoire Tables · quirks");
    expect(parts.find((p) => p.key === "name")?.source).toMatch(/^Grimoire Names · /);
    // Every row but the species (this campaign has no peoples to roll one from) has a die.
    expect(parts.filter((p) => p.key !== "species").every((p) => p.rollable)).toBe(true);
  });

  // Bug caught: a species, role or name the DM put on the card being rolled over, or offered a die.
  it("keeps what the DM said, not rollable and with no table to credit", () => {
    const said = { name: "Mira Vale", race: "Dwarf", role: "baker" };
    const { parts, reroll } = rolled(env(), said);
    for (const key of ["name", "species", "occupation"]) {
      const part = parts.find((p) => p.key === key)!;
      expect(part).toMatchObject({ rollable: false, source: null });
      expect(reroll(key, 999, parts)).toEqual(part);
    }
    expect(parts.map((p) => p.value).slice(0, 3)).toEqual(["Mira Vale", "Dwarf", "baker"]);
  });

  // Bug caught: rerolling one part rerolling the rest (or the reroll ignoring its own seed).
  it("rerolls one part alone, from the seed it is given", () => {
    const { parts, reroll } = rolled(env());
    const again = reroll("quirk", 4242, parts);
    expect(again).toMatchObject({ key: "quirk", rollable: true });
    expect(reroll("quirk", 4242, parts)).toEqual(again);
    const others = parts.filter((p) => p.key !== "quirk");
    expect(parts.map((p) => (p.key === "quirk" ? again : p)).filter((p) => p.key !== "quirk")).toEqual(others);
    expect(Array.from({ length: 12 }, (_, i) => reroll("quirk", i, parts).value)).not.toEqual(Array(12).fill(parts.find((p) => p.key === "quirk")!.value));
  });

  // Bug caught: a name rerolled from the species it was first rolled for, not the one the DM typed over it since.
  it("builds a rerolled name from the species as it stands now", () => {
    const { parts, reroll } = rolled(env());
    const asElf = parts.map((p) => (p.key === "species" ? { ...p, value: "Elf" } : p));
    for (let seed = 1; seed < 30; seed++) {
      const name = reroll("name", seed, asElf);
      expect(name.source).toBe("Grimoire Names · elven");
      expect(name.value).toMatch(/^(Aer|Syl|Lia|Nae)/);
    }
  });

  // Bug caught: the place's pinned culture being passed over for the species' own.
  it("lets a place's pinned culture beat the species", () => {
    const e = env({}, { pins: [{ cultureId: "plain", label: "Harrow" }] });
    expect(rolled(e, { ...nothing, race: "Elf" }).parts.find((p) => p.key === "name")?.source).toBe("Grimoire Names · plain");
  });

  // Bug caught: the world's peoples ignored: a species rolled from nothing when the campaign lists some.
  it("rolls the species from the campaign's peoples when the card names none", () => {
    const peoples = [{ id: "p1", kind: "species", recordId: "r1", fromLibrary: false, ownName: null, recordName: "Gnome", body: null, percent: 100, name: "Gnome", readable: true }];
    const species = rolled(env({ peoples: peoples as unknown as NpcRollEnv["peoples"] })).parts.find((p) => p.key === "species");
    expect(species).toMatchObject({ value: "Gnome", rollable: true });
  });

  // Bug caught: a campaign with no peoples getting a die on a Species row that can only roll nothing.
  it("gives a campaign with no peoples a Species row with no die", () => {
    const species = rolled(env()).parts.find((p) => p.key === "species");
    expect(species).toMatchObject({ value: "", rollable: false, source: null });
  });
});

const PARTS: RolledPart[] = [
  { key: "name", label: "Name", value: "  Mira Vale ", source: null, rollable: true },
  { key: "species", label: "Species", value: "Dwarf", source: null, rollable: true },
  { key: "occupation", label: "Occupation", value: "Baker", source: null, rollable: true },
  { key: "quirk", label: "Quirk", value: "Counts everything", source: null, rollable: true },
  { key: "voice", label: "Voice", value: "Soft, quick", source: null, rollable: true },
  { key: "want", label: "Wants", value: "A bigger oven", source: null, rollable: true },
  { key: "hook", label: "Backstory hook", value: "Fled a guild.", source: null, rollable: true },
];

describe("npcRowFromParts", () => {
  // Bug caught: what they want being dropped because the NPC has no column for it.
  it("folds the want into the backstory as its own first line and keeps the rest in its columns", () => {
    expect(npcRowFromParts(PARTS)).toEqual({
      name: "Mira Vale", race: "Dwarf", occupation: "Baker", personality: "Counts everything", voice: "Soft, quick", backstory: "Wants: A bigger oven\nFled a guild.",
    });
  });

  it("writes the DM's typed-over values, and null for a part left empty", () => {
    const row = npcRowFromParts(PARTS.map((p) => (p.key === "quirk" ? { ...p, value: "Hums" } : p.key === "hook" || p.key === "want" ? { ...p, value: "" } : p)));
    expect(row).toMatchObject({ personality: "Hums", backstory: null });
  });
});

describe("npcFleshOut", () => {
  it("writes the parts as a concept for the AI card", () => {
    expect(npcFleshOut(PARTS).concept).toBe("Mira Vale, a Dwarf Baker. Quirk: Counts everything. Voice: Soft, quick. Wants: A bigger oven. Hook: Fled a guild.");
  });

  // Bug caught: an input the NPC's contract does not list reaching the AI card (it would be dropped or break the form).
  it("hands over only inputs the NPC contract lists", () => {
    const { inputs } = npcFleshOut(PARTS);
    const schema = ASK_GENERATORS.find((g) => g.id === "npc")!.inputs;
    expect(Object.keys(inputs).length).toBeGreaterThan(0);
    for (const key of Object.keys(inputs)) expect(Object.keys(schema)).toContain(key);
    expect(inputs).toEqual({ name: "Mira Vale", race: "Dwarf", role: "Baker" });
  });
});

describe("rolledNpcInsert and npcRollNames (#1449 round 4b: a tavern's keeper is made by them too)", () => {
  // Bug caught: a rolled keeper saved as if a model wrote it (ruling Q3), or visible to the players on creation.
  it("makes a record with no provenance, hidden from players, with what the caller overrides", () => {
    const row = { name: "Mira", race: null, occupation: "ferryman", personality: null, voice: null, backstory: null };
    const insert = rolledNpcInsert(row, "c1", { location_id: "place-1" });
    expect(insert).toMatchObject({ name: "Mira", campaign_id: "c1", ai_provenance: null, audience: "nobody", is_revealed: false, location_id: "place-1", relationship: "unknown" });
  });

  // Bug caught: the names already in the campaign not being skipped for a keeper (a second "Mira Venn").
  it("skips the names the campaign has, in any case", () => {
    const names = npcRollNames({ cultures: [PLAIN], speciesCultures: [], era: "late medieval", place: null, places: [], taken: [{ name: " Al Rin " }] });
    expect([...(names.avoid ?? [])]).toEqual(["al rin"]);
  });

  // Bug caught: the place's pinned culture not reaching the roll (a tavern in an elven town keeping a human-named keeper).
  it("reads the pins of the place and its parents", () => {
    const places = [
      { id: "a", name: "Town", parent_id: null, name_culture_id: "elven", terrain: null, climate: null, location_type: "city" },
      { id: "b", name: "Inn", parent_id: "a", name_culture_id: null, terrain: null, climate: null, location_type: "tavern" },
    ];
    const names = npcRollNames({ cultures: [PLAIN, ELVEN], speciesCultures: [], era: "late medieval", place: places[1], places, taken: [] });
    expect(names.pins.map((p) => p.cultureId)).toContain("elven");
  });
});

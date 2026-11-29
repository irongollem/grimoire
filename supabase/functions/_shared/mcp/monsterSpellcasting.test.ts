import { beforeEach, describe, expect, it } from "vitest";
import { callTool, type ToolContext } from "./tools.ts";
import { monsterStatBlockProblem } from "./statBlockShape.ts";
import { spellNamePattern } from "./monsterSpellcasting.ts";
import { createSupabaseFake, type SupabaseFake } from "../../../../src/test/supabaseFake.ts";

const CAMPAIGN = "c0000000-0000-4000-8000-000000000001";
const MONSTER = "123e4567-e89b-12d3-a456-426614174000";

/** A tool context over the fake; inserts into `monsters` get MONSTER as id (the fake generates none). */
function ctxOver(fake: SupabaseFake): ToolContext {
  const supabase = {
    from: (table: string) => {
      const q = fake.client.from(table);
      const insert = q.insert.bind(q);
      return Object.assign(q, {
        insert: (rows: Record<string, unknown>, options?: unknown) =>
          insert(table === "monsters" ? { id: MONSTER, ...rows } : rows, options),
      });
    },
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
  };
  return { userId: "dm-1", email: undefined, supabase } as unknown as ToolContext;
}

const own = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, campaign_id: null, ruleset: null, open5e_import: false, user_id: "dm-1", ...extra,
});
const lib = (id: string, name: string, source = "srd-2014", ruleset = "2014") => ({ id, name, source, ruleset });

const byName = (entries: unknown[], extra: Record<string, unknown> = {}) => ({
  armor_class: 12,
  actions: [{ name: "Staff", description: "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) bludgeoning damage." }],
  spellcasting: { ability: "INT", save_dc: 14, entries, ...extra },
});

type Stored = { stat_block: { spellcasting?: { entries: Record<string, unknown>[] }; actions: unknown[]; special_abilities?: { name: string; description: string; structured?: unknown }[] } };

async function createMonster(fake: SupabaseFake, statBlock: unknown, campaign: string | null = null): Promise<Stored> {
  return (await callTool(ctxOver(fake), "create", {
    type: "monster",
    fields: { name: "Mage", stat_block: statBlock, ...(campaign ? { campaign_id: campaign } : {}) },
  })) as Stored;
}

describe("monsterStatBlockProblem — spellcasting", () => {
  const sb = (spellcasting: unknown) => ({ spellcasting });

  // Bug caught: by-name, stored and mixed entries rejected at the door, so the agent still could not use Spellcasting.
  it.each([
    [{ entries: [{ frequency: "at will", spells: ["Mage Hand"] }] }],
    [{ entries: [{ frequency: "at will", spell_ids: ["a"] }] }],
    [{ ability: "WIS", save_dc: 13, attack_bonus: 5, entries: [{ frequency: "1/day", spells: ["Fireball"], spell_ids: ["a"] }] }],
    [{ entries: [] }],
  ])("accepts %j", (spellcasting) => {
    expect(monsterStatBlockProblem(sb(spellcasting))).toBeNull();
  });

  // Bug caught: malformed spellcasting reaching the resolver and being silently dropped or stored as junk.
  it.each([
    ["x", "spellcasting must be an object, not a string."],
    [[], "spellcasting must be an object, not an array."],
    [{}, "spellcasting.entries must be an array of {frequency, spells}, not missing."],
    [{ entries: [], ability: "STR" }, "spellcasting.ability must be one of: INT, WIS, CHA."],
    [{ entries: [], save_dc: "14" }, "spellcasting.save_dc must be a number, not a string."],
    [{ entries: [], attack_bonus: null }, "spellcasting.attack_bonus must be a number, not null."],
    [{ entries: ["x"] }, "spellcasting.entries[0] must be {frequency, spells}."],
    [{ entries: [{ spells: [] }] }, 'spellcasting.entries[0].frequency must be a string like "at will" or "3/day each".'],
    [{ entries: [{ frequency: "x" }] }, "spellcasting.entries[0] needs spells (an array of spell names)."],
    [{ entries: [{ frequency: "x", spells: [] }, { frequency: "y", spells: "Fireball" }] }, "spellcasting.entries[1].spells must be an array of spell names."],
    [{ entries: [{ frequency: "x", spells: [1] }] }, "spellcasting.entries[0].spells must be an array of spell names."],
    [{ entries: [{ frequency: "x", spell_ids: "a" }] }, "spellcasting.entries[0].spell_ids must be an array of strings."],
  ])("rejects %j", (spellcasting, message) => {
    expect(monsterStatBlockProblem(sb(spellcasting))).toBe(message);
  });
});

describe("monster spellcasting by name over MCP (#1285)", () => {
  let fake: SupabaseFake;
  beforeEach(() => {
    fake = createSupabaseFake();
    fake.seed("campaigns", [{ id: CAMPAIGN, game_system: "dnd5e-2014" }]);
    fake.seed("campaign_enabled_sources", [{ campaign_id: CAMPAIGN, source_slug: "srd-2014" }]);
  });

  // Bug caught: spellcasting by name stored as-is (names, no ids) or pushed into actions, so the Spellcasting section stayed empty.
  it("stores spell ids in the stored shape, with no `spells` key, and adds nothing to actions", async () => {
    fake.seed("library_spells", [lib("lib-fireball", "Fireball"), lib("lib-mh", "Mage Hand")]);
    const row = await createMonster(fake, byName([{ frequency: "at will", spells: ["Mage Hand"] }, { frequency: "3/day each", spells: ["fireball"] }]), CAMPAIGN);
    expect(row.stat_block.spellcasting).toEqual({
      ability: "INT", save_dc: 14,
      entries: [{ frequency: "at will", spell_ids: ["lib-mh"] }, { frequency: "3/day each", spell_ids: ["lib-fireball"] }],
    });
    expect(row.stat_block.actions).toHaveLength(1);
    expect(row.stat_block.special_abilities ?? []).toEqual([]);
  });

  // Bug caught: an unknown spell failing the whole write, or vanishing so the DM never learns it was left out.
  it("lists a name it cannot match in 'Spells not in your library' and still writes, with the entry structured", async () => {
    fake.seed("library_spells", [lib("lib-fireball", "Fireball")]);
    const row = await createMonster(fake, byName([{ frequency: "3/day each", spells: ["Fireball", "Grimoire Gust"] }]), CAMPAIGN);
    expect(row.stat_block.spellcasting?.entries).toEqual([{ frequency: "3/day each", spell_ids: ["lib-fireball"] }]);
    const left = row.stat_block.special_abilities?.find((a) => a.name === "Spells not in your library");
    expect(left?.description).toContain("3/day each: Grimoire Gust.");
    expect(left?.structured).toBeDefined();
    expect(fake.rows("monsters")).toHaveLength(1);
  });

  // Bug caught: with nothing resolved, an empty spellcasting block (or the by-name one) was stored.
  it("omits spellcasting when nothing resolved and nothing was stored", async () => {
    const row = await createMonster(fake, byName([{ frequency: "at will", spells: ["Nope"] }]), CAMPAIGN);
    expect(row.stat_block.spellcasting).toBeUndefined();
    expect(row.stat_block.special_abilities?.[0]?.name).toBe("Spells not in your library");
  });

  // Bug caught: the library copy beating the DM's own tweaked spell of the same name.
  it("prefers the DM's own spell over a library spell of the same name", async () => {
    fake.seed("library_spells", [lib("lib-fb", "Fireball")]);
    fake.seed("spells", [own("own-fb", "Fireball")]);
    const row = await createMonster(fake, byName([{ frequency: "at will", spells: ["Fireball"] }]), CAMPAIGN);
    expect(row.stat_block.spellcasting?.entries[0].spell_ids).toEqual(["own-fb"]);
  });

  // Bug caught: matching a spell from a book the campaign never enabled (or from the other ruleset), or one of an Open5e import.
  it("does not match a spell from a book the campaign has not enabled, another ruleset, or an Open5e import", async () => {
    fake.seed("library_spells", [
      lib("disabled-book", "Fireball", "kobold-press"),
      lib("other-ruleset", "Mage Hand", "srd-2014", "2024"),
    ]);
    fake.seed("spells", [own("imported", "Shield", { open5e_import: true })]);
    const row = await createMonster(fake, byName([{ frequency: "at will", spells: ["Fireball", "Mage Hand", "Shield"] }]), CAMPAIGN);
    expect(row.stat_block.spellcasting).toBeUndefined();
    expect(row.stat_block.special_abilities?.[0]?.description).toContain("Fireball, Mage Hand, Shield");
  });

  // Bug caught: a campaign with no book enabled still matching library spells.
  it("matches no library spell for a campaign with no enabled books", async () => {
    fake.reset();
    fake.seed("campaigns", [{ id: CAMPAIGN, game_system: "dnd5e-2014" }]);
    fake.seed("library_spells", [lib("lib-fb", "Fireball")]);
    const row = await createMonster(fake, byName([{ frequency: "at will", spells: ["Fireball"] }]), CAMPAIGN);
    expect(row.stat_block.spellcasting).toBeUndefined();
  });

  // Bug caught: without a campaign the library was unreachable (or a campaign-scoped spell of another campaign matched).
  it("with no campaign reads any book and only spells that belong to no campaign", async () => {
    fake.seed("library_spells", [lib("lib-fb", "Fireball", "kobold-press")]);
    fake.seed("spells", [own("other-campaign", "Mage Hand", { campaign_id: CAMPAIGN }), own("general", "Shield")]);
    const row = await createMonster(fake, byName([{ frequency: "at will", spells: ["Fireball", "Mage Hand", "Shield"] }]));
    expect(row.stat_block.spellcasting?.entries[0].spell_ids).toEqual(["lib-fb", "general"]);
    expect(row.stat_block.special_abilities?.[0]?.description).toContain("Mage Hand");
  });

  // Bug caught (the reported one): "put it in the Spellcasting section" on an existing monster did nothing.
  it("resolves by-name spellcasting on update, using the stored row's campaign", async () => {
    fake.seed("library_spells", [lib("lib-fb", "Fireball"), lib("hidden", "Mage Hand", "kobold-press")]);
    fake.seed("monsters", [{ id: MONSTER, user_id: "dm-1", name: "Mage", campaign_id: CAMPAIGN, ruleset: "2014", stat_block: {} }]);
    const row = (await callTool(ctxOver(fake), "update", {
      type: "monster", id: MONSTER,
      fields: { stat_block: byName([{ frequency: "3/day each", spells: ["Fireball", "Mage Hand"] }]) },
    })) as Stored;
    expect(row.stat_block.spellcasting?.entries).toEqual([{ frequency: "3/day each", spell_ids: ["lib-fb"] }]);
    expect(row.stat_block.special_abilities?.[0]?.description).toContain("Mage Hand");
  });

  // Bug caught: ids a `get` returned, sent back on an update, dropped or doubled.
  it("keeps stored spell_ids and merges them with names in the same entry", async () => {
    fake.seed("library_spells", [lib("lib-fb", "Fireball")]);
    const row = await createMonster(fake, byName([{ frequency: "at will", spell_ids: ["kept", "lib-fb"], spells: ["Fireball"] }]), CAMPAIGN);
    expect(row.stat_block.spellcasting?.entries).toEqual([{ frequency: "at will", spell_ids: ["kept", "lib-fb"] }]);
    expect(row.stat_block.special_abilities ?? []).toEqual([]);
  });

  // Bug caught: a stat block without spellcasting paying for lookups, or an update to other fields touching the lookups.
  it("makes no spell read when there is no spellcasting", async () => {
    await createMonster(fake, { armor_class: 12 }, CAMPAIGN);
    expect(fake.calls.filter((c) => c.target !== "monsters")).toEqual([]);
  });

  // Bug caught: a failed spell read treated as "no such spell", storing an empty Spellcasting and a false 'not in your library'.
  it.each(["library_spells", "spells", "campaign_enabled_sources"])("throws, and writes nothing, when the %s read fails", async (table) => {
    fake.seed("library_spells", [lib("lib-fb", "Fireball")]);
    fake.failNext(table, { message: `boom ${table}` });
    await expect(createMonster(fake, byName([{ frequency: "at will", spells: ["Fireball"] }]), CAMPAIGN)).rejects.toThrow(`boom ${table}`);
    expect(fake.rows("monsters")).toEqual([]);
  });

  // Bug caught: a name's `,` `(` `)` quotes or wildcards breaking the filter or widening the match to near names.
  it("resolves names with apostrophes, parentheses and commas and never matches a neighbour through wildcards", async () => {
    fake.seed("library_spells", [
      lib("tasha", "Tasha's Hideous Laughter"), lib("bigby", "Bigby's Hand"),
      lib("fireball", "Fireball"), lib("fires", "Fires"), lib("ab", "Ab"),
    ]);
    const hostile = ['Fire%', "%", "_", 'a,b', 'x"),name.neq.zzz', "*", "Fire\\"];
    const row = await createMonster(fake, byName([{ frequency: "at will", spells: ["Tasha’s Hideous Laughter", "Bigby's Hand (5th)", ...hostile] }]), CAMPAIGN);
    expect(row.stat_block.spellcasting?.entries[0].spell_ids).toEqual(["tasha", "bigby"]);
    const left = row.stat_block.special_abilities?.find((a) => a.name === "Spells not in your library");
    expect(left?.description).toContain("Fire%");
    expect(left?.description).toContain("a,b");
  });
});

describe("spellNamePattern", () => {
  // Bug caught: a PostgREST metacharacter reaching the filter string.
  it("passes on only letters, digits, spaces and the one-character wildcard", () => {
    expect(spellNamePattern('x"),name.neq.zzz')).toMatch(/^[\p{L}\p{N} _]+$/u);
    expect(spellNamePattern("Bigby's Hand (5th)")).toBe("Bigby_s Hand");
    expect(spellNamePattern("%")).toBeNull();
  });
});

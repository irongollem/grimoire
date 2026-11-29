import { describe, expect, it } from "vitest";
import { resolveAiSpellcasting, unmatchedSpellsAbility, type SpellNameIndexEntry } from "./spellcastingByName.ts";

function spell(id: string, name: string, is_shared = true): SpellNameIndexEntry {
  return { id, name, is_shared };
}

const INDEX = [spell("lib-fireball", "Fireball"), spell("lib-mh", "Mage Hand"), spell("lib-hv", "Hunter's Mark")];

const block = (entries: unknown[], extra: Record<string, unknown> = {}) => ({ entries, ...extra });

describe("resolveAiSpellcasting", () => {
  // Bug caught: names resolved to nothing, so the Spellcasting section stayed empty (#1285).
  it("resolves exact names to ids and keeps ability, DC and attack bonus", () => {
    const r = resolveAiSpellcasting(
      block([{ frequency: "3/day each", spells: ["Fireball", "Mage Hand"] }], { ability: "INT", save_dc: 15, attack_bonus: 7 }),
      INDEX,
    );
    expect(r.spellcasting).toEqual({
      ability: "INT", save_dc: 15, attack_bonus: 7,
      entries: [{ frequency: "3/day each", spell_ids: ["lib-fireball", "lib-mh"] }],
    });
    expect(r.unmatched).toEqual([]);
  });

  // Bug caught: a model's casing, spacing, curly apostrophe or "(5th level)" note made a real spell "unmatched".
  it("matches through case, whitespace, a trailing parenthetical and a curly apostrophe", () => {
    const r = resolveAiSpellcasting(
      block([{ frequency: "at will", spells: ["  fireball (5th level) ", "MAGE   hand", "Hunter’s Mark"] }]),
      INDEX,
    );
    expect(r.spellcasting?.entries[0].spell_ids).toEqual(["lib-fireball", "lib-mh", "lib-hv"]);
    expect(r.unmatched).toEqual([]);
  });

  // Bug caught: the library copy winning over the DM's own tweaked spell of the same name.
  it("prefers the campaign's own spell over a library one with the same name, whatever the index order", () => {
    const index = [spell("lib-fb", "Fireball"), spell("own-fb", "Fireball", false)];
    expect(resolveAiSpellcasting(block([{ frequency: "at will", spells: ["Fireball"] }]), index).spellcasting?.entries[0].spell_ids).toEqual(["own-fb"]);
    expect(resolveAiSpellcasting(block([{ frequency: "at will", spells: ["Fireball"] }]), [...index].reverse()).spellcasting?.entries[0].spell_ids).toEqual(["own-fb"]);
  });

  // Bug caught: unknown names silently vanishing, so the DM never learns the spell was left out.
  it("returns unmatched names grouped by frequency and drops an entry with no match", () => {
    const r = resolveAiSpellcasting(
      block([
        { frequency: "at will", spells: ["Fireball", "Nope"] },
        { frequency: "1/day", spells: ["Ghost A"] },
        { frequency: "at will", spells: ["Ghost B"] },
      ]),
      INDEX,
    );
    expect(r.spellcasting?.entries).toEqual([{ frequency: "at will", spell_ids: ["lib-fireball"] }]);
    expect(r.unmatched).toEqual([
      { frequency: "at will", names: ["Nope", "Ghost B"] },
      { frequency: "1/day", names: ["Ghost A"] },
    ]);
  });

  it("is undefined, with the names reported, when nothing matches", () => {
    const r = resolveAiSpellcasting(block([{ frequency: "at will", spells: ["Nope"] }]), INDEX);
    expect(r.spellcasting).toBeUndefined();
    expect(r.unmatched).toEqual([{ frequency: "at will", names: ["Nope"] }]);
  });

  // Bug caught: duplicates (a name twice, or two spellings of one spell) stored twice in the picker.
  it("deduplicates ids within an entry, keeping the model's order", () => {
    const r = resolveAiSpellcasting(block([{ frequency: "at will", spells: ["Mage Hand", "Fireball", "mage hand"] }]), INDEX);
    expect(r.spellcasting?.entries[0].spell_ids).toEqual(["lib-mh", "lib-fireball"]);
  });

  // Bug caught: untrusted model output crashing generation or storing junk.
  it.each([null, undefined, "text", 5, [], {}, { entries: "x" }])("returns undefined for malformed input %j", (bad) => {
    expect(resolveAiSpellcasting(bad, INDEX)).toEqual({ spellcasting: undefined, unmatched: [] });
  });

  it("skips malformed entries and non-string names, and drops bad ability and numbers", () => {
    const r = resolveAiSpellcasting(
      block(
        [null, { frequency: 3, spells: ["Fireball"] }, { frequency: "x", spells: "Fireball" }, { frequency: "at will", spells: [7, null, "Fireball"] }],
        { ability: "STR", save_dc: "15", attack_bonus: Number.NaN },
      ),
      INDEX,
    );
    expect(r.spellcasting).toEqual({ entries: [{ frequency: "at will", spell_ids: ["lib-fireball"] }] });
    expect(r.unmatched).toEqual([]);
  });
});

describe("resolveAiSpellcasting with keepStoredIds", () => {
  const keep = { keepStoredIds: true };

  // Bug caught: a `get`'s spell_ids sent back on an update were dropped, wiping the Spellcasting section.
  it("keeps stored ids and merges them with resolved names in the same entry, without duplicates", () => {
    const r = resolveAiSpellcasting(
      block([{ frequency: "at will", spell_ids: ["own-1", "lib-mh"], spells: ["Mage Hand", "Fireball"] }]),
      INDEX,
      keep,
    );
    expect(r.spellcasting?.entries).toEqual([{ frequency: "at will", spell_ids: ["own-1", "lib-mh", "lib-fireball"] }]);
  });

  it("keeps an entry that has only stored ids", () => {
    const r = resolveAiSpellcasting(block([{ frequency: "1/day", spell_ids: ["x"] }]), INDEX, keep);
    expect(r.spellcasting?.entries).toEqual([{ frequency: "1/day", spell_ids: ["x"] }]);
  });

  // Bug caught: a model-invented spell_ids reaching the stored block through the AI generator.
  it("ignores spell_ids unless the writer opted in", () => {
    const r = resolveAiSpellcasting(block([{ frequency: "1/day", spell_ids: ["invented"], spells: ["Fireball"] }]), INDEX);
    expect(r.spellcasting?.entries).toEqual([{ frequency: "1/day", spell_ids: ["lib-fireball"] }]);
  });
});

describe("unmatchedSpellsAbility", () => {
  it("is null when nothing was left out", () => {
    expect(unmatchedSpellsAbility([])).toBeNull();
  });

  it("lists names by frequency and tells the DM what to do", () => {
    expect(unmatchedSpellsAbility([{ frequency: "3/day each", names: ["Foo", "Bar"] }, { frequency: "At will", names: ["Baz"] }])).toEqual({
      name: "Spells not in your library",
      description: "3/day each: Foo, Bar. At will: Baz. Add them in Spellcasting once they are in your library.",
    });
  });
});

import { describe, expect, it } from "vitest";
import { linkedMonsterIds, resolveLinkedMonster } from "./wildernessLinks";

const row = (id: string, source: string, key: string | null = "wolf") => ({ id, name: `Wolf ${id}`, source, conceptual_key: key });
const ref = { kind: "monster" as const, id: "srd_srd_2024_wolf" };
const keys = new Map([["srd_srd_2024_wolf", "wolf"]]);

describe("resolveLinkedMonster", () => {
  // Bug caught: the exact id losing to a same-key row of another book.
  it("takes the exact id when it is visible", () => {
    const visible = [row("srd_wolf_bf", "bfrd"), row("srd_srd_2024_wolf", "srd-2024")];
    expect(resolveLinkedMonster(ref, visible, keys, "2014")).toEqual({ id: "srd_srd_2024_wolf", name: "Wolf srd_srd_2024_wolf" });
  });

  // Bug caught: a 2014 campaign finding nothing for a 2024 link.
  it("finds the visible row with the same conceptual key across rulesets", () => {
    expect(resolveLinkedMonster(ref, [row("srd_srd_wolf", "srd-2014")], keys, "2014")).toMatchObject({ id: "srd_srd_wolf" });
  });

  // Bug caught: matching by name or by a different creature's key.
  it("is null when no visible row shares the key, or the link has none", () => {
    expect(resolveLinkedMonster(ref, [row("srd_srd_dire", "srd-2014", "dire-wolf")], keys, "2014")).toBeNull();
    expect(resolveLinkedMonster(ref, [row("srd_srd_wolf", "srd-2014")], new Map(), "2014")).toBeNull();
    expect(resolveLinkedMonster(ref, [row("srd_srd_wolf", "srd-2014", null)], keys, "2014")).toBeNull();
  });

  // Bug caught: a link with no key matching a visible row that has no key either (a DM's own monster: conceptual_key undefined).
  it("is null for a keyless link, even when a visible row has no key", () => {
    const own = { id: "own_wolf", name: "Wolf", source: "homebrew" };
    expect(resolveLinkedMonster(ref, [own], new Map(), "2014")).toBeNull();
  });

  // Bug caught: another book's version chosen over the campaign ruleset's own SRD book.
  it("prefers the ruleset's own SRD book, then any enabled book", () => {
    const visible = [row("srd_wolf_a5e", "menagerie"), row("srd_srd_wolf", "srd-2014"), row("srd_wolf_bf", "bfrd")];
    expect(resolveLinkedMonster(ref, visible, keys, "2014")).toMatchObject({ id: "srd_srd_wolf" });
    expect(resolveLinkedMonster(ref, visible.slice(0, 1).concat(visible[2]!), keys, "2014")).toMatchObject({ id: "srd_wolf_a5e" });
  });
});

describe("linkedMonsterIds", () => {
  it("lists each linked creature once and ignores other kinds", () => {
    expect(linkedMonsterIds([{ ref }, { ref }, { ref: { kind: "item", id: "x" } }, {}])).toEqual(["srd_srd_2024_wolf"]);
  });
});

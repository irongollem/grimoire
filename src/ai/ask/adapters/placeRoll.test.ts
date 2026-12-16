import { describe, expect, it } from "vitest";
import { titleFromTemplate, type RolledPart } from "@/lib/ask/askRoll";
import { BOOK_TABLE } from "@/lib/rollTables/tablesBook";
import type { NameCulture } from "@/lib/names/types";
import type { RollTable } from "@/types/rollTable.types";
import type { NpcRollEnv } from "./npcRoll";
import { kindName, MAX_STOCK, NO_STOCK, PLACE_TITLE, rollPlace, stockIndex, type PlaceRollEnv, type PlaceRollKind, type StockItem } from "./placeRoll";

/** A die table whose faces each say a different word, so two seeds can be told apart; `extra` rides on each entry. */
function table(id: string, labels: string[], extra: (i: number) => object = () => ({})): RollTable {
  return {
    id,
    name: id.replace("grimoire_tables_", "").replace(/_/g, " "),
    dice: `1d${labels.length}`,
    entries: labels.map((label, i) => ({ id: `${id}-${i}`, min: i + 1, max: i + 1, label, ...extra(i) })),
  } as unknown as RollTable;
}
const words = (stem: string) => Array.from({ length: 12 }, (_, i) => `${stem} ${i}`);

const KINDS = ["Chandler: candles, rope", "Glover: gloves, buckles", "Fletcher: arrows, quivers"];
const STOCKS: Record<string, string[]> = { Chandler: ["candle", "rope", "oil", "tallow", "wick", "lamp", "extra"], Fletcher: ["arrows", "quiver"] };
const NPC_TABLES = [BOOK_TABLE.occupations, BOOK_TABLE.quirks, BOOK_TABLE.voices, BOOK_TABLE.wants, BOOK_TABLE.backstoryHooks].map((id) => table(id, words(id.slice(16))));
const TABLES: RollTable[] = [
  ...NPC_TABLES,
  table(BOOK_TABLE.tavernNameFirst, words("First")),
  table(BOOK_TABLE.tavernNameSecond, words("Second")),
  table(BOOK_TABLE.tavernFeatures, words("A feature")),
  table(BOOK_TABLE.shopKinds, KINDS, (i) => (STOCKS[kindName(KINDS[i])] ? { stock: STOCKS[kindName(KINDS[i])] } : {})),
  table(BOOK_TABLE.shopQuirks, words("quirk")),
];
const PLAIN: NameCulture = {
  id: "plain", name: "plain", patterns: ["family"],
  parts: [...["al", "be", "co", "da", "el", "fa"].map((text) => ({ text, slot: "start" as const, concept: "" })), ...["rin", "mon", "vel", "dar"].map((text) => ({ text, slot: "end" as const, concept: "" }))],
};

/** The catalogue as a campaign with the bundled gear would have it: every key the drafts name resolves, except `oil`. */
const ITEMS: Record<string, StockItem> = Object.fromEntries(
  ["candle", "rope", "tallow", "wick", "lamp", "extra", "arrows", "quiver"].map((key) => [key, { id: `id-${key}`, name: `Item ${key}` }]),
);

function env(over: Partial<PlaceRollEnv> = {}, npc: Partial<NpcRollEnv> = {}): PlaceRollEnv {
  const find = (id: string) => TABLES.find((t) => t.id === id) ?? null;
  return {
    find,
    keeper: null,
    itemFor: (key) => ITEMS[key] ?? null,
    npc: {
      find,
      peoples: [],
      names: { cultures: [PLAIN], cultureById: () => PLAIN, pins: [], biome: null, era: "late medieval", speciesCultures: [] },
      ...npc,
    },
    ...over,
  };
}

function rolled(kind: PlaceRollKind, e = env(), seed = 7) {
  const result = rollPlace(kind, e, seed);
  if (!result.ok) throw new Error(`expected a roll: ${JSON.stringify(result)}`);
  return result;
}
const part = (parts: readonly RolledPart[], key: string) => {
  const found = parts.find((p) => p.key === key);
  if (!found) throw new Error(`no row ${key}`);
  return found;
};
const typed = (parts: readonly RolledPart[], key: string, value: string): RolledPart[] =>
  parts.map((p) => (p.key === key ? { ...p, value, source: null, rollable: p.rollable } : p));

describe("a rolled tavern", () => {
  // Bug caught: the two halves of the name merged into one row, or the headline not reading "The {first} {second}".
  it("has a first and a second word, each its own row with a die, that read together as the headline", () => {
    const { parts } = rolled("tavern");
    expect(parts.map((p) => p.key)).toEqual(["name_first", "name_second", "feature", "keeper"]);
    expect(part(parts, "name_first").rollable && part(parts, "name_second").rollable).toBe(true);
    expect(titleFromTemplate(PLACE_TITLE.tavern, parts)).toBe(`The ${part(parts, "name_first").value} ${part(parts, "name_second").value}`);
  });

  // Bug caught: a re-render or a second call rolling different rows for the same seed.
  it("is the same rows for the same seed", () => {
    expect(rolled("tavern", env(), 12).parts).toEqual(rolled("tavern", env(), 12).parts);
  });

  // Bug caught: the die on one word changing the other word too.
  it("rerolls one word alone", () => {
    const r = rolled("tavern");
    const next = r.reroll("name_first", 99, r.parts);
    expect(next.key).toBe("name_first");
    expect(next.value).not.toBe(part(r.parts, "name_first").value);
    expect(r.reroll("name_second", 99, r.parts).key).toBe("name_second");
  });

  // Bug caught: a campaign without the Tables book rolling blank rows instead of asking to switch it on.
  it("asks for the Tables book when its tables are not there", () => {
    const find = (id: string) => (id === BOOK_TABLE.tavernFeatures ? null : TABLES.find((t) => t.id === id) ?? null);
    expect(rollPlace("tavern", env({ find }), 1)).toEqual({ ok: false, needsBook: { slug: "grimoire-tables", title: "Grimoire Tables" } });
  });

  // Bug caught: a missing names book (the keeper's name) reported as the Tables book, so Switch it on enabled the wrong one.
  it("asks for the Names book when the keeper cannot be named", () => {
    const result = rollPlace("tavern", env({}, { names: { cultures: [], cultureById: () => null, pins: [], biome: null, era: "late medieval", speciesCultures: [] } }), 1);
    expect(result).toEqual({ ok: false, needsBook: { slug: "grimoire-names", title: "Grimoire Names" } });
  });

  it("writes the feature as the description, with a full stop, and the title as the name", () => {
    const r = rolled("tavern");
    const plan = r.plan(r.parts);
    expect(plan.name).toBe(titleFromTemplate(PLACE_TITLE.tavern, r.parts));
    expect(plan.description).toBe(`${part(r.parts, "feature").value}.`);
    expect(plan.stock).toEqual([]);
  });
});

describe("the keeper", () => {
  // Bug caught: the keeper row showing only a name, so the DM cannot tell the ferryman from the priest before Create.
  it("is a rolled NPC: a row with the name and occupation, a die and a pin, optional", () => {
    const keeper = part(rolled("tavern").parts, "keeper");
    expect(keeper.rollable).toBe(true);
    expect(keeper.optional).toBe(true);
    expect(keeper.value).toMatch(/^.+, occupations \d+$/);
  });

  // Bug caught: Create making a bare person from the row's text and losing the rolled quirk, voice and backstory.
  it("is created as the whole rolled person, quirk and voice and wants kept", () => {
    const r = rolled("tavern");
    const plan = r.plan(r.parts);
    expect(plan.keeper.kind).toBe("new");
    if (plan.keeper.kind !== "new") return;
    expect(plan.keeper.row.name).toBe(part(r.parts, "keeper").value.split(", ")[0]);
    expect(plan.keeper.row.personality).toMatch(/^quirks \d+$/);
    expect(plan.keeper.row.voice).toMatch(/^voices \d+$/);
    expect(plan.keeper.row.backstory).toContain("Wants:");
  });

  // Bug caught: rerolling the keeper still creating the first person who was rolled.
  it("is the new person after the die is pressed", () => {
    const r = rolled("tavern");
    const next = r.reroll("keeper", 4242, r.parts);
    const parts = r.parts.map((p) => (p.key === "keeper" ? next : p));
    const plan = r.plan(parts);
    expect(plan.keeper.kind === "new" && plan.keeper.row.name).toBe(next.value.split(", ")[0]);
    expect(next.value).not.toBe(part(r.parts, "keeper").value);
  });

  // Bug caught: a typed-over keeper being dropped (or the old rolled one created), so the DM's own keeper never exists.
  it("a keeper typed over is a person with that name and occupation", () => {
    const r = rolled("tavern");
    const plan = r.plan(typed(r.parts, "keeper", "Old Pim, bartender"));
    expect(plan.keeper).toEqual({ kind: "new", row: { name: "Old Pim", race: null, occupation: "bartender", personality: null, voice: null, backstory: null } });
  });

  // Bug caught: clearing the row still making a person (an empty name), so a place cannot be made with no keeper.
  it("an emptied row, or one with no name, is no keeper", () => {
    const r = rolled("tavern");
    expect(r.plan(typed(r.parts, "keeper", "")).keeper).toEqual({ kind: "none" });
    expect(r.plan(typed(r.parts, "keeper", ", bartender")).keeper).toEqual({ kind: "none" });
  });

  // Bug caught: the NPC picked on the card being rolled over, or duplicated as a second person of the same name.
  it("the NPC the card named is the keeper as it stands: no die, not made again", () => {
    const r = rolled("tavern", env({ keeper: { id: "npc-1", name: "Mira Venn" } }));
    const keeper = part(r.parts, "keeper");
    expect(keeper).toMatchObject({ value: "Mira Venn", rollable: false });
    expect(r.plan(r.parts).keeper).toEqual({ kind: "existing", id: "npc-1" });
    expect(r.plan(typed(r.parts, "keeper", "")).keeper).toEqual({ kind: "none" });
  });
});

describe("a rolled shop", () => {
  // Bug caught: the kind row carrying the whole "Chandler: candles, rope" entry, so the wares show twice and the headline reads "Harrow's Chandler: candles...".
  it("has the kind's name alone as its kind and a headline of the family and the kind", () => {
    const { parts } = rolled("shop");
    expect(KINDS.map(kindName)).toContain(part(parts, "kind").value);
    expect(titleFromTemplate(PLACE_TITLE.shop, parts)).toBe(`${part(parts, "family").value}'s ${part(parts, "kind").value}`);
    expect(parts.map((p) => p.key)).toEqual(["family", "kind", "quirk", "keeper", "stock"]);
  });

  /** A shop whose kind is the one named, whatever the seed rolled. */
  function shopOf(kind: string, e = env()) {
    const r = rolled("shop", e);
    const parts = r.parts.map((p) => (p.key === "kind" ? { ...p, value: kind } : p));
    return { r, parts: parts.map((p) => (p.key === "stock" ? r.reroll("stock", 0, parts) : p)) };
  }

  // Bug caught: the stock row having a die of its own, so it could drift from its kind; it must follow the kind and offer none.
  it("has a stock row with no die that follows the kind", () => {
    const stock = part(rolled("shop").parts, "stock");
    expect(stock).toMatchObject({ rollable: false, follows: "kind", optional: true });
  });

  // Bug caught: rerolling the kind leaving the old kind's wares on the shop.
  it("the stock is the kind's wares, in draft order, at most five, those the campaign's books hold", () => {
    const { r, parts } = shopOf("Chandler");
    // `oil` is not in this campaign's books: skipped, and the sixth that resolves is cut by the limit.
    expect(part(parts, "stock").value).toBe(["candle", "rope", "tallow", "wick", "lamp"].map((k) => `Item ${k}`).join(", "));
    expect(r.plan(parts).stock.map((i) => i.id)).toEqual(["candle", "rope", "tallow", "wick", "lamp"].map((k) => `id-${k}`));
    expect(r.plan(parts).stock.length).toBeLessThanOrEqual(MAX_STOCK);
  });

  // Bug caught: a kind with no honest wares saving a shop with a made-up one, or an empty row that blocks Create.
  it("a kind with no stock keys says to add stock from the shop's page, and makes no stock rows", () => {
    const { r, parts } = shopOf("Glover");
    expect(part(parts, "stock").value).toBe(NO_STOCK);
    expect(r.plan(parts).stock).toEqual([]);
  });

  it("a kind none of whose items are in the campaign's books has no stock either", () => {
    const { r, parts } = shopOf("Chandler", env({ itemFor: () => null }));
    expect(part(parts, "stock").value).toBe(NO_STOCK);
    expect(r.plan(parts).stock).toEqual([]);
  });

  // Bug caught: a kind the DM typed over keeping the old kind's wares (or matching the typed word by name at runtime).
  it("a kind typed over has no stock", () => {
    const { r, parts } = shopOf("Chandler");
    expect(r.reroll("stock", 0, typed(parts, "kind", "Hatter")).value).toBe(NO_STOCK);
  });

  // Bug caught: Create stocking the current kind's wares while a pinned Stock row still shows the old kind's.
  it("a pinned stock row keeps its wares when the kind is rerolled: Create stocks what the row shows", () => {
    const { r, parts } = shopOf("Chandler");
    const kindRerolled = parts.map((p) => (p.key === "kind" ? { ...p, value: "Fletcher" } : p));
    expect(part(kindRerolled, "stock").value).toContain("Item candle");
    expect(r.plan(kindRerolled).stock.map((i) => i.id)).toEqual(["candle", "rope", "tallow", "wick", "lamp"].map((k) => `id-${k}`));
  });

  // Bug caught: wares the DM typed over being thrown away, or turned into catalogue rows matched by name.
  it("a stock row typed over is the DM's words in the description, with no catalogue rows", () => {
    const { r, parts } = shopOf("Chandler");
    const plan = r.plan(typed(parts, "stock", "two barrels of pitch"));
    expect(plan.stock).toEqual([]);
    expect(plan.description).toContain("Stock: two barrels of pitch.");
  });

  it("writes the kind and the quirk as the description and the headline as the name", () => {
    const { r, parts } = shopOf("Fletcher");
    const plan = r.plan(parts);
    expect(plan.description).toBe(`Fletcher. ${part(parts, "quirk").value}.`);
    expect(plan.name).toBe(`${part(parts, "family").value}'s Fletcher`);
  });

  // Bug caught: the shop's name drawn from the keeper's culture rules differently from the keeper's, or from none (a shop named "undefined's").
  it("asks for the Names book when no culture is there to name it", () => {
    expect(rollPlace("shop", env({}, { names: { cultures: [], cultureById: () => null, pins: [], biome: null, era: "late medieval", speciesCultures: [] } }), 1))
      .toEqual({ ok: false, needsBook: { slug: "grimoire-names", title: "Grimoire Names" } });
  });
});

describe("stockIndex", () => {
  const row = (id: string, source: string | null, key: string | null, bases: unknown = null) =>
    ({ id, name: id, conceptual_key: key, source_document_key: source, bases }) as unknown as Parameters<typeof stockIndex>[0][number];

  // Bug caught: the stock coming from an unrelated book's version of the item when the bundled gear holds it.
  it("prefers the bundled gear, then an SRD, then any other book", () => {
    const find = stockIndex([row("vom", "vom", "rope"), row("srd", "srd-2024", "rope"), row("bundled", "grimoire-bundled", "rope"), row("late-srd", "srd-2024", "dagger"), row("vom-dagger", "vom", "dagger")]);
    expect(find("rope")?.id).toBe("bundled");
    expect(find("dagger")?.id).toBe("late-srd");
  });

  // Bug caught: a "+1 weapon" stocked with no base chosen.
  it("never picks an item chosen with a base", () => {
    expect(stockIndex([row("a", "srd-2024", "sword", { items: [{ item: "x" }] })])("sword")).toBeNull();
  });

  // Bug caught: an item found by what it is called, so a homebrew "Candle" with no mark stocks a shop (the draft's mark is the data).
  it("never matches by name: a row with no key is not found", () => {
    const find = stockIndex([{ ...row("candle", "grimoire-bundled", null), name: "Candle" }, row("x", "grimoire-bundled", undefined as unknown as null)]);
    expect(find("candle")).toBeNull();
  });
});

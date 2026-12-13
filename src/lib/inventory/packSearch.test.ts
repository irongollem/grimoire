import { describe, expect, it } from "vitest";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { ItemRarity } from "@/types/item.types";
import {
  answerSentence,
  highlightParts,
  isSearchActive,
  matchesText,
  rowMatches,
  runPackSearch,
  visiblePackRows,
  wherePhrase,
  type PackFilters,
  type PackSearchContext,
} from "./packSearch";

let n = 0;
function row(over: Partial<PartyInventoryItem>): PartyInventoryItem {
  n += 1;
  return {
    id: `r${n}`,
    campaign_id: "c",
    user_id: "u",
    item_id: null,
    library_item_id: null,
    name: `thing ${n}`,
    quantity: 1,
    carried_by: "ilse",
    location: "backpack",
    slot: null,
    is_container: false,
    container_id: null,
    is_attuned: false,
    is_equipped: false,
    notes: null,
    current_charges: null,
    updated_at: "",
    is_identified: true,
    quality: "standard",
    sort_order: 0,
    curse_revealed: false,
    ...over,
  } as PartyInventoryItem;
}

const members = [
  { id: "ilse", name: "Ilse Brandt" },
  { id: "dorn", name: "Dorn" },
  { id: "mara", name: "Mara Voss" },
];
const none: PackFilters = { query: "", attuned: false, magic: false, cursed: false };
const rarities = new Map<string, ItemRarity>();
const cursed = new Set<string>();
const ctx: PackSearchContext = {
  rarityOf: (r) => rarities.get(r.id) ?? null,
  isCursed: (r) => cursed.has(r.id),
};

describe("matching", () => {
  it("is a case-insensitive substring of the name, so heal finds Amulet of Health", () => {
    expect(matchesText({ name: "Amulet of Health", notes: null }, "HEAL")).toBe(true);
    expect(matchesText({ name: "Amulet of Health", notes: null }, "heal")).toBe(true);
    expect(matchesText({ name: "Rope", notes: null }, "heal")).toBe(false);
  });

  it("reads notes, plain or tiptap JSON", () => {
    const doc = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Stolen from the vault" }] }] });
    expect(matchesText({ name: "Ring", notes: doc }, "stolen")).toBe(true);
    expect(matchesText({ name: "Ring", notes: "from Grandma" }, "grandma")).toBe(true);
  });

  it("narrows with every chip at once", () => {
    const a = row({ is_attuned: true });
    const b = row({ is_attuned: false });
    rarities.set(a.id, "rare");
    rarities.set(b.id, "rare");
    expect(rowMatches(a, { ...none, attuned: true, magic: true }, ctx)).toBe(true);
    expect(rowMatches(b, { ...none, attuned: true, magic: true }, ctx)).toBe(false);
  });

  it("does not count mundane or common gear, or a row with no catalogue entry, as magic", () => {
    const rope = row({});
    const free = row({});
    const potion = row({});
    rarities.set(rope.id, "mundane");
    rarities.set(potion.id, "common");
    const f = { ...none, magic: true };
    expect(rowMatches(rope, f, ctx)).toBe(false);
    expect(rowMatches(potion, f, ctx)).toBe(false);
    expect(rowMatches(free, f, ctx)).toBe(false);
    const wand = row({});
    rarities.set(wand.id, "uncommon");
    expect(rowMatches(wand, f, ctx)).toBe(true);
  });

  it("filters to cursed rows through the predicate it is given", () => {
    const c = row({});
    cursed.add(c.id);
    expect(rowMatches(c, { ...none, cursed: true }, ctx)).toBe(true);
    expect(rowMatches(row({}), { ...none, cursed: true }, ctx)).toBe(false);
  });

  it("is inactive with no query and no chip", () => {
    expect(isSearchActive(none)).toBe(false);
    expect(isSearchActive({ ...none, query: "  " })).toBe(false);
    for (const chip of ["attuned", "magic", "cursed"] as const) expect(isSearchActive({ ...none, [chip]: true })).toBe(true);
  });
});

describe("highlightParts", () => {
  it("marks every hit and keeps the original casing", () => {
    expect(highlightParts("Potion of Healing", "heal")).toEqual([
      { text: "Potion of ", hit: false },
      { text: "Heal", hit: true },
      { text: "ing", hit: false },
    ]);
  });
  it("leaves no empty piece before a hit at the start or after one at the end", () => {
    expect(highlightParts("Healing", "heal")).toEqual([
      { text: "Heal", hit: true },
      { text: "ing", hit: false },
    ]);
    expect(highlightParts("Heal", "heal")).toEqual([{ text: "Heal", hit: true }]);
  });
  it("returns the text whole with no query", () => {
    expect(highlightParts("Rope", " ")).toEqual([{ text: "Rope", hit: false }]);
  });
});

describe("wherePhrase", () => {
  const bag = row({ id: "bag", name: "Bag of Holding", is_container: true });
  it("speaks in the DM's words", () => {
    expect(wherePhrase(row({ location: "equipped", is_attuned: true }), [])).toBe("worn and attuned");
    expect(wherePhrase(row({ location: "equipped" }), [])).toBe("worn");
    expect(wherePhrase(row({ location: "belt" }), [])).toBe("belt");
    expect(wherePhrase(row({ location: "stored" }), [])).toBe("stored elsewhere");
    expect(wherePhrase(row({ location: "container", container_id: "bag" }), [bag])).toBe("in the Bag of Holding");
  });
  it("does not name a holder that is not a container", () => {
    const crate = row({ id: "crate", name: "Crate" });
    expect(wherePhrase(row({ location: "container", container_id: "crate" }), [crate])).toBe("stored elsewhere");
  });
  it("calls a row whose container is gone stored elsewhere", () => {
    expect(wherePhrase(row({ location: "container", container_id: "gone" }), [])).toBe("stored elsewhere");
  });
});

describe("runPackSearch", () => {
  const bag = row({ id: "bag2", name: "Bag of Holding", carried_by: "dorn", is_container: true, location: "belt" });
  const rows = [
    row({ name: "Potion of Healing", quantity: 2, carried_by: "ilse", location: "belt" }),
    row({ name: "potion of healing", carried_by: "dorn", location: "container", container_id: "bag2" }),
    row({ name: "Potion of Healing", carried_by: "mara", location: "belt" }),
    row({ name: "Amulet of Health", carried_by: null, location: "backpack" }),
    row({ name: "Rope", carried_by: "mara" }),
    bag,
  ];

  it("groups by name across packs, totals them and says where each one is", () => {
    const r = runPackSearch(rows, members, { ...none, query: "healing" }, ctx);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].total).toBe(4);
    expect(r.lines[0].where).toEqual(["Ilse ×2, belt", "Dorn, in the Bag of Holding", "Mara, belt"]);
    expect(r.things).toBe(4);
    expect(r.packs).toBe(3);
    expect(answerSentence(r)).toBe("4 things, in 3 packs. Nobody else has any.");
  });

  it("finds heal in both Healing and Health, one line each, the stash first by name", () => {
    const r = runPackSearch(rows, members, { ...none, query: "heal" }, ctx);
    expect(r.lines.map((l) => l.name)).toEqual(["Amulet of Health", "Potion of Healing"]);
    expect(r.lines[0].where).toEqual(["the stash"]);
    expect(r.packs).toBe(4);
    expect(answerSentence(r)).toBe("5 things, in 4 packs.");
  });

  it("lists the stash first, then packs in party order, whatever order the rows came in", () => {
    const shuffled = [
      row({ name: "Arrow", carried_by: "mara" }),
      row({ name: "Arrow", carried_by: "dorn" }),
      row({ name: "Arrow", carried_by: null }),
      row({ name: "Arrow", carried_by: "ilse" }),
    ];
    const r = runPackSearch(shuffled, members, { ...none, query: "arrow" }, ctx);
    expect(r.lines[0].where).toEqual(["the stash", "Ilse, backpack", "Dorn, backpack", "Mara, backpack"]);
  });

  it("orders the answer lines by name, not by who holds them", () => {
    const mixed = [row({ name: "Zebra pelt", carried_by: null }), row({ name: "Arrow", carried_by: "ilse" })];
    expect(runPackSearch(mixed, members, { ...none, query: "a" }, ctx).lines.map((l) => l.name)).toEqual(["Arrow", "Zebra pelt"]);
  });

  it("counts a pack once however many matches it holds, and keeps places in one pack apart", () => {
    const two = [row({ name: "Arrow", location: "belt" }), row({ name: "Arrow", location: "backpack" })];
    const r = runPackSearch(two, members, { ...none, query: "arrow" }, ctx);
    expect(r.packs).toBe(1);
    expect(r.things).toBe(2);
    expect(r.lines[0].where).toEqual(["Ilse, belt", "Ilse, backpack"]);
  });

  it("merges two stacks in the same place", () => {
    const two = [row({ name: "Arrow", quantity: 5, carried_by: "ilse" }), row({ name: "Arrow", quantity: 3, carried_by: "ilse" })];
    expect(runPackSearch(two, members, { ...none, query: "arrow" }, ctx).lines[0].where).toEqual(["Ilse ×8, backpack"]);
  });

  it("uses the whole name when it has no space, and singular words for one thing", () => {
    const r = runPackSearch([rows[1], bag], members, { ...none, query: "healing" }, ctx);
    expect(r.lines[0].where).toEqual(["Dorn, in the Bag of Holding"]);
    expect(answerSentence(r)).toBe("1 thing, in 1 pack. Nobody else has any.");
  });

  it("answers nothing when nothing matches", () => {
    const r = runPackSearch(rows, members, { ...none, query: "dragon" }, ctx);
    expect(r.lines).toEqual([]);
    expect(r.matchIds.size).toBe(0);
    expect(answerSentence(r)).toBe("Nothing in any pack matches.");
  });

  it("does nothing with no filter", () => {
    expect(runPackSearch(rows, members, none, ctx).active).toBe(false);
  });
});

describe("visiblePackRows", () => {
  const sack = row({ name: "Sack", is_container: true });
  const pouch = row({ name: "Pouch", is_container: true, location: "container", container_id: sack.id });
  const gem = row({ name: "Ruby", location: "container", container_id: pouch.id });
  const rope = row({ name: "Rope", location: "container", container_id: sack.id });
  const torch = row({ name: "Torch", location: "belt" });
  const pack = [sack, pouch, gem, rope, torch];

  it("hides nothing without a query, blanks included", () => {
    expect(visiblePackRows(pack, "  ")).toBeNull();
  });

  it("keeps a deep match under every container it sits in, and hides its neighbours", () => {
    expect(visiblePackRows(pack, "ruby")).toEqual(new Set([gem.id, pouch.id, sack.id]));
  });

  it("opens a container that matches by name, down through the containers inside it", () => {
    expect(visiblePackRows(pack, "sack")).toEqual(new Set([sack.id, pouch.id, gem.id, rope.id]));
  });

  it("keeps a matching container inside another without opening its parent's other rows", () => {
    expect(visiblePackRows(pack, "pouch")).toEqual(new Set([sack.id, pouch.id, gem.id]));
  });

  it("finds a row by its notes", () => {
    const noted = row({ name: "Letter", notes: "from the baron" });
    expect(visiblePackRows([noted, torch], "baron")).toEqual(new Set([noted.id]));
  });

  it("does not loop on two containers that name each other", () => {
    const a = row({ name: "Box A", is_container: true, location: "container" });
    const b = row({ name: "Box B", is_container: true, location: "container", container_id: a.id });
    a.container_id = b.id;
    expect(visiblePackRows([a, b], "box a")).toEqual(new Set([a.id, b.id]));
  });
});

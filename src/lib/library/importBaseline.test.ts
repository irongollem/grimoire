import { describe, expect, it } from "vitest";
import { baselineOf, jsonEqual, mergeImportedItem, mergeImportedItems, mergeOwnedFields, withoutFolded } from "@/lib/library/importBaseline";

const PLATE = { kind: "body", category: "heavy", base: 18, dex: "none" };
const PLATE_NOISY = { ...PLATE, strength: 15, stealth_disadvantage: true };
const PLUS_1 = { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }] };

const incoming = (armor: unknown, mechanics: unknown = {}) => ({ name: "Plate", source_document_key: "srd", source_record_key: "srd_plate", armor, mechanics, tags: [] as string[], provenance: { provider: "open5e-v2" }, description: "from the book" });
const stored = (armor: unknown, mechanics: unknown, imported?: Record<string, unknown>) => ({
  source_document_key: "srd", source_record_key: "srd_plate", armor, mechanics, bases: null as unknown, tags: [] as string[], cost: null as unknown, weight: null as unknown, damage_rolls: null as unknown, item_type: "armor" as unknown, requires_attunement: false as unknown, worn_slot: null as unknown, is_ration: false as unknown, provenance: imported === undefined ? { provider: "open5e-v2" } : { provider: "open5e-v2", imported },
});

describe("mergeImportedItem on bases (#1359)", () => {
  const BASES = { items: [{ item: "srd_longsword" }, { item: "srd_greatsword" }] };

  // Bug caught: a re-import of the book's rows wrote `bases: null` over an entry the library had folded onto bases, so every held base went stale.
  it("a re-import never overwrites the bases an entry has, and says so", () => {
    const row = { ...stored(PLATE, {}, { armor: PLATE, mechanics: {} }), bases: BASES };
    const result = mergeImportedItem(row, { ...incoming(PLATE, {}), bases: null });
    expect((result.row as { bases?: unknown }).bases).toEqual(BASES);
    expect(result.kept).toEqual(["bases"]);
  });

  // Bug caught: with no `bases` in the incoming row the stored list was still blanked, because the merge wrote the incoming shape whole.
  it("an incoming row with no opinion on bases leaves them as they are", () => {
    const row = { ...stored(PLATE, {}, { armor: PLATE, mechanics: {} }), bases: BASES };
    expect((mergeImportedItem(row, incoming(PLATE, {})).row as { bases?: unknown }).bases).toEqual(BASES);
  });
});

describe("withoutFolded (#1359)", () => {
  const FLAME = { ...stored(null, {}), source_record_key: "srd_flame-tongue", provenance: { folded: ["srd_flame-tongue-longsword"] } };
  const row = (doc: string, key: string | null) => ({ name: "x", source_document_key: doc, source_record_key: key });

  // Bug caught: a re-import brought every folded row back beside its entry; or one book's fold hid another book's row of the same key, or a row with no identity.
  it("leaves out what an entry of the same book stands for, and nothing else", () => {
    const rows = [row("srd", "srd_flame-tongue-longsword"), row("srd", "srd_flame-tongue"), row("vom", "srd_flame-tongue-longsword"), row("srd", null)];
    expect(withoutFolded(rows, [FLAME])).toEqual(rows.slice(1));
  });
});

describe("mergeImportedItem", () => {
  // Bug caught: a re-import blanked a price or a weight the library filled in where Open5e has none.
  it("keeps a price, weight or damage the library corrected", () => {
    const row = { ...stored(null, {}, { armor: null, mechanics: {} }), cost: "15 gp", weight: 5, damage_rolls: [{ dice: "1d8", type: "radiant" }], item_type: "ammunition", requires_attunement: true };
    const result = mergeImportedItem(row, { ...incoming(null), cost: null, weight: 2, damage_rolls: [{ dice: "1d8", type: "slashing" }], item_type: "weapon", requires_attunement: false });
    expect(result.row).toMatchObject({ cost: "15 gp", weight: 5, damage_rolls: [{ dice: "1d8", type: "radiant" }], item_type: "ammunition", requires_attunement: true });
  });

  // Bug caught: a re-import read Boots from their name again and put an admin's corrected slot back, or turned a curated ration off (#1305).
  it("keeps a worn slot and a ration flag the library corrected, and fills them where they are empty", () => {
    const corrected = { ...stored(null, {}, { armor: null, mechanics: {} }), worn_slot: "hands", is_ration: true };
    expect(mergeImportedItem(corrected, { ...incoming(null), worn_slot: "feet", is_ration: false })).toMatchObject({ row: { worn_slot: "hands", is_ration: true }, kept: ["worn_slot", "is_ration"] });
    const empty = stored(null, {}, { armor: null, mechanics: {} });
    expect(mergeImportedItem(empty, { ...incoming(null), worn_slot: "feet", is_ration: true }).row).toMatchObject({ worn_slot: "feet", is_ration: true });
  });

  it("a new row is written as it comes, with the baseline of what the import wrote", () => {
    const { row, kept } = mergeImportedItem(null, incoming(PLATE, {}));
    expect(row.armor).toEqual(PLATE);
    expect(row.provenance).toEqual({ provider: "open5e-v2", imported: { armor: PLATE, mechanics: {}, tags: [] } });
    expect(kept).toEqual([]);
  });

  it("refreshes a field that still holds what the import last wrote", () => {
    const { row, kept } = mergeImportedItem(stored(PLATE, {}, { armor: PLATE, mechanics: {} }), incoming(PLATE_NOISY, {}));
    expect(row.armor).toEqual(PLATE_NOISY);
    expect(kept).toEqual([]);
  });

  // Bug caught: a re-import wrote the book's `armor` and `mechanics` over an enhanced row (a +1 effect added by hand, Elven Chain's real AC), undoing the work.
  it("keeps a field that was edited since the import, and brings the baseline forward for the one that was not", () => {
    const edited = stored(PLATE, PLUS_1, { armor: PLATE, mechanics: {} });
    const { row, kept } = mergeImportedItem(edited, incoming(PLATE_NOISY, {}));
    expect(row.mechanics).toEqual(PLUS_1);
    expect(row.armor).toEqual(PLATE_NOISY);
    expect(kept).toEqual(["mechanics"]);
    expect((row.provenance as unknown as { imported: unknown }).imported).toEqual({ armor: PLATE_NOISY, mechanics: {}, tags: [] });
  });

  it("with no baseline, keeps what is filled in and fills what is empty", () => {
    const { row, kept } = mergeImportedItem(stored(PLATE, {}), incoming({ ...PLATE, base: 17 }, PLUS_1));
    expect(row.armor).toEqual(PLATE);
    expect(row.mechanics).toEqual(PLUS_1);
    expect(kept).toEqual(["armor"]);
  });

  it("keeps the other columns the import writes", () => {
    expect(mergeImportedItem(stored(PLATE, {}, { armor: PLATE, mechanics: {} }), incoming(PLATE, {})).row.description).toBe("from the book");
  });
});

describe("mergeImportedItems", () => {
  it("matches a stored row by source identity and reports what it kept, by name", () => {
    const rows = [incoming(PLATE_NOISY), { ...incoming(PLATE), source_record_key: "srd_other", name: "Other" }];
    const result = mergeImportedItems(rows, [stored(PLATE, PLUS_1, { armor: PLATE, mechanics: {} })]);
    expect(result.rows[0].mechanics).toEqual(PLUS_1);
    expect(result.rows[1].mechanics).toEqual({});
    expect(result.kept).toEqual([{ name: "Plate", fields: ["mechanics"] }]);
  });

  // Bug caught: a row with no source identity matched a stored row that has none either, so one homebrew item's edits overwrote another's.
  it("a row with no source identity is written as new, even beside a stored row that has none", () => {
    const row = { name: "Homebrew", armor: PLATE, mechanics: {}, provenance: {} };
    const nameless = { source_document_key: null, source_record_key: null, armor: null, mechanics: PLUS_1, provenance: {} } as unknown as Parameters<typeof mergeImportedItems>[1][number];
    expect(mergeImportedItems([row], [stored(null, PLUS_1), nameless]).rows[0]).toMatchObject({ armor: PLATE, mechanics: {} });
  });
});

describe("the tags of an item", () => {
  const row = (tags: string[], imported?: Record<string, unknown>) => ({ ...stored(null, {}, imported), tags });
  const fresh = (tags: string[]) => ({ ...incoming(null), tags });

  // Bug caught: a re-import emptying the ammunition tags a migration wrote, because the name it reads says no kind.
  it("keeps tags set since the import, where the import now reads none", () => {
    expect(mergeImportedItem(row(["arrow"], { tags: [] }), fresh([])).row.tags).toEqual(["arrow"]);
    expect(mergeImportedItem(row(["arrow"]), fresh([])).row.tags).toEqual(["arrow"]);
  });

  it("gives a row with no tags and no record of any the ones the import reads", () => {
    expect(mergeImportedItem(row([]), fresh(["bolt"])).row.tags).toEqual(["bolt"]);
  });
});

describe("the shared helpers", () => {
  it("jsonEqual ignores key order and respects array order", () => {
    expect(jsonEqual({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 })).toBe(true);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
  });
  it("mergeOwnedFields leaves a field the incoming row has no opinion on alone", () => {
    const r = mergeOwnedFields(["armor", "mechanics"], { armor: PLATE, mechanics: PLUS_1 }, { armor: PLATE_NOISY });
    expect(Object.keys(r.update)).toEqual([]);
    expect(r.kept).toEqual(["armor"]);
  });
  it("baselineOf records null for a field the row lacks", () => {
    expect(baselineOf(["armor"], {})).toEqual({ armor: null });
  });
});

describe("mergeImportedItem on the Hat of Disguise (#911 wave 10)", () => {
  const HAT = { passive: [{ kind: "unlocks", system: "disguise", when: { attuned: true } }] };

  // Bug caught: a refresh of the library's items writing the importer's empty mechanics over the Hat's unlock, so its wearer lost the disguise.
  it("a re-import keeps the unlock the library put on the hat, and says so", () => {
    const { row, kept } = mergeImportedItem(stored(null, HAT, { armor: null, mechanics: {} }), incoming(null, {}));
    expect((row as { mechanics: unknown }).mechanics).toEqual(HAT);
    expect(kept).toContain("mechanics");
  });

  // Bug caught: the same refresh on a hat whose stored row has no baseline yet (the migration wrote it before anything recorded one).
  it("and so does one that has no baseline", () => {
    expect((mergeImportedItem(stored(null, HAT), incoming(null, {})).row as { mechanics: unknown }).mechanics).toEqual(HAT);
  });
});

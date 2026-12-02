import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { buildSeededSpeciesRow, saveTraitRows, splitForReseed } from "./seed-library-species";

function seeded(key: string) {
  const row = buildSeededSpeciesRow({
    key,
    name: "Erina",
    desc: "Hedgehog folk.",
    is_subspecies: false,
    subspecies_of: null,
    traits: [{ name: "Speed", desc: "Your base walking speed is 25 feet.", type: null }],
    document: {
      key: "toh",
      name: "Tome of Heroes",
      display_name: "Tome of Heroes",
      gamesystem: { name: "5th Edition 2014", key: "5e-2014" },
    },
  });
  if (!row) throw new Error("fixture did not map");
  return row;
}

describe("splitForReseed", () => {
  it("writes a new species whole", () => {
    const { fresh, refresh } = splitForReseed([seeded("toh_erina")], []);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toHaveProperty("image_url", null);
    expect(refresh).toEqual([]);
  });

  it("refreshes an existing species without resetting its art, focal point or heights", () => {
    const { fresh, refresh } = splitForReseed(
      [seeded("toh_erina")],
      [{ source_document_key: "toh", source_record_key: "toh_erina" }],
    );
    expect(fresh).toEqual([]);
    expect(refresh).toHaveLength(1);
    for (const column of ["image_url", "focal_point", "avg_height", "avg_weight"]) {
      expect(refresh[0]).not.toHaveProperty(column);
    }
    expect(refresh[0]).toMatchObject({ speed: { walk: 25 }, subraces: null });
  });

  it("keeps an existing row whose upstream record is empty, and still inserts a new one", () => {
    const existing = [{ source_document_key: "toh", source_record_key: "toh_erina" }];
    const kept = splitForReseed([seeded("toh_erina")], existing, new Set(["toh_erina"]));
    expect(kept.refresh).toEqual([]);
    expect(kept.keptEmpty).toEqual(["toh_erina"]);
    const inserted = splitForReseed([seeded("toh_erina")], [], new Set(["toh_erina"]));
    expect(inserted.fresh).toHaveLength(1);
  });
});

describe("buildSeededSpeciesRow identity", () => {
  const race = (document: { key: string; name: string; display_name?: string; gamesystem: { name: string; key: string } }) => ({
    key: "toh_erina",
    name: "Erina",
    desc: "Hedgehog folk.",
    is_subspecies: false,
    subspecies_of: null,
    traits: [],
    document,
  });
  const toh = { key: "toh", name: "Tome of Heroes", display_name: "Tome of Heroes (2024)", gamesystem: { name: "5th Edition 2014", key: "5e-2014" } };

  it("files the row under a stable library id, the document it came from, and that book's display title", () => {
    expect(buildSeededSpeciesRow(race(toh))).toMatchObject({ id: "srd_toh_erina", source: "toh", source_title: "Tome of Heroes (2024)" });
  });

  it("falls back to the document's name when it has no display name", () => {
    const { display_name: _display, ...plain } = toh;
    expect(buildSeededSpeciesRow(race(plain))?.source_title).toBe("Tome of Heroes");
  });

  it("maps nothing for a document of a system the library does not carry", () => {
    expect(buildSeededSpeciesRow(race({ ...toh, gamesystem: { name: "Advanced 5th Edition", key: "a5e" } }))).toBeNull();
  });

  it("keeps the subraces it is given", () => {
    const row = buildSeededSpeciesRow(race(toh), undefined, [{ name: "Marsh Erina", description: "Wet.", traits: [] }]);
    expect(row?.subraces).toHaveLength(1);
  });
});

describe("splitForReseed, matching an existing row", () => {
  it("matches on document and record key together, so another book's record of the same key is new", () => {
    const { fresh, refresh } = splitForReseed([seeded("toh_erina")], [{ source_document_key: "other-book", source_record_key: "toh_erina" }]);
    expect(fresh).toHaveLength(1);
    expect(refresh).toEqual([]);
  });
});

describe("buildSeededSpeciesRow walk speed", () => {
  it("gives a species with no walking speed anywhere 30 ft", () => {
    const row = buildSeededSpeciesRow({
      key: "toh_blank",
      name: "Blank",
      desc: "",
      is_subspecies: false,
      subspecies_of: null,
      traits: [],
      document: { key: "toh", name: "Tome of Heroes", display_name: "Tome of Heroes", gamesystem: { name: "5th Edition 2014", key: "5e-2014" } },
    });
    expect(row?.speed).toEqual({ walk: 30 });
  });
});


describe("saveTraitRows (a species' traits are feature rows, #911 wave 3a)", () => {
  const book = { key: "toh", name: "Tome of Heroes", display_name: "Tome of Heroes", gamesystem: { name: "5th Edition 2014", key: "5e-2014" } };
  const race = {
    key: "toh_erina", name: "Erina", desc: "", is_subspecies: false, subspecies_of: null, document: book,
    traits: [{ name: "Spines", desc: "Sharp.", type: null }, { name: "Curl", desc: "Roll up.", type: null }],
  };
  const row = () => buildSeededSpeciesRow(race)!;

  function setup() {
    const fake = createSupabaseFake();
    const official = { user_id: null, kind: "species_trait", source_document_key: "toh", ruleset: "2014" };
    fake.seed("class_features", [
      // The rows the migration (or an earlier seed) made, one with an effect set on it.
      { id: "f-spines", ...official, source_record_key: "toh_erina_spines", name: "Spines", description: "old", mechanics: { passive: [{ kind: "size", purpose: "carry", steps: 1 }] } },
      { id: "f-curl", ...official, source_record_key: "toh_erina_curl", name: "Curl", description: "old", mechanics: {} },
      // A trait the book has since dropped, and a row of another species whose key merely starts alike.
      { id: "f-gone", ...official, source_record_key: "toh_erina_gone", name: "Gone", description: "x", mechanics: {} },
      { id: "f-other", ...official, source_record_key: "toh_erinaceous_bite", name: "Bite", description: "x", mechanics: {} },
      // Another species whose key extends this one's with a subrace-looking word, and the row it lists.
      { id: "f-long", ...official, source_record_key: "toh_erina_long_bite", name: "Long bite", description: "x", mechanics: {} },
    ]);
    fake.seed("library_species", [
      { id: "ls-erina", source_document_key: "toh", source_record_key: "toh_erina", ruleset: "2014", features: { "1": ["f-spines", "f-curl", "f-gone"] }, subraces: null },
      { id: "ls-long", source_document_key: "toh", source_record_key: "toh_erina_long", ruleset: "2014", features: { "1": ["f-long"] }, subraces: null },
    ]);
    return fake;
  }

  // Bug caught: a re-seed that overwrote a row whole would wipe the effect the migration (or #1305's audit) set on it, so
  // Powerful Build would stop working every time the library was refreshed.
  it("refreshes a row's words and leaves its mechanics alone", async () => {
    const fake = setup();
    await saveTraitRows(fake.client as unknown as SupabaseClient, row());
    const spines = fake.rows("class_features").find((r) => r.id === "f-spines")!;
    expect(spines).toMatchObject({ description: expect.any(String) });
    expect(spines.description).not.toBe("old");
    expect(spines.mechanics).toEqual({ passive: [{ kind: "size", purpose: "carry", steps: 1 }] });
  });

  it("lists the rows it found, in the book's order, and files them under the species", async () => {
    const saved = await saveTraitRows(setup().client as unknown as SupabaseClient, row());
    expect(saved.features).toEqual({ "1": ["f-spines", "f-curl"] });
    expect(saved).not.toHaveProperty("traits");
  });

  // Bug caught: a re-seed moved a level 3 trait to level 1, and dropped the row that gives the species its spells.
  it("keeps a row's level and a row that is not the book's", async () => {
    const fake = setup();
    await fake.client.from("library_species").update({ features: { "1": ["f-spines", "f-gone"], "3": ["f-curl", "f-innate"] } }).eq("id", "ls-erina");
    const saved = await saveTraitRows(fake.client as unknown as SupabaseClient, row());
    expect(saved.features).toEqual({ "1": ["f-spines"], "3": ["f-curl", "f-innate"] });
  });

  // Bug caught: a trait the book dropped staying behind as an official row no species lists; and the delete reaching a row
  // of another species whose record key merely starts with this one's.
  it("deletes the species' own row the book no longer lists, and never another species'", async () => {
    const fake = setup();
    await saveTraitRows(fake.client as unknown as SupabaseClient, row());
    const ids = fake.rows("class_features").map((r) => r.id);
    expect(ids).not.toContain("f-gone");
    expect(ids).toContain("f-other");
  });

  // Bug caught: the sweep matched record keys by the prefix "<species key>_", so re-seeding x_elf deleted x_elf_high's rows.
  it("never deletes a row another species lists, though its key begins with this species' key", async () => {
    const fake = setup();
    await saveTraitRows(fake.client as unknown as SupabaseClient, row());
    expect(fake.rows("class_features").map((r) => r.id)).toContain("f-long");
  });
});

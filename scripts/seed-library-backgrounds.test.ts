import { describe, expect, it } from "vitest";
import type { ImportedBackground } from "@/lib/library/open5eBackgroundImport";
import type { Open5eDocumentRef } from "@/lib/library/open5eApi";
import type { ClassFeature } from "@/types/feature.types";
import { backgroundSeedBatches, buildSeededBackgroundRow as buildRow, featureRecordKey, deleteStaleFeatureRows, isSeedableDocument, saveFeatureRow } from "./seed-library-backgrounds";

const FEATS: ClassFeature[] = [{
  id: "feat-alert", user_id: null, campaign_id: null, name: "Alert", description: null, kind: "feat", feat_category: "origin",
  prerequisites: null, repeatable: false, ability_increase: null, mechanics: {}, source: "srd-2024", prerequisite: null, tags: [],
  open5e_import: true, created_at: "", updated_at: "", conceptual_key: "alert", ruleset: "2024",
}];
const buildSeededBackgroundRow = (row: ImportedBackground) => buildRow(row, FEATS);

function mapped(overrides: Partial<ImportedBackground>): ImportedBackground {
  return {
    name: "Acolyte",
    description: null,
    skill_proficiencies: ["Insight", "Religion"],
    tool_proficiencies: [],
    languages: [],
    equipment: null,
    feature: { name: "Shelter of the Faithful", description: "Shelter.", mechanics: {} },
    asi_ability_trio: null,
    origin_feat: null,
    suggested_characteristics: null,
    tags: [],
    source: "srd-2014",
    source_title: "System Reference Document 5.1",
    source_url: null,
    open5e_import: true,
    image_url: null,
    focal_point: null,
    ruleset: "2014",
    conceptual_key: "acolyte",
    source_document_key: "srd-2014",
    source_record_key: "srd-2014_acolyte",
    source_revision: null,
    source_license: "cc-by-40",
    provenance: {},
    ...overrides,
  };
}

describe("buildSeededBackgroundRow", () => {
  it("files the row under Open5e's document key as it comes, with a minted id", () => {
    const row = buildSeededBackgroundRow(
      mapped({ source: "tdcs", source_document_key: "tdcs", source_record_key: "tdcs_outlander", name: "Outlander" }),
    );
    expect(row).toMatchObject({
      id: "srd_tdcs_outlander",
      source: "tdcs",
      source_document_key: "tdcs",
      source_record_key: "tdcs_outlander",
    });
  });

  it("carries nothing of the per-user table and never the art", () => {
    const row = buildSeededBackgroundRow(mapped({ image_url: "https://x/y.webp" }));
    expect(row).not.toBeNull();
    for (const key of ["open5e_import", "ai_provenance", "image_url", "focal_point", "user_id"]) {
      expect(row).not.toHaveProperty(key);
    }
  });

  it("refuses an A5E row: A5E is frozen and is not filed under 2014 any more (#934)", () => {
    const row = buildSeededBackgroundRow(
      mapped({ ruleset: null, provenance: { document: { gamesystem: { key: "a5e", name: "A5E" } } } }),
    );
    expect(row).toBeNull();
  });

  it("keeps what Open5e supplied, and falls back to the book's slug for a missing title", () => {
    const row = buildSeededBackgroundRow(mapped({ source_title: null }));
    expect(row).toMatchObject({ name: "Acolyte", skill_proficiencies: ["Insight", "Religion"], feature: { name: "Shelter of the Faithful" }, source_title: "srd-2014" });
    expect(buildSeededBackgroundRow(mapped({}))?.source_title).toBe("System Reference Document 5.1");
  });

  it.each([
    ["no document key", { source_document_key: null }],
    ["no record key", { source_record_key: null }],
  ])("refuses a row with %s, since it could not be told apart on a re-run", (_name, over) => {
    expect(buildSeededBackgroundRow(mapped(over))).toBeNull();
  });

  it("refuses a document with no supported ruleset", () => {
    expect(buildSeededBackgroundRow(mapped({ ruleset: null, provenance: { document: { gamesystem: { key: "pf2e" } } } }))).toBeNull();
  });
});

it("seeds loadouts by record ID and omits the grants column entirely when refreshing a curated row", () => {
  // SRD 5.2, Criminal. A renamed or translated record must still grant two daggers.
  const criminal = buildSeededBackgroundRow(mapped({
    source_document_key: "srd-2024", source_record_key: "srd-2024_criminal",
    name: "Translated", ruleset: "2024", equipment: null,
  }))!;
  const sage = { ...criminal, id: "srd_srd_2024_sage" };
  const { fresh, refresh } = backgroundSeedBatches([criminal, sage], new Set([sage.id]));
  expect(fresh.map((r) => r.id)).toEqual([criminal.id]);
  expect(fresh[0]?.equipment_grants?.a.items).toContainEqual({ library_item_id: "srd_srd_2024_dagger", quantity: 2 });
  expect(refresh).toEqual([sage]);
  expect(refresh[0]).not.toHaveProperty("equipment_grants");
});

describe("the origin feat is resolved at import", () => {
  // Bug caught: the book's spelling written to the library row, to be matched again by name on every read.
  it("stores the feat row's id and variant for a feat the library has", () => {
    const row = buildSeededBackgroundRow(mapped({ ruleset: "2024", origin_feat: { name: "Alert", variant: null } }));
    expect(row).toMatchObject({ origin_feat: { feature_id: "feat-alert", variant: null }, origin_feat_unresolved: null });
  });

  it("leaves a feat no row matches empty and records the wording, never a name in origin_feat", () => {
    const row = buildSeededBackgroundRow(mapped({ ruleset: "2024", origin_feat: { name: "Skilled", variant: null } }));
    expect(row).toMatchObject({ origin_feat: null, origin_feat_unresolved: "Skilled" });
  });
});

describe("saveFeatureRow", () => {
  const seeded = (over: Partial<ImportedBackground> = {}) => buildSeededBackgroundRow(mapped(over))!;
  /** A client whose class_features table already holds `existing` (an official background_feature row), and that records what is written. */
  function client(existing: { id: string } | null) {
    const writes: { op: string; payload?: unknown }[] = [];
    interface Stub extends Promise<{ data: unknown; error: null }> {
      is: () => Stub;
      eq: () => Stub;
      in: () => Stub;
      select: () => Stub;
      single: () => Promise<{ data: { id: string }; error: null }>;
    }
    const query = (): Stub => {
      const stub: Stub = Object.assign(Promise.resolve({ data: existing ? [existing] : [], error: null }), {
        is: () => stub, eq: () => stub, in: () => stub, select: () => stub,
        single: async () => ({ data: { id: "new-row" }, error: null as null }),
      });
      return stub;
    };
    const write = (op: string, payload?: unknown): Stub => {
      writes.push({ op, payload });
      return query();
    };
    return {
      writes,
      client: { from: () => ({ select: query, insert: (p: unknown) => write("insert", p), update: (p: unknown) => write("update", p), delete: () => write("delete") }) } as never,
    };
  }

  it("names the feature row after its background, so a re-seed and the migration find the same row", () => {
    expect(featureRecordKey("srd-2014_acolyte")).toBe("srd-2014_acolyte_feature");
  });

  it("writes the feature as an official background_feature row and lists it at level 1, in place of the draft", async () => {
    const { client: c, writes } = client(null);
    const row = await saveFeatureRow(c, seeded());
    expect(writes[0]).toMatchObject({ op: "insert", payload: { name: "Shelter of the Faithful", user_id: null, kind: "background_feature", source_record_key: "srd-2014_acolyte_feature", ruleset: "2014" } });
    expect(row.features).toEqual({ "1": ["new-row"] });
    expect(row).not.toHaveProperty("feature");
  });

  // Bug caught: a re-seed overwriting what the row does with an empty mechanics, undoing a conversion or an audit.
  it("refreshes the words of a row that exists and leaves its mechanics alone", async () => {
    const { client: c, writes } = client({ id: "old-row" });
    const row = await saveFeatureRow(c, seeded());
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ op: "update" });
    expect(writes[0]!.payload).not.toHaveProperty("mechanics");
    expect(row.features).toEqual({ "1": ["old-row"] });
  });

  // Bug caught: the official feature row deleted before the library row stopped listing it, so a failed upsert left the
  // row pointing at a deleted feature.
  it("leaves the row of a background the book no longer gives a feature for the caller to delete after the upsert", async () => {
    const { client: c, writes } = client({ id: "old-row" });
    const stale: string[] = [];
    const row = await saveFeatureRow(c, seeded({ feature: null }), stale);
    expect(writes).toEqual([]);
    expect(stale).toEqual(["old-row"]);
    expect(row.features).toEqual({});
    await deleteStaleFeatureRows(c, stale);
    expect(writes.map((w) => w.op)).toEqual(["delete"]);
  });
});

describe("isSeedableDocument", () => {
  const base: Open5eDocumentRef = {
    key: "x",
    name: "X",
    gamesystem: { name: "5e", key: "5e-2014" },
    licenses: [{ name: "OGL", key: "ogl-10a" }],
  };

  it("takes a redistributable 5e document", () => {
    expect(isSeedableDocument(base)).toBe(true);
  });

  it("refuses a redistributable A5E document (frozen, #934)", () => {
    expect(isSeedableDocument({ ...base, gamesystem: { name: "A5E", key: "a5e" } })).toBe(false);
  });

  it("refuses an unlicensed document and a non-5e one", () => {
    expect(isSeedableDocument({ ...base, licenses: [] })).toBe(false);
    expect(isSeedableDocument({ ...base, gamesystem: { name: "PF", key: "pf2e" } })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { buildMirrorSql, LIBRARY_TABLES } from "./dev-library-sql";

describe("LIBRARY_TABLES", () => {
  it("puts content_sources first, since every library row names one", () => {
    expect(LIBRARY_TABLES[0].table).toBe("content_sources");
  });

  it("mirrors the Dungeon Craft library, unpruned because user rows reference it (#1060)", () => {
    for (const table of ["library_traps", "library_dungeon_features", "library_puzzles", "library_dressing", "library_roll_tables"]) {
      const entry = LIBRARY_TABLES.find((t) => t.table === table);
      expect(entry).toMatchObject({ key: "id", prune: false });
    }
  });

  it("mirrors the official class maps, or a character's class features name rows the local library lacks", () => {
    expect(LIBRARY_TABLES.find((t) => t.table === "system_classes")).toMatchObject({ key: "id", prune: false });
    const names = LIBRARY_TABLES.map((t) => t.table);
    expect(names.indexOf("system_classes")).toBeLessThan(names.indexOf("class_features"));
  });

  it("archives a published tile pack production does not publish, or the picker lists a pack twice (#1466)", () => {
    const entry = LIBRARY_TABLES.find((t) => t.table === "library_tile_packs");
    if (!entry) throw new Error("library_tile_packs is not mirrored");
    const out = buildMirrorSql(
      [{ ...entry, rows: [{ id: "new", pack_id: "water" }], columns: ["id", "pack_id", "status"] }],
      "t",
    );
    expect(out).toContain("update public.library_tile_packs set status = 'archived' where status = 'published' and id::text <> all");
    expect(out).not.toContain("delete from public.library_tile_packs where id::text");
  });

  it("never mirrors per-account art overrides", () => {
    const names = LIBRARY_TABLES.map((t) => t.table);
    // Bug: the personal override table mirrored from production into every dev stack (it belongs to accounts).
    expect(names).not.toContain("library_art_overrides");
  });
});

describe("buildMirrorSql (#953)", () => {
  const sql = buildMirrorSql(
    [
      {
        table: "library_monsters",
        key: "id",
        prune: false,
        rows: [{ id: "srd_srd_aboleth", name: "Aboleth", source: "srd-2014", prod_only: 1 }],
        columns: ["id", "name", "source", "local_only"],
      },
      { table: "library_items", key: "id", prune: false, rows: [], columns: ["id", "name"] },
    ],
    "t",
  );

  it("upserts on the key, naming only the columns both sides have", () => {
    expect(sql).toContain("insert into public.library_monsters (id, name, source)");
    expect(sql).toContain("on conflict (id) do update set name = excluded.name, source = excluded.source;");
    expect(sql).toContain("select x.id, x.name, x.source from");
    expect(sql).not.toContain("x.prod_only");
    expect(sql).not.toContain("local_only");
  });

  it("skips a table production returned nothing for", () => {
    expect(sql).not.toContain("public.library_items");
  });

  it("keeps local-only rows, so an older dump's references keep resolving", () => {
    expect(sql).not.toMatch(/delete from public\.library_monsters/);
  });

  it("prunes a table nothing refers to by key, down to production's rows", () => {
    const pruned = buildMirrorSql(
      [{ table: "library_rules", key: "id", prune: true, rows: [{ id: "r1", name: "Abilities" }], columns: ["id", "name"] }],
      "t",
    );
    expect(pruned).toContain('delete from public.library_rules where id::text <> all (select jsonb_array_elements_text($t$["r1"]$t$::jsonb));');
  });

  it("moves campaigns off the retired wotc-srd slug onto both SRD editions", () => {
    expect(sql).toContain("'srd-2014'");
    expect(sql).toContain("'srd-2024'");
    expect(sql).toContain("delete from public.campaign_enabled_sources where source_slug = 'wotc-srd';");
  });

  it("refuses rows without the key column", () => {
    expect(() =>
      buildMirrorSql([{ table: "library_rules", key: "id", prune: true, rows: [{ name: "x" }], columns: ["id", "name"] }], "t"),
    ).toThrow(/key column/);
  });

  it("deletes a local twin under another id before upserting on the id, official rows only", () => {
    const sql = buildMirrorSql(
      [
        {
          table: "class_features",
          key: "id",
          prune: false,
          identity: { columns: ["source_document_key", "source_record_key"], nullColumns: ["user_id"] },
          rows: [{ id: "prod-1", source_document_key: "toh", source_record_key: "ash", user_id: null }],
          columns: ["id", "source_document_key", "source_record_key", "user_id"],
        },
      ],
      "t",
    );
    const del = sql.indexOf("delete from public.class_features l using");
    expect(del).toBeGreaterThan(-1);
    expect(del).toBeLessThan(sql.indexOf("insert into public.class_features"));
    expect(sql).toContain(
      "where l.source_document_key = p.source_document_key and l.source_record_key = p.source_record_key and l.id <> p.id and l.user_id is null;",
    );
  });
});

describe("buildMirrorSql, items built on a base", () => {
  it("writes the base items before the entries made from them, so an empty library accepts both", () => {
    const sql = buildMirrorSql(
      [
        {
          table: "library_items",
          key: "id",
          prune: false,
          rows: [
            { id: "srd_srd_flame_tongue", name: "Flame Tongue", bases: { items: [{ item: "srd_srd_battleaxe" }] } },
            { id: "srd_srd_battleaxe", name: "Battleaxe", bases: null },
          ],
          columns: ["id", "name", "bases"],
        },
      ],
      "t",
    );
    const inserts = sql.split("\n").filter((l) => l.startsWith("insert into public.library_items"));
    // Bug: one statement in production's order; validate_item_bases refused Flame Tongue before Battleaxe existed.
    expect(inserts).toHaveLength(2);
    expect(inserts[0]).toContain('"srd_srd_battleaxe","name":"Battleaxe"');
    expect(inserts[0]).not.toContain("Flame Tongue");
    expect(inserts[1]).toContain("Flame Tongue");
  });
});

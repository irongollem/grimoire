import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSql, cultureEntries, cultureId, escapeSql, parseCulture, pruneSql } from "./build-migration.mjs";

/** A tiny culture draft; `patterns` and the lists are the parts a test changes. */
function draft(opts: { patterns?: string; starts?: string[]; ends?: string[]; title?: string } = {}): string {
  const starts = opts.starts ?? ["gull · bird", "marrow · late, kept"];
  const ends = opts.ends ?? ["wick · village"];
  return [
    `# ${opts.title ?? "Coastal"}`,
    "Species: human, elf · Biomes: coast · Eras: late medieval",
    `Patterns: ${opts.patterns ?? "Start + End (family)"}`,
    "## Starts",
    ...starts.map((s) => `- ${s}`),
    "## Ends",
    ...ends.map((s) => `- ${s}`),
    "Examples: Gullwick (gull + wick)",
    "",
  ].join("\n");
}

describe("the Patterns line", () => {
  // Mapping decided in the epic (#1449, frame 12 of the analog generators board).
  it.each([
    ["Start + End (family)", ["family"]],
    ["Start + End", ["family"]],
    ["Start (given, short) · Start (given)", ["given_short"]],
    ["Start + End (given)", ["given_compound"]],
    ["Start (given + family)", ["given_family"]],
    ["Start (given) + Start + End (family)", ["given_family"]],
    ["Start + End (given) + Start + End (clan)", ["compound_given_family"]],
    ["Start + End (given) + Start + End (kin)", ["compound_given_family"]],
    ["Start + End (given) + Start (house)", ["compound_given_house"]],
    ["Start + End (family) · Start (given, short) · Start + End · Start (given + family)", ["family", "given_short", "given_family"]],
  ])("reads %s as %j, once each and in order", (line, ids) => {
    expect(parseCulture(draft({ patterns: line }), "coastal.md").patterns).toEqual(ids);
  });

  it("refuses a pattern it does not know, naming the file and line", () => {
    expect(() => parseCulture(draft({ patterns: "Start + Start (given)" }), "coastal.md")).toThrow(/coastal\.md:3: unknown pattern/);
  });
});

describe("the Examples line", () => {
  // Bug caught: the sample names being read as parts (or as an unknown line), so a gloss like "gull + wick" ends up in the library.
  it("is for readers only: it is skipped, whatever it holds, and changes nothing", () => {
    const plain = draft();
    const quiet = plain.replace("Examples: Gullwick (gull + wick)", "Examples: Wrenfall (wren + fall) · - tern · bird · Oakmere (oak + mere)");
    expect(parseCulture(quiet, "coastal.md")).toEqual(parseCulture(plain, "coastal.md"));
    expect(parseCulture(quiet, "coastal.md").starts.map((p) => p.text)).toEqual(["gull", "marrow"]);
  });
});

describe("the parts", () => {
  it("lower-cases the text and keeps a concept with a comma whole", () => {
    const culture = parseCulture(draft({ starts: ["Marrow · late, kept"] }), "coastal.md");
    expect(culture.starts).toEqual([{ text: "marrow", concept: "late, kept" }]);
  });

  it("puts every start before every end, one entry each, and a part in both lists twice", () => {
    const culture = parseCulture(draft({ starts: ["ulae · tide"], ends: ["ulae · tide", "ara · gentle"] }), "elvish.md");
    expect(cultureEntries(culture).map((e) => `${e.slot}:${e.label}`)).toEqual(["start:ulae", "end:ulae", "end:ara"]);
  });

  it.each([
    ["a part with no concept", { starts: ["gull"] }, /coastal\.md:5: the part "gull" has no concept/],
    ["a part with an empty concept", { starts: ["gull · "] }, /coastal\.md:5: .*concept/],
    ["a duplicate within a slot", { starts: ["gull · bird", "Gull · other"] }, /coastal\.md:6: "gull" is in starts twice/],
    ["an empty Starts list", { starts: [] }, /Starts list is empty/],
    ["an empty Ends list", { ends: [] }, /Ends list is empty/],
  ])("fails loudly on %s", (_name, opts, message) => {
    expect(() => parseCulture(draft(opts), "coastal.md")).toThrow(message);
  });
});

describe("the SQL", () => {
  it("doubles an apostrophe in the name, the concept and the JSON, and nowhere leaves one bare", () => {
    expect(escapeSql("O'Neil")).toBe("O''Neil");
    const sql = buildSql([{ file: "coastal.md", text: draft({ title: "Drover's", starts: ["gull · bird's nest"] }) }]);
    expect(sql).toContain("'Drover''s'");
    expect(sql).toContain("bird''s nest");
  });

  it("gives the same output on two runs and builds the id from the file stem", () => {
    const files = [{ file: "old-weald.md", text: draft() }, { file: "coastal.md", text: draft() }];
    expect(buildSql(files)).toBe(buildSql([...files].reverse()));
    expect(buildSql(files)).toContain("'grimoire_names_old_weald'");
    expect(cultureId("old-weald.md")).toBe("grimoire_names_old_weald");
  });

  it("is an idempotent upsert of a dice-less table in the Grimoire Names book", () => {
    const sql = buildSql([{ file: "coastal.md", text: draft() }]);
    expect(sql).toContain("on conflict (id) do update");
    expect(sql).toContain("'grimoire-names'");
    expect(sql).toMatch(/null,\n {2}'\[\{"label":"gull","slot":"start","concept":"bird","weight":1,"min":1,"max":1\}/);
  });

  it("refuses two files that make one id", () => {
    const files = [{ file: "old-weald.md", text: draft() }, { file: "old_weald.md", text: draft() }];
    expect(() => buildSql(files)).toThrow(/same id|also made by|grimoire_names_old_weald/);
  });
});

describe("a pattern needs the lists it draws from", () => {
  // Bug caught: a compound pattern in a culture with no Ends, which would be offered and then could build no name.
  it("names the Patterns line when a pattern's list is empty", () => {
    expect(() => parseCulture(draft({ patterns: "Start + End (given)", ends: [] }), "coastal.md")).toThrow(
      /coastal\.md:3: the pattern given_compound needs an end part/,
    );
  });

  // Bug caught: a start-only culture refused, or a missing section heading read as an empty list.
  it("accepts a start-only pattern with no ends listed, but not a missing section", () => {
    const startOnly = draft({ patterns: "Start (given, short)", ends: [] });
    expect(() => parseCulture(startOnly, "coastal.md")).toThrow(/Ends list is empty/);
    const noEnds = startOnly.replace("## Ends\n", "");
    expect(() => parseCulture(noEnds, "coastal.md")).toThrow(/no `## Ends` section/);
  });
});

describe("the whole book", () => {
  const two = [{ file: "coastal.md", text: draft() }, { file: "elvish.md", text: draft({ title: "Elvish" }) }];

  // Bug caught: a deleted draft leaving its culture in the library for ever (or taking a book's other rows with it).
  it("prunes only this book's rows whose draft is gone, after clearing the species that use them", () => {
    const sql = buildSql(two);
    const del = sql.indexOf("delete from public.library_roll_tables");
    expect(sql.slice(del)).toContain("source = 'grimoire-names' and id <> all (array['grimoire_names_coastal', 'grimoire_names_elvish']");
    const clear = sql.indexOf("update public.library_species set name_culture_id = null");
    expect(clear).toBeGreaterThan(0);
    expect(clear).toBeLessThan(del);
  });

  // Bug caught: the prune deleting a culture that a place, faction or species (or a campaign table's token) still points
  // at, leaving a pin no foreign key catches and content_integrity failing the deploy.
  it("clears every kind of pin, and every token, before the delete", () => {
    const sql = buildSql(two);
    const del = sql.indexOf("delete from public.library_roll_tables");
    for (const table of ["library_species", "species", "locations", "factions"]) {
      const at = sql.indexOf(`update public.${table} set name_culture_id = null where name_culture_id in (select id from public.library_roll_tables where source = 'grimoire-names'`);
      expect(at, table).toBeGreaterThan(0);
      expect(at, table).toBeLessThan(del);
    }
    const tokens = sql.indexOf("(missing table)");
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThan(del);
    expect(sql).toContain("update public.roll_tables rt set entries");
    expect(sql).toContain("replace(x.e ->> 'label', '{{table:' || r.id || '}}', '(missing table)')");
  });

  // Bug caught: the pgTAP test running a stale copy of the statements, so it proves nothing about what the migration runs.
  it("is the very text supabase/tests/name_cultures.test.sql runs", () => {
    const test = readFileSync(new URL("../../supabase/tests/name_cultures.test.sql", import.meta.url), "utf8");
    expect(test).toContain(pruneSql("select 'nc_prune_gone'::text"));
  });

  // Bug caught: the check file and the pgTAP copy of its name-culture branches drifting, so the test passes against a
  // check that no longer runs in production.
  it("holds the pgTAP copy of the name-culture checks equal to supabase/checks/content_integrity.sql", () => {
    const squash = (text: string) => text.replace(/\s+/g, " ").trim();
    const checks = squash(readFileSync(new URL("../../supabase/checks/content_integrity.sql", import.meta.url), "utf8"));
    const test = readFileSync(new URL("../../supabase/tests/name_cultures.test.sql", import.meta.url), "utf8");
    const copy = test.slice(test.indexOf("select null::text, null::bigint where false") + "select null::text, null::bigint where false".length, test.indexOf("$chk$;", test.indexOf("select null::text")));
    const branches = squash(copy.replace(/^ *--.*$/gm, "")).split(" union all ").filter(Boolean).map((b) => `union all ${b.replace(/^union all /, "")}`);
    expect(branches).toHaveLength(8);
    for (const branch of branches) expect(checks, branch.slice(0, 80)).toContain(branch);
  });

  // Bug caught: the id following the content (an edit to a part minting a new row beside the old one).
  it("keeps a row's id when its parts change", () => {
    const a = buildSql([{ file: "coastal.md", text: draft({ starts: ["gull · bird"] }) }]);
    const b = buildSql([{ file: "coastal.md", text: draft({ starts: ["tern · bird"] }) }]);
    expect(a).not.toBe(b);
    expect(a).toContain("'grimoire_names_coastal'");
    expect(b).toContain("'grimoire_names_coastal'");
  });

  // Bug caught: a species left pointing at a culture whose file is not there (the pin check would fail the deploy).
  it("sets a species only to a culture that exists", () => {
    expect(buildSql(two)).toContain("('srd_srd_elf', 'grimoire_names_elvish')");
    expect(buildSql(two)).not.toContain("grimoire_names_highcairn')");
  });

  it("refuses an empty directory", () => {
    expect(() => buildSql([])).toThrow(/no draft files/);
  });
});

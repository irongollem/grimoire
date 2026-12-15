import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSql, DEFAULT_DRAFTS, parseCulture, readDrafts } from "./build-migration.mjs";

// The maintainer's real drafts live outside the repo, so CI does not have them: the test says so and skips. On their
// machine it is the check that an edit left every file buildable, and any failure names the file and line.
const here = existsSync(DEFAULT_DRAFTS);

describe.skipIf(!here)(here ? "the real name drafts" : `the real name drafts (skipped: ${DEFAULT_DRAFTS} is absent)`, () => {
  it("every culture parses: a slot, a concept on every part, and every pattern buildable", () => {
    const files = readDrafts(DEFAULT_DRAFTS);
    expect(files.length).toBeGreaterThan(0);
    for (const { file, text } of files) {
      const culture = parseCulture(text, file);
      expect(culture.starts.length + culture.ends.length, file).toBeGreaterThan(0);
    }
  });

  it("builds the whole book's SQL", () => {
    expect(buildSql(readDrafts(DEFAULT_DRAFTS))).toContain("grimoire_names_");
  });
});

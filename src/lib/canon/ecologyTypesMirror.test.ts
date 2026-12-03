import { describe, expect, it } from "vitest";
import { tableSql } from "@/test/schemaSnapshot";
import { ABUNDANCES, ACTIVITIES, KINGDOMS, LINK_KINDS, LIVES_AS } from "./ecologyTypes";

// A value added in SQL and not in the TS list (or the reverse) writes rows a picker cannot show, or offers one the
// database refuses.
function checkList(table: string, constraint: string): string[] {
  const m = tableSql(table).match(new RegExp(`CONSTRAINT ${constraint} CHECK \\(\\(\\w+ = ANY \\(ARRAY\\[([^\\]]*)\\]`));
  if (!m) throw new Error(`no ${constraint} check on ${table}`);
  const values = [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!);
  expect(values.length, constraint).toBeGreaterThan(0);
  return values;
}

describe("ecology enums mirror the habitat ecology tables", () => {
  it.each([
    ["kingdom", "campaign_species", "campaign_species_kingdom", KINGDOMS],
    ["lives_as", "campaign_species", "campaign_species_lives_as", LIVES_AS],
    ["activity", "campaign_species", "campaign_species_activity", ACTIVITIES],
    ["abundance", "campaign_habitat_species", "campaign_habitat_species_abundance", ABUNDANCES],
  ] as const)("%s", (_column, table, constraint, list) => {
    expect([...list]).toEqual(checkList(table, constraint));
  });

  it("link kind", () => {
    expect([...LINK_KINDS]).toEqual(checkList("campaign_species_links", "campaign_species_links_kind"));
  });
});

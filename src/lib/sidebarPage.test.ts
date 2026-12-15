import { describe, expect, it } from "vitest";
import { sidebarPage } from "./sidebarPage";

describe("sidebarPage (#1437)", () => {
  // Bugs caught: a detail page keeping a choice apart from its list; a rail surface opening full or
  // sharing its list's choice; a list page opening as a rail; a section matching on half a path segment;
  // a page outside the nav all sharing one empty key.
  it.each([
    ["/npcs", "npcs", "/npcs", false],
    ["/npcs/abc", "npc-detail", "/npcs", false],
    ["/campaign/settings", "campaign-settings", "/campaign/settings", false],
    ["/encounters/abc", "encounter-detail", "/encounters", false],
    ["/encounters/abc/run", "encounter-run", "encounter-run", true],
    ["/locations/abc/explore", "site-explore", "site-explore", true],
    ["/scriptorium", "scriptorium", "/scriptorium", false],
    ["/scriptorium/new", "scriptorium-new", "scriptorium-editor", true],
    ["/scriptorium/abc", "scriptorium-editor", "scriptorium-editor", true],
    ["/websites", "websites", "websites", false],
    ["/loot-tables/abc", "loot-table-detail", "loot-table-detail", false],
  ])("%s (%s) is page %s, rail %s", (path, name, key, startsFolded) => {
    expect(sidebarPage(path, name)).toEqual({ key, startsFolded });
  });
});

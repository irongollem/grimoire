import { describe, expect, it } from "vitest";
import { unsharedTableNames } from "@/lib/rollTables/sharing";

const own = [
  { id: "self", name: "Self", players_can_roll: false },
  { id: "villains", name: "Villains", players_can_roll: false },
  { id: "colours", name: "Colours", players_can_roll: true },
  { id: "unused", name: "Unused", players_can_roll: false },
];

describe("unsharedTableNames", () => {
  // Fails if the warning names a shared, unreferenced or library table, or the table itself.
  it("names only the unshared own tables an entry rolls on", () => {
    const entries = [{ label: "{{table:villains}} in {{table:colours}}" }, { label: "{{table:self}} {{table:grimoire_tables_quirks}}" }];
    expect(unsharedTableNames(entries, own, "self")).toEqual(["Villains"]);
  });
});

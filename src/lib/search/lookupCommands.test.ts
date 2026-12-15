import { describe, expect, it } from "vitest";
import { createCommands, matchCommands, matchPages, type LookupCommand } from "./lookupCommands";
import { NAV_ITEMS, type NavItem } from "@/lib/nav";

const page = (label: string, over: Partial<NavItem> = {}): NavItem => ({ label, to: `/${label}`, icon: {}, description: "", ...over });
const labels = (commands: LookupCommand[]) => commands.map((command) => command.label);

describe("matchPages", () => {
  // Bug caught: a page with a name of our own only findable by that name (#1437: "tokens" found nothing).
  it.each([
    ["tokens", "The Mint"],
    ["DownTime", "Interlude"],
  ])("finds %s as %s", (query, label) => {
    expect(labels(matchPages(NAV_ITEMS, query))).toContain(label);
  });

  // Bug caught: the second line a DM reads under a name is not searched, so typing it finds nothing or only
  // a description match. Neither word pair is an alias or in the description.
  it.each([
    ["in-world dates", "Calendar"],
    ["species and classes", "Character Codex"],
  ])("finds %s by the plain line of %s", (query, label) => {
    expect(labels(matchPages(NAV_ITEMS, query))).toEqual([label]);
  });

  // Bug caught: Campaign settings left the groups (#1437) and fell out of what Look up searches.
  it("still finds Campaign settings", () => {
    expect(matchPages(NAV_ITEMS, "settings").map((command) => command.to)).toContain("/campaign/settings");
  });

  // Bug caught: nav order deciding, so a page that only mentions the word sits above the page named by it.
  it("ranks a name that starts with the word, then one that holds it, then a description", () => {
    const items = [page("Forge", { description: "map cards" }), page("Bitmap"), page("Atlas", { aliases: ["maps"] })];
    expect(labels(matchPages(items, "map"))).toEqual(["Atlas", "Bitmap", "Forge"]);
  });

  // Bug caught: the cap applied before ranking, dropping the best hit off the end of the list.
  it("keeps five, the best ones", () => {
    const items = [...[1, 2, 3, 4, 5].map((n) => page(`Old map ${n}`)), page("Maps")];
    const found = labels(matchPages(items, "map"));
    expect(found).toHaveLength(5);
    expect(found[0]).toBe("Maps");
  });

  // Bug caught: an empty box matching every page, since every string holds "".
  it("finds nothing for a blank query", () => {
    expect(matchPages(NAV_ITEMS, "  ")).toEqual([]);
    expect(matchCommands([{ id: "a", kind: "action", label: "New NPC", detail: null }], "  ")).toEqual([]);
  });
});

describe("createCommands", () => {
  // Bug caught: "New x" offered for a page with nothing to create, which lands on the 404 or a record called "new".
  it("skips a page with no record name or no /new route", () => {
    const items = [page("npcs", { singular: "NPC" }), page("codex", { singular: "species" }), page("web")];
    expect(createCommands(items, (path) => path !== "/codex/new")).toEqual([
      { id: "create:/npcs", kind: "action", label: "New NPC", detail: "npcs", to: "/npcs/new" },
    ]);
  });

});

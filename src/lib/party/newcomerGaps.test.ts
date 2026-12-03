import { describe, expect, it } from "vitest";
import { functionBody } from "@/test/schemaSnapshot";
import { GAP_KINDS, UNLINKED_GAP_KINDS, gapRoute, type NewcomerGap } from "./newcomerGaps";

/** The `parent_kind` the SQL gives each kind that has no page of its own (`private.newcomer_rows`). */
const SQL_PARENT: Record<string, string> = {
  canon_lore_passages: "canon_entries",
  faction_npcs: "factions",
  faction_party_members: "factions",
  npc_memories: "npcs",
  quest_beats: "quests",
  world_links: "canon_entries",
};

const gap = (kind: string): NewcomerGap => ({ kind, id: "x1", label: "L", parent_kind: SQL_PARENT[kind] ?? null, parent_id: "p1" });

describe("newcomer gap kinds", () => {
  // Bug caught: the client's kind list drifted from the function's, so a new kind showed as a raw table name.
  it("lists exactly the kinds newcomer_kinds() returns", () => {
    const list = functionBody("private.newcomer_kinds").match(/array\[([\s\S]*?)\]/)?.[1];
    if (!list) throw new Error("private.newcomer_kinds() has no array");
    const kinds = [...list.matchAll(/'(\w+)'/g)].map((m) => m[1]!);
    expect(kinds.length).toBeGreaterThan(0);
    expect([...GAP_KINDS].sort()).toEqual([...kinds].sort());
  });

  // Bug caught: a kind the SQL returns rendered as unlinked text with no route and no decision recorded.
  it("gives every kind a page, its parent's page, or a recorded reason it has none", () => {
    for (const kind of GAP_KINDS) {
      if (UNLINKED_GAP_KINDS.includes(kind)) expect(gapRoute(gap(kind)), kind).toBeNull();
      else expect(gapRoute(gap(kind)), kind).not.toBeNull();
    }
  });

  it("opens a canon entry on its own page and a lore passage on its entry", () => {
    expect(gapRoute({ ...gap("canon_entries"), id: "e1" })).toBe("/canon?entry=e1");
    expect(gapRoute({ ...gap("canon_lore_passages"), parent_id: "e2" })).toBe("/canon?entry=e2");
  });
});

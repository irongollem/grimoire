import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { useShareWithParty } from "@/composables/openBook/useOpenBookShare";

function shareWithParty(
  targets: Parameters<ReturnType<typeof useShareWithParty>["mutateAsync"]>[0]["targets"],
  partyIds: string[] = ["pc-1", "pc-2"],
) {
  let mutation!: ReturnType<typeof useShareWithParty>;
  mount(defineComponent({ setup() { mutation = useShareWithParty(); return () => null; } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return mutation.mutateAsync({ partyIds, targets, seedNpcFields: new Set(["n-new"]) }).then(() => flushPromises());
}

describe("useShareWithParty (#1292 PR 6b)", () => {
  beforeEach(() => {
    fake.reset();
    const old = { audience: "nobody", audience_members: [] };
    fake.seed("locations", [{ id: "l1", ...old }]);
    fake.seed("factions", [{ id: "f1", ...old }]);
    fake.seed("pantheons", [{ id: "p1", ...old }]);
    fake.seed("deities", [{ id: "d1", ...old }]);
    fake.seed("npcs", [
      { id: "n-new", ...old, player_visible_fields: [] },
      { id: "n-old", ...old, player_visible_fields: ["name"] },
    ]);
    fake.seed("canon_entries", [{ id: "c1", player_visible_to: [] }]);
    fake.seed("notes", [{ id: "no1", player_visible_to: [] }]);
  });

  it("stores the party itself on a place, NPC, faction, pantheon or deity, never a list of today's party", async () => {
    await shareWithParty([
      { type: "location", ids: ["l1"] },
      { type: "npc", ids: ["n-new", "n-old"] },
      { type: "faction", ids: ["f1"] },
      { type: "pantheon", ids: ["p1"] },
      { type: "deity", ids: ["d1"] },
    ]);
    for (const table of ["locations", "npcs", "factions", "pantheons", "deities"]) {
      for (const row of fake.rows(table)) expect(row, `${table} ${String(row.id)}`).toMatchObject({ audience: "party", audience_members: [] });
    }
  });

  it("still seeds the default fields of an NPC the DM never shared", async () => {
    await shareWithParty([{ type: "npc", ids: ["n-new", "n-old"] }]);
    const byId = new Map(fake.rows("npcs").map((row) => [row.id, row]));
    expect((byId.get("n-new")!.player_visible_fields as string[]).length).toBeGreaterThan(0);
    expect(byId.get("n-old")!.player_visible_fields).toEqual(["name"]);
  });

  it("gives canon and notes, which still hold a list, every party member", async () => {
    await shareWithParty([
      { type: "canon", ids: ["c1"] },
      { type: "note", ids: ["no1"] },
    ]);
    expect(fake.rows("canon_entries")[0].player_visible_to).toEqual(["pc-1", "pc-2"]);
    expect(fake.rows("notes")[0].player_visible_to).toEqual(["pc-1", "pc-2"]);
  });

  // Bug caught (#1292 6b review): the empty-party guard ran for every target, so a campaign with no characters yet
  // could not share a place with the party although 'party' needs no list.
  it("shares a place with the party in a campaign with no characters, and refuses only what needs the list", async () => {
    await shareWithParty([{ type: "location", ids: ["l1"] }], []);
    expect(fake.rows("locations")[0]).toMatchObject({ audience: "party", audience_members: [] });
    await expect(shareWithParty([{ type: "note", ids: ["no1"] }], [])).rejects.toThrow("at least one party member");
  });
});

import { defineComponent, h, ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake, party } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake(), party: { value: [] as Record<string, unknown>[] } };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref(party.value) }) }));

import { usePartySight } from "./usePartySight";
import { usePartySenses } from "@/composables/party/usePartySenses";
import { formatSenses } from "@/rules/characterSenses";

// A species whose darkvision exists only as a sense effect on a trait row: its name says nothing about it.
beforeEach(() => {
  fake.reset();
  fake.seed("library_species", [{ id: "srd_owl", name: "Owlfolk", size: "medium", features: { "1": ["t-eyes"] }, subraces: null }]);
  fake.seed("species", []);
  fake.seed("class_features", [
    { id: "t-eyes", name: "Moonlit Eyes", kind: "species_trait", user_id: null, mechanics: { passive: [{ kind: "sense", sense: "darkvision", feet: 120 }] } },
  ]);
  party.value = [{ id: "m1", species_id: "srd_owl", subrace: null, ruleset: "2024", senses: "" }];
});

function setup<T>(use: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = use(); return () => h("div"); } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

describe("a species' sense effect reaches what a player sees", () => {
  // Bug caught (#911 wave 3a): senses read from a trait's name or prose, so a species whose trait is not called
  // "Darkvision" saw nothing in the dark and the sheet's Senses line stayed empty.
  it("the Senses line shows the darkvision the trait row carries", async () => {
    const sensesOf = setup(() => usePartySenses());
    await flushPromises();
    expect(formatSenses(sensesOf.value("m1")!)).toBe("Darkvision 120 ft.");
  });

  it("fog of war: the character's viewer sees by that darkvision", async () => {
    const tokens = [{ instance_id: "i1", type: "player", party_member_id: "m1", position: { x: 0, y: 0 }, size: "medium" as const, footprint: 1 }];
    const sight = setup(() => usePartySight({ live: null, doorStates: [], zones: [], tokens, grid: null }));
    await flushPromises();
    expect(sight.viewers.value.map((v) => v.darkvisionFeet)).toEqual([120]);
  });
});

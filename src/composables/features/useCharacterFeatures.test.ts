// @vitest-environment jsdom
import { defineComponent, h, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { useCharacterFeatures } from "./useCharacterFeatures";
import type { PartyMember } from "@/types/party.types";

const feature = (id: string) => ({ id, name: id, kind: "class_feature", user_id: null, ruleset: "2024", mechanics: { passive: [{ kind: "sense", sense: "darkvision", feet: 30 }] } });

const member = {
  id: "m1", class_choices: {}, level_choices: {}, species_id: null, subrace: null, background_id: null,
  ruleset: "2014", proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
} as unknown as PartyMember;

const classRow = (over: Record<string, unknown>) => ({
  id: "cc1", party_member_id: "m1", class_name: "Bard", subclass_name: null, levels: 3, sort_order: 0,
  class_definition_id: "sys-2024", class_definition_kind: "system", subclass_definition_id: null, ...over,
});

beforeEach(() => {
  fake.reset();
  fake.seed("library_species", []);
  fake.seed("species", []);
  fake.seed("library_backgrounds", []);
  fake.seed("backgrounds", []);
  // A 2024 definition on a table playing 2014: an edition-filtered list would never return it.
  fake.seed("system_classes", [{ id: "sys-2024", ruleset: "2024", class_name: "Bard", features: { "1": ["f-2024"] } }]);
  fake.seed("custom_classes", []);
  fake.seed("custom_subclasses", []);
  fake.seed("class_features", [feature("f-2024")]);
});

function setup<T>(use: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = use(); return () => h("div"); } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

describe("useCharacterFeatures reads a character's own class definitions by id", () => {
  // Bug caught: definitions came from lists filtered by the table's edition, so a character whose class is of another edition lost its features.
  it("grants a feature from a definition of another edition than the table's, and is complete", async () => {
    fake.seed("character_classes", [classRow({})]);
    const fx = setup(() => useCharacterFeatures(ref(member)));
    await vi.waitFor(() => expect(fx.complete.value).toBe(true));
    await flushPromises();
    expect(fx.granted.value.map((g) => g.feature.id)).toEqual(["f-2024"]);
    expect(fx.isPending.value).toBe(false);
  });

  // Bug caught: a disabled query (a classless character, no ids) reads as pending forever, so a sheet shows a spinner.
  it("is not pending, and is complete, for a character with no class rows", async () => {
    fake.seed("character_classes", []);
    const fx = setup(() => useCharacterFeatures(ref(member)));
    await vi.waitFor(() => expect(fx.isPending.value).toBe(false));
    expect(fx.complete.value).toBe(true);
    expect(fx.granted.value).toEqual([]);
  });
});

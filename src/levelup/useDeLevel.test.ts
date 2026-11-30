// @vitest-environment jsdom
import { defineComponent, h, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia } from "pinia";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { useDeLevel } from "./useDeLevel";
import type { CharacterClass } from "@/types/multiclass.types";
import type { PartyMember } from "@/types/party.types";

const classRow = {
  id: "cc1", party_member_id: "m1", class_name: "Bard", subclass_name: null, levels: 3, sort_order: 0,
  class_definition_id: "sys-2024", class_definition_kind: "system", subclass_definition_id: null,
} as unknown as CharacterClass;

beforeEach(() => {
  fake.reset();
  fake.seed("system_classes", [{ id: "sys-2024", ruleset: "2024", class_name: "Bard", features: {}, armor_proficiencies: [] }]);
  fake.seed("custom_classes", []);
  fake.seed("custom_subclasses", []);
  fake.seed("class_features", []);
});

describe("useDeLevel", () => {
  // Bug caught: definitions came from edition-filtered lists, so a character of another edition never resolved and its de-level stayed loading forever (or wrote from a guess).
  it("finishes loading for a class pinned to a definition of another edition than the table's", async () => {
    let out!: ReturnType<typeof useDeLevel>;
    const member = { id: "m1", class_choices: {}, level_choices: {}, class_resources: {}, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } as unknown as PartyMember;
    mount(defineComponent({ setup() { out = useDeLevel(() => member, ref([classRow])); return () => h("div"); } }), {
      global: { plugins: [createPinia(), [VueQueryPlugin, { queryClient: new QueryClient() }]] },
    });
    expect(out.isLoading.value).toBe(true);
    await vi.waitFor(() => expect(out.isLoading.value).toBe(false));
    expect(out.rowCasting(classRow, true)).toBeNull();
    await flushPromises();
  });
});

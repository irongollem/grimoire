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

const bard = {
  id: "cc1", party_member_id: "m1", class_name: "Bard", subclass_name: null, levels: 2, sort_order: 0,
  class_definition_id: "sys-bard", class_definition_kind: "system", subclass_definition_id: null,
} as unknown as CharacterClass;
const rogue = { ...bard, id: "cc2", class_name: "Rogue", levels: 1, sort_order: 1, class_definition_id: "sys-rogue" } as unknown as CharacterClass;

function run(member: Partial<PartyMember>, classes: CharacterClass[]) {
  let out!: ReturnType<typeof useDeLevel>;
  mount(defineComponent({ setup() { out = useDeLevel(() => member as PartyMember, ref(classes)); return () => h("div"); } }), {
    global: { plugins: [createPinia(), [VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

beforeEach(() => {
  fake.reset();
  fake.seed("class_features", [{ id: "tough", name: "Tough", kind: "feat" }]);
});

describe("useDeLevel", () => {
  // Bug caught: the entry was matched to a class row by name, so a renamed or duplicate-named class took back a level from the wrong row.
  it("takes the last level's entry from the row of the definition it was taken in, not by name", () => {
    const entry = { class_name: "Rogue", class_definition_id: "sys-rogue", record: null };
    const out = run({ level_choices: { 3: entry } } as unknown as Partial<PartyMember>, [bard, rogue]);
    expect(out.classRow.value?.id).toBe("cc2");
    expect(out.entry.value).toBe(entry);
  });

  // Bug caught: a level whose class row is gone still offered a de-level that the database would refuse.
  it("has no entry when the class row it names is gone", () => {
    const out = run({ level_choices: { 3: { class_name: "Rogue", class_definition_id: "sys-gone", record: null } } } as unknown as Partial<PartyMember>, [bard, rogue]);
    expect(out.entry.value).toBeNull();
  });

  // Bug caught: the panel said "Feat removed: a feat" because only the lower class's features were fetched, never the feats the level took.
  it("names the feats the level took", async () => {
    const record = { choices: {}, abilityIncreases: {}, feats: ["tough"], swaps: {} };
    const out = run({ level_choices: { 3: { class_name: "Rogue", class_definition_id: "sys-rogue", record } } } as unknown as Partial<PartyMember>, [bard, rogue]);
    await vi.waitFor(() => expect(out.featuresById.value.get("tough")?.name).toBe("Tough"));
    await flushPromises();
  });
});

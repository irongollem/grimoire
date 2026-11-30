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

import { useClassDefinitionLookup } from "./useClassDefinitionLookup";
import type { PartyMember } from "@/types/party.types";

beforeEach(() => {
  fake.reset();
  fake.seed("character_classes", [{
    id: "cc1", party_member_id: "m1", class_name: "Druid", subclass_name: "Land", levels: 3, sort_order: 0,
    class_definition_id: "sys-2024", class_definition_kind: "system", subclass_definition_id: "sub-2024",
  }]);
  fake.seed("system_classes", [{ id: "sys-2024", ruleset: "2024", class_name: "Druid", features: {} }]);
  fake.seed("custom_classes", []);
  fake.seed("custom_subclasses", [{ id: "sub-2024", ruleset: "2024", subclass_name: "Land", features: {} }]);
});

describe("useClassDefinitionLookup", () => {
  // Bug caught: definitions came from edition-filtered lists, so a class and subclass of another edition resolved to null.
  it("resolves the class and subclass of another edition than the table's", async () => {
    let out!: ReturnType<typeof useClassDefinitionLookup>;
    mount(defineComponent({ setup() { out = useClassDefinitionLookup(ref({ id: "m1" } as PartyMember)); return () => h("div"); } }), {
      global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
    });
    await vi.waitFor(() => expect(out.characterClasses.value?.length).toBe(1));
    const entry = out.characterClasses.value![0]!;
    await vi.waitFor(() => expect(out.classDefinitionFor(entry)?.id).toBe("sys-2024"));
    expect(out.subclassDefinitionFor(entry)?.id).toBe("sub-2024");
    await flushPromises();
  });
});

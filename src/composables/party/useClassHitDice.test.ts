// @vitest-environment jsdom
import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { useClassHitDice } from "./useClassHitDice";
import type { CharacterClass } from "@/types/multiclass.types";

beforeEach(() => {
  fake.reset();
  fake.seed("system_classes", [{ id: "sys-2024", ruleset: "2024", hit_die: 8, features: {} }]);
  fake.seed("custom_classes", []);
  fake.seed("custom_subclasses", []);
});

describe("useClassHitDice", () => {
  // Bug caught: the die was looked up in a list filtered by the table's edition, so a character of another edition had no hit die.
  it("gives the die of a class pinned to a definition of another edition than the table's", async () => {
    const row = { class_definition_id: "sys-2024", class_definition_kind: "system" } as CharacterClass;
    let out!: ReturnType<typeof useClassHitDice>;
    mount(defineComponent({ setup() { out = useClassHitDice([row]); return () => h("div"); } }), {
      global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
    });
    await vi.waitFor(() => expect(out.hitDieOf(row)).toBe(8));
    await flushPromises();
  });
});

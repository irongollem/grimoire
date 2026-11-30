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

import { useClassDefinitionsByIds } from "./useClassDefinitionsByIds";
import type { ClassRowRef } from "@/rules/features/classEngine";

const row = (over: Partial<ClassRowRef>): ClassRowRef => ({
  class_name: "Bard", subclass_name: null, levels: 5,
  class_definition_id: null, class_definition_kind: "system", subclass_definition_id: null, ...over,
});

beforeEach(() => {
  fake.reset();
  fake.seed("system_classes", [
    { id: "sys-bard", ruleset: "2014", features: { "1": ["f1"] } },
    // Another edition than any table's: a list read filtered by edition would never return it.
    { id: "sys-bard-2024", ruleset: "2024", features: { "1": ["f2024"] } },
  ]);
  fake.seed("custom_classes", [{ id: "cus-1", features: { "1": ["c1"] } }]);
  fake.seed("custom_subclasses", [{ id: "sub-1", features: { "3": ["s1"] } }]);
});

function setup<T>(use: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = use(); return () => h("div"); } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

const readTables = () => fake.calls.map((c) => c.target);

describe("useClassDefinitionsByIds", () => {
  // Bug caught: reading every definition (3 requests at boot) for a party that names at most one system class.
  it("requests nothing for no rows, and only system_classes for a party with no custom class or subclass", async () => {
    const none = setup(() => useClassDefinitionsByIds([]));
    await none.settled();
    expect(none.loaded.value).toBe(true);
    expect(readTables()).toEqual([]);

    const plain = setup(() => useClassDefinitionsByIds([row({ class_definition_id: "sys-bard" })]));
    await plain.settled();
    await flushPromises();
    expect(readTables()).toEqual(["system_classes"]);
    expect(plain.definitions.value.system.map((d) => d.id)).toEqual(["sys-bard"]);
  });

  // Bug caught: an edition filter dropped a character's definition of another edition, silently losing its features.
  it("resolves a definition of another edition and the custom class and subclass the rows name", async () => {
    const defs = setup(() =>
      useClassDefinitionsByIds([
        row({ class_definition_id: "sys-bard-2024" }),
        row({ class_name: "Mine", class_definition_kind: "custom", class_definition_id: "cus-1", subclass_definition_id: "sub-1" }),
      ]),
    );
    await defs.settled();
    await flushPromises();
    expect(defs.definitions.value.system.map((d) => d.id)).toEqual(["sys-bard-2024"]);
    expect(defs.definitions.value.custom.map((d) => d.id)).toEqual(["cus-1"]);
    expect(defs.definitions.value.subclasses.map((d) => d.id)).toEqual(["sub-1"]);
  });

  // Bug caught: `loaded` stayed true on the previous, smaller id set, so a roll was scored before the new class's rows came in.
  it("is not loaded while a grown id set is loading", async () => {
    const rows = ref<ClassRowRef[]>([row({ class_definition_id: "sys-bard" })]);
    const defs = setup(() => useClassDefinitionsByIds(rows));
    await defs.settled();
    await flushPromises();
    expect(defs.loaded.value).toBe(true);

    rows.value = [...rows.value, row({ class_name: "Mine", class_definition_kind: "custom", class_definition_id: "cus-1" })];
    await Promise.resolve();
    expect(defs.loaded.value).toBe(false);
    await defs.settled();
    await flushPromises();
    expect(defs.loaded.value).toBe(true);
    expect(defs.definitions.value.custom.map((d) => d.id)).toEqual(["cus-1"]);
  });
});

describe("useClassDefinitionsByIds pending state", () => {
  // Bug caught: a query disabled for want of ids reads as pending (TanStack's isPending is true while disabled), so a classless sheet never finishes loading.
  it("is not pending with no ids, pending while ids load, and not pending once they are in", async () => {
    const rows = ref<ClassRowRef[]>([]);
    const defs = setup(() => useClassDefinitionsByIds(rows));
    expect(defs.isPending.value).toBe(false);
    rows.value = [row({ class_definition_id: "sys-bard" })];
    await Promise.resolve();
    expect(defs.isPending.value).toBe(true);
    await defs.settled();
    await flushPromises();
    expect(defs.isPending.value).toBe(false);
    expect(defs.error.value).toBeNull();
  });

  // Bug caught: class rows still on their way read as a classless character, so a caller judged it loaded with nothing.
  it("is not loaded while the rows themselves have not loaded", async () => {
    const rows = ref<ClassRowRef[] | undefined>(undefined);
    const defs = setup(() => useClassDefinitionsByIds(rows));
    expect(defs.loaded.value).toBe(false);
    rows.value = [];
    await flushPromises();
    expect(defs.loaded.value).toBe(true);
  });
});

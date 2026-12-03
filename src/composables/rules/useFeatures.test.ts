import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: { value: "2024" } }) }));

import { useAllFeatures, useAllFeats, useFeaturesByIds, useOptionSetRows } from "./useFeatures";

const row = (id: string, kind: string, name = id) => ({ id, name, kind, ruleset: "2024", user_id: null, mechanics: {} });

async function read<T>(use: () => { data: { value: T | undefined } }): Promise<T | undefined> {
  let out!: { data: { value: T | undefined } };
  mount(defineComponent({ setup() { out = use(); return () => h("div"); } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  await flushPromises();
  return out.data.value;
}

beforeEach(() => {
  fake.reset();
  fake.seed("class_features", [
    row("feature", "feature", "Rage"),
    row("feat", "feat", "Lucky"),
    row("trait", "species_trait", "Lucky"),
    row("background", "background_feature", "Shelter of the Faithful"),
  ]);
});

describe("dedicated feature rows stay out of the free pickers (#1292 PR 7)", () => {
  // Bug caught: a species' trait (kind species_trait) appearing among the features a class editor or the Abilities list
  // picks freely, or among the feats, because the picker read the whole table.
  it("the list of features to pick freely holds features and feats, never a species trait or a background's feature", async () => {
    const ids = ((await read(() => useAllFeatures())) ?? []).map((f) => f.id).sort();
    expect(ids).toEqual(["feat", "feature"]);
  });

  it("the feat picker holds feats only, even beside a species trait of the same name", async () => {
    const ids = ((await read(() => useAllFeats())) ?? []).map((f) => f.id);
    expect(ids).toEqual(["feat"]);
  });

  it("a species still reads its own trait rows by id", async () => {
    const ids = ((await read(() => useFeaturesByIds({ value: ["trait"] } as never))) ?? []).map((f) => f.id);
    expect(ids).toEqual(["trait"]);
  });
});

describe("useOptionSetRows (#1296 wave 3)", () => {
  const infusion = (id: string, set: string, min_level: number, user_id: string | null = null) => ({
    ...row(id, "feature", id), ruleset: "2014", user_id, mechanics: { option_of: { set, min_level } },
  });

  // Bug: reading every feature as an option (no set filter), so Rage appears among infusions, or a row of another
  // set leaks in; and a row's min_level lost on the way to the picker.
  it("returns only rows of the asked set, each with its own min_level, DM homebrew included", async () => {
    fake.seed("class_features", [
      infusion("homunculus", "artificer_infusion", 6),
      infusion("homebrew", "artificer_infusion", 2, "u1"),
      infusion("other", "metamagic", 3),
    ]);
    const rows = (await read(() => useOptionSetRows("artificer_infusion"))) ?? [];
    expect(rows.map((r) => [r.feature.id, r.min_level])).toEqual([["homebrew", 2], ["homunculus", 6]]);
  });
});

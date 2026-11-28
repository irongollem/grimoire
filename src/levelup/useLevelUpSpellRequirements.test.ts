// @vitest-environment happy-dom
import { defineComponent, h, ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import {
  spellRequirementArgsFor,
  useLevelUpSpellRequirements,
  type LevelUpRequirementInput,
  type LevelUpSpellRequirementArgs,
} from "./useLevelUpSpellRequirements";

const ARGS: LevelUpSpellRequirementArgs = {
  memberId: "m1", className: "Cleric", newClassLevel: 4,
  definitionKind: "system", definitionId: "def1", subclassDefinitionId: "sub1",
};

function run(args: LevelUpSpellRequirementArgs | (() => LevelUpSpellRequirementArgs)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let out!: ReturnType<typeof useLevelUpSpellRequirements>;
  mount(
    defineComponent({
      setup() {
        out = useLevelUpSpellRequirements(args);
        return () => h("div");
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } },
  );
  return { out, client };
}

beforeEach(() => fake.reset());

describe("useLevelUpSpellRequirements", () => {
  it("sends exactly the six arguments and returns the server's counts", async () => {
    fake.onRpc("level_up_spell_requirements", () => [{ spell_count: 2, cantrip_count: 1 }]);
    const { out } = run(ARGS);
    await flushPromises();
    expect(fake.calls.filter((c) => c.target === "level_up_spell_requirements").map((c) => c.payload)).toEqual([{
      p_member_id: "m1", p_class_name: "Cleric", p_new_class_level: 4,
      p_definition_kind: "system", p_definition_id: "def1", p_subclass_definition_id: "sub1",
    }]);
    expect(out.spellCount.value).toBe(2);
    expect(out.cantripCount.value).toBe(1);
    expect(out.isReady.value).toBe(true);
  });

  it("surfaces a failed read and is never ready (a failure is not 'no picks')", async () => {
    fake.failNext("level_up_spell_requirements", { message: "Not authorized", code: "42501" });
    const { out } = run(ARGS);
    await flushPromises();
    expect(out.error.value).toBeInstanceOf(Error);
    expect(out.isReady.value).toBe(false);
  });

  it("asks nothing without a member, class or level", async () => {
    fake.onRpc("level_up_spell_requirements", () => [{ spell_count: 0, cantrip_count: 0 }]);
    const { out } = run({ ...ARGS, memberId: null });
    run({ ...ARGS, className: null });
    run({ ...ARGS, newClassLevel: null });
    await flushPromises();
    expect(fake.calls).toHaveLength(0);
    expect(out.isReady.value).toBe(false);
  });

  it("is not ready while the answer is in flight", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    fake.onRpc("level_up_spell_requirements", async () => {
      await gate;
      return [{ spell_count: 0, cantrip_count: 1 }];
    });
    const { out } = run(ARGS);
    await flushPromises();
    expect(out.isReady.value).toBe(false);
    release();
    await flushPromises();
    expect(out.isReady.value).toBe(true);
  });

  it("re-asks when an argument changes", async () => {
    fake.onRpc("level_up_spell_requirements", (a) => [{ spell_count: 0, cantrip_count: Number(a.p_new_class_level) }]);
    const level = ref(3);
    const { out } = run(() => ({ ...ARGS, newClassLevel: level.value }));
    await flushPromises();
    expect(out.cantripCount.value).toBe(3);
    level.value = 4;
    await flushPromises();
    expect(out.cantripCount.value).toBe(4);
  });
});

describe("spellRequirementArgsFor", () => {
  const base: LevelUpRequirementInput = {
    memberId: "m1", isAddingNewClass: false, className: "Cleric", levelInChosenClass: 4,
    newClass: null,
    existingRow: { class_definition_kind: "custom", class_definition_id: "row-def", subclass_definition_id: "held-sub" },
    subclassBeingChosen: false, chosenSubclassDefinitionId: "",
  };

  it("an existing row passes its own levels after the bump, its definition and its held subclass", () => {
    expect(spellRequirementArgsFor(base)).toEqual({
      memberId: "m1", className: "Cleric", newClassLevel: 4,
      definitionKind: "custom", definitionId: "row-def", subclassDefinitionId: "held-sub",
    });
  });

  it("a subclass chosen at this level replaces the held one", () => {
    const args = spellRequirementArgsFor({ ...base, subclassBeingChosen: true, chosenSubclassDefinitionId: "new-sub" });
    expect(args.subclassDefinitionId).toBe("new-sub");
  });

  it("a stale subclass pick that is not being sent does not override the held one", () => {
    const args = spellRequirementArgsFor({ ...base, subclassBeingChosen: false, chosenSubclassDefinitionId: "stale" });
    expect(args.subclassDefinitionId).toBe("held-sub");
  });

  it("a class being added uses the new definition and no subclass", () => {
    const args = spellRequirementArgsFor({
      ...base, isAddingNewClass: true, levelInChosenClass: 1, existingRow: null,
      newClass: { kind: "system", id: "new-def" },
    });
    expect(args).toMatchObject({ newClassLevel: 1, definitionKind: "system", definitionId: "new-def", subclassDefinitionId: null });
  });

  it("names no class until one is picked", () => {
    const args = spellRequirementArgsFor({ ...base, className: "", existingRow: null });
    expect(args).toMatchObject({ className: null, newClassLevel: null });
  });
});

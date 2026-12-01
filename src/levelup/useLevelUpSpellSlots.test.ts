// @vitest-environment happy-dom
import { defineComponent, h, computed, ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { useLevelUpSpellSlots } from "./useLevelUpSpellSlots";

beforeEach(() => fake.reset());

// A 2014 Cleric whose CACHED class table has no cantrip gain at 4 (the stale copy of the reported bug).
const STALE_CLERIC = { cantrips_known: [3, 3, 3, 3], spells_known: null, caster_type: "prepared" as const, spell_slots: null };

function run() {
  let out!: ReturnType<typeof useLevelUpSpellSlots>;
  mount(
    defineComponent({
      setup() {
        out = useLevelUpSpellSlots({
          customClass: computed(() => null),
          systemClass: computed(() => STALE_CLERIC),
          levelInChosenClass: computed(() => 4),
          newClassName: ref("Cleric"),
          chosenExistingEntry: computed(() => null),
          ruleset: computed(() => "2014" as const),
          chosenSubclass: computed(() => null),
          requirementArgs: computed(() => ({
            memberId: "m1", className: "Cleric", newClassLevel: 4,
            definitionKind: "system" as const, definitionId: "def1", subclassDefinitionId: null,
          })),
        });
        return () => h("div");
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] } },
  );
  return out;
}

describe("useLevelUpSpellSlots pick counts", () => {
  it("takes the cantrips owed from the server when the cached class table says none (#1287)", async () => {
    fake.onRpc("level_up_spell_requirements", () => [{ spell_count: 0, cantrip_count: 1 }]);
    const out = run();
    await flushPromises();
    expect(out.cantripsKnownGain.value).toBe(1);
    expect(out.spellsKnownGain.value).toBe(0);
    expect(out.requirementsReady.value).toBe(true);
  });

  it("is not ready until the server has answered, so 'not loaded' is never read as 'no picks'", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    fake.onRpc("level_up_spell_requirements", async () => {
      await gate;
      return [{ spell_count: 1, cantrip_count: 1 }];
    });
    const out = run();
    await flushPromises();
    expect(out.requirementsReady.value).toBe(false);
    release();
    await flushPromises();
    expect(out.requirementsReady.value).toBe(true);
  });

  it("reports a failed read and stays not ready", async () => {
    fake.failNext("level_up_spell_requirements", { message: "Not authorized", code: "42501" });
    const out = run();
    await flushPromises();
    expect(out.requirementsError.value).toBe("Not authorized");
    expect(out.requirementsReady.value).toBe(false);
  });
});

describe("useLevelUpSpellSlots slot summary", () => {
  const slot = (pool: "spellcasting" | "pact", level: number, max: number) => ({
    level, max, used: 0, pool, recovery: pool === "pact" ? "short" : "long",
  });

  // Bug caught: the summary compared slots by level alone, so a new pact slot at a level where the character already had a
  // spellcasting slot read as no gain at all.
  it("words a pact slot gained beside a spellcasting slot of the same level", async () => {
    fake.onRpc("level_up_spell_requirements", () => [{ spell_count: 0, cantrip_count: 0 }]);
    fake.onRpc("level_up_spell_slots", () => ({
      before: [slot("spellcasting", 2, 3)],
      after: [slot("spellcasting", 2, 3), slot("pact", 2, 1)],
    }));
    const out = run();
    await flushPromises();
    expect(out.newSpellSlotSummary.value).toBe("Spell slots: 1× pact level-2");
  });

  it("words growth of a slot the character already had", async () => {
    fake.onRpc("level_up_spell_requirements", () => [{ spell_count: 0, cantrip_count: 0 }]);
    fake.onRpc("level_up_spell_slots", () => ({ before: [slot("spellcasting", 1, 3)], after: [slot("spellcasting", 1, 4), slot("spellcasting", 2, 2)] }));
    const out = run();
    await flushPromises();
    expect(out.newSpellSlotSummary.value).toBe("Spell slots: +1 level-1, 2× level-2");
  });

  // Bug caught: a slot read that failed would have blocked Confirm, though the summary is only information.
  it("reports a failed slot read without taking the picks away or blocking Confirm", async () => {
    fake.onRpc("level_up_spell_requirements", () => [{ spell_count: 0, cantrip_count: 0 }]);
    fake.failNext("level_up_spell_slots", { message: "Not authorized", code: "42501" });
    const out = run();
    await flushPromises();
    expect(out.slotChangeError.value).toBe("Not authorized");
    expect(out.newSpellSlotSummary.value).toBeNull();
    expect(out.requirementsReady.value).toBe(true);
  });

  // Bug caught: a prerequisite "can cast a spell" read false for a character whose chosen class table holds no slots (STALE_CLERIC has none) but whose other classes do.
  it("counts the character as able to cast through another class", async () => {
    fake.onRpc("level_up_spell_requirements", () => [{ spell_count: 0, cantrip_count: 0 }]);
    fake.onRpc("level_up_spell_slots", () => ({ before: [slot("spellcasting", 1, 2)], after: [slot("spellcasting", 1, 2)] }));
    const out = run();
    await flushPromises();
    expect(out.canCastSpells.value).toBe(true);
  });
});

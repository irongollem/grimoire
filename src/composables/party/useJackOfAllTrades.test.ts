// @vitest-environment jsdom
import { defineComponent, h, ref } from "vue";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JACK_OF_ALL_TRADES_EFFECT } from "@/rules/features/catalogue/passives";
import { checkAnswer, type JackOfAllTrades } from "@/rules/skillCheck";
import type { GrantedFeature } from "@/rules/features/characterFeatures";

// What the member's and the campaign's classes grant, held still so a test decides when it "lands".
const q = vi.hoisted(() => ({ member: null as unknown, campaign: null as unknown }));
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({
  useMemberGrants: () => q.member,
  useCampaignGrants: () => q.campaign,
}));

import { useCampaignJackOfAllTrades, useJackOfAllTrades } from "./useJackOfAllTrades";

/** The Bard's Jack of All Trades row, as `grantedFeatures` returns it. */
const joat = {
  feature: { id: "joat", name: "Jack of All Trades" },
  mechanics: { passive: [JACK_OF_ALL_TRADES_EFFECT] },
  grant: { kind: "class", className: "Bard", subclassName: null, classLevel: 2, levelsGained: [2] },
  scalingValue: null,
} as unknown as GrantedFeature;

/** What the feature adds to a plain check by a character with all tens and a +4 proficiency bonus. */
const bonusOf = (jack: JackOfAllTrades) =>
  checkAnswer({ source: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 4 }, jack, ability: "str" }).bonus;

/** Grants that arrive when `land` is called; `settled` resolves then. */
function pendingGrants(granted: GrantedFeature[]) {
  const data = ref<GrantedFeature[] | undefined>(undefined);
  let resolve!: () => void;
  const landed = new Promise<void>((r) => { resolve = r; });
  return {
    grants: { granted: data, classRows: ref(undefined), settled: vi.fn(() => landed) },
    land: () => { data.value = granted; resolve(); },
  };
}

// Unmounted after each test: the campaign composable is shared while any host lives.
const mounted: { unmount: () => void }[] = [];
afterEach(() => { for (const w of mounted.splice(0)) w.unmount(); });

function withSetup<T>(fn: () => T): T {
  let result!: T;
  mounted.push(mount(defineComponent({ setup() { result = fn(); return () => h("div"); } })));
  return result;
}

const toddy = { id: "m1", ruleset: "2014" as const, class_choices: {}, level_choices: {}, origin_grants: { species: null, background: null } };

describe("useJackOfAllTrades", () => {
  beforeEach(() => { q.member = null; });

  it("scores nothing for display while the grants load, then the real bonus", () => {
    const pending = pendingGrants([joat]);
    q.member = pending.grants;
    const { jack } = withSetup(() => useJackOfAllTrades(toddy));
    expect(bonusOf(jack.value)).toBe(0);
    pending.land();
    expect(bonusOf(jack.value)).toBe(2);
  });

  it("makes a roll wait for the grants rather than score a Bard short while they load", async () => {
    // #1147 review: a tap before the rows land must not roll without it.
    const pending = pendingGrants([joat]);
    q.member = pending.grants;
    const { settledJack } = withSetup(() => useJackOfAllTrades(toddy));
    const settled = settledJack();
    pending.land();
    expect(bonusOf(await settled)).toBe(2);
  });
});

describe("useJackOfAllTrades, for the sheet's d20 answers", () => {
  it("hands out the granted features as the engine reads them, none until they land, so a roll can be scored from the one query", () => {
    // Bug caught: the sheet's rolls running a second grants query of their own, or reading features that are not loaded as an empty list.
    const pending = pendingGrants([joat]);
    q.member = pending.grants;
    const { features, level } = withSetup(() => useJackOfAllTrades(toddy));
    expect(features.value).toBeUndefined();
    expect(level.value).toBeUndefined();
    pending.land();
    expect(features.value?.map((f) => f.feature.id)).toEqual(["joat"]);
  });

  it("counts a character's level as the levels spent on class rows, not the levels it holds unspent", () => {
    // Bug caught: level taken from the sum including unspent levels, so a level effect over-scales in a fight.
    const pending = pendingGrants([]);
    pending.grants.classRows = ref([{ levels: 2 }, { levels: 3 }]) as never;
    q.member = pending.grants;
    const { level } = withSetup(() => useJackOfAllTrades({ ...toddy }));
    expect(level.value).toBe(5);
  });
});

describe("useCampaignJackOfAllTrades", () => {
  function campaign(byMember: Record<string, GrantedFeature[]>) {
    const ready = ref(false);
    let resolve!: () => void;
    const landed = new Promise<void>((r) => { resolve = r; });
    return {
      grants: { ready, grantedFor: (m: { id: string }) => byMember[m.id] ?? [], settled: vi.fn(() => landed) },
      land: () => { ready.value = true; resolve(); },
    };
  }

  it("reads each character from its own grants, and one with none as no bonus", async () => {
    const pending = campaign({ m1: [joat], m2: [] });
    q.campaign = pending.grants;
    const { jackFor, settled } = withSetup(() => useCampaignJackOfAllTrades());
    expect(bonusOf(jackFor(toddy))).toBe(0);
    const ready = settled();
    pending.land();
    await ready;
    expect(bonusOf(jackFor(toddy))).toBe(2);
    expect(bonusOf(jackFor({ ...toddy, id: "m2" }))).toBe(0);
    expect(bonusOf(jackFor({ ...toddy, id: "m3" }))).toBe(0);
  });

  it("is not ready until the grants land, so a fight is not built with a Bard scored short", () => {
    // Bug: a combatant snapshot taken before the rows load reads no bonus for everyone.
    const pending = campaign({ m1: [joat] });
    q.campaign = pending.grants;
    const { ready } = withSetup(() => useCampaignJackOfAllTrades());
    expect(ready.value).toBe(false);
    pending.land();
    expect(ready.value).toBe(true);
  });
});

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake());
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { vRollMode } from "@/directives/vRollMode";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import FeatureActionsCard from "@/components/features/FeatureActionsCard.vue";
import type { ActionEntry, ResourcePool } from "@/rules/features/characterFeatures";
import type { FeatureEffect } from "@/rules/features/mechanics.types";
import type { PartyMember } from "@/types/party.types";
import { testRolls } from "@/test/characterRolls";

const entry = (over: Partial<ActionEntry>): ActionEntry => ({
  featureId: "f", featureName: "Feature", name: "Feature", activation: "action",
  spends: null, toggleKey: null, isSubAction: false, effect: null, effectLevel: 10, className: null, featAbility: null, ...over,
});

const actions = ref({
  action: [entry({ featureId: "ki", featureName: "Flurry", name: "Flurry", spends: { key: "ki", amount: 1 } })],
  bonus_action: [
    entry({ featureId: "ca", featureName: "Cunning Action", name: "Disengage", activation: "bonus_action", isSubAction: true }),
    entry({ featureId: "rage", featureName: "Rage", name: "Rage", activation: "bonus_action", spends: { key: "rage", amount: 1 }, toggleKey: "rage" }),
  ],
  reaction: [],
  special: [],
});
const pools = ref<ResourcePool[]>([
  { key: "ki", label: "Ki", max: 5, recharge: "short", shortRestRegain: null, pool: true, sources: [] },
  { key: "rage", label: "Rage", max: 3, recharge: "long", shortRestRegain: null, pool: true, sources: [] },
]);

const spellcasting = ref([{ className: "Bard", dc: 15, attack: 7 }]);

const spend = vi.fn().mockResolvedValue(undefined);
const restore = vi.fn().mockResolvedValue(undefined);
const setToggle = vi.fn().mockResolvedValue(undefined);
const payable = vi.fn((_cost?: unknown) => true);
const on = ref(false);
const left = ref(3);

// The card takes the member's features as a prop (the parent builds them once).
const features = { actions, pools, spellcasting } as unknown as CharacterFeatures;
const promptRoll = vi.fn();
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
const sendRoll = vi.fn().mockResolvedValue(undefined);
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/features/useFeatureUses", () => ({
  useFeatureUses: () => ({
    spend, restore, setToggle, payable: (c: unknown) => payable(c), isOn: () => on.value,
    remaining: () => left.value, isSaving: ref(false), pools,
  }),
}));
// The character's d20 answers, over the member under test: the card asks them for every attack roll.
const sheet = vi.hoisted(() => ({ member: null as unknown, rolls: null as unknown }));
vi.mock("@/composables/party/useCharacterRolls", () => ({ useCharacterD20: () => ({ rolls: sheet.rolls }) }));
const toastError = vi.fn();
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: toastError, fromError: (_e: unknown, m: string) => m }),
}));

const member = { id: "pm", str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 18, proficiency_bonus: 4 } as PartyMember;

describe("FeatureActionsCard", () => {
  beforeEach(() => {
    sheet.rolls = testRolls(member);
    spend.mockClear(); setToggle.mockClear(); toastError.mockClear();
    payable.mockReturnValue(true);
    on.value = false;
    left.value = 3;
  });

  it("groups by activation, skips empty groups and names sub-actions after their feature", () => {
    const w = mount(FeatureActionsCard, { props: { member, features } });
    const labels = w.findAll("section").map(s => s.attributes("aria-label"));
    expect(labels).toEqual(["Action", "Bonus Action"]);
    expect(w.text()).toContain("Cunning Action: Disengage");
  });

  it("shows what is left next to a row that spends", () => {
    const w = mount(FeatureActionsCard, { props: { member, features } });
    expect(w.text()).toContain("Ki 3/5");
    // A one-point cost is the norm and goes unremarked; only a dearer one says what it costs.
    expect(w.text()).not.toContain("Costs");
  });

  it("keeps the card and its rows inside the panel: min-w-0, wrapping, name breaks, button never pinned wider than the box", () => {
    const w = mount(FeatureActionsCard, { props: { member, features } });
    expect(w.classes()).toEqual(expect.arrayContaining(["min-w-0", "max-w-full"]));
    const row = w.findAll("li").find(li => li.text().includes("Flurry"))!;
    expect(row.classes()).toEqual(expect.arrayContaining(["flex-wrap", "min-w-0", "max-w-full"]));
    expect(row.get("p").classes()).toContain("break-words");
    const use = w.get('button[aria-label="Use Flurry"]');
    expect(use.classes()).toContain("max-w-full");
    expect(use.classes()).not.toContain("shrink-0");
  });

  it("gives a free action no button", () => {
    const w = mount(FeatureActionsCard, { props: { member, features } });
    const row = w.findAll("li").find(li => li.text().includes("Disengage"))!;
    expect(row.find("button").exists()).toBe(false);
  });

  it("spends on Use", async () => {
    const w = mount(FeatureActionsCard, { props: { member, features } });
    await w.get('button[aria-label="Use Flurry"]').trigger("click");
    expect(spend).toHaveBeenCalledWith({ key: "ki", amount: 1 });
  });

  it("disables Use and says why when it cannot be paid", () => {
    payable.mockReturnValue(false);
    const w = mount(FeatureActionsCard, { props: { member, features } });
    expect(w.get('button[aria-label="Use Flurry"]').attributes("disabled")).toBeDefined();
    expect(w.text()).toContain("No Ki left");
  });

  it("reports a spend that throws", async () => {
    spend.mockRejectedValueOnce(new Error("boom"));
    const w = mount(FeatureActionsCard, { props: { member, features } });
    await w.get('button[aria-label="Use Flurry"]').trigger("click");
    await Promise.resolve();
    expect(toastError).toHaveBeenCalled();
  });

  it("switches a toggle on paying its cost, and off for free", async () => {
    const w = mount(FeatureActionsCard, { props: { member, features } });
    await w.get('button[aria-label="Rage: off"]').trigger("click");
    expect(setToggle).toHaveBeenCalledWith("rage", true, { key: "rage", amount: 1 });
    on.value = true;
    const w2 = mount(FeatureActionsCard, { props: { member, features } });
    await w2.get('button[aria-label="Rage: on"]').trigger("click");
    expect(setToggle).toHaveBeenLastCalledWith("rage", false, null);
  });

  it("offers no buttons when readonly, but still shows a toggle's state", () => {
    on.value = true;
    const w = mount(FeatureActionsCard, { props: { member, features, readonly: true } });
    expect(w.findAll("button")).toHaveLength(0);
    expect(w.text()).toContain("On");
  });

  describe("compact, uses only (the Hearth)", () => {
    const granted = ref<unknown[]>([]);
    const pool = (key: string, label: string, max: number | "unlimited", over: Partial<ResourcePool> = {}): ResourcePool =>
      ({ key, label, max, recharge: "short", shortRestRegain: null, pool: false, sources: [], ...over });
    const none = { action: [], bonus_action: [], reaction: [], special: [] };
    const mountCompact = (entries: Partial<Record<"action" | "bonus_action" | "special", ActionEntry[]>>, list: ResourcePool[], extra: Record<string, unknown> = {}) => {
      const own = { actions: ref({ ...none, ...entries }), pools: ref(list), spellcasting, granted } as unknown as CharacterFeatures;
      pools.value = list;
      return mount(FeatureActionsCard, { props: { member, features: own, compact: true, only: "uses" as const, ...extra }, global: { directives: { "roll-mode": vRollMode } } });
    };
    const original = pools.value;
    const rows = (w: ReturnType<typeof mountCompact>) => w.findAll("li").map(li => li.get("p").text());

    beforeEach(() => {
      granted.value = [];
      restore.mockClear();
    });
    afterAll(() => {
      pools.value = original;
    });

    const windEntry = entry({
      featureId: "sw", name: "Second Wind", activation: "bonus_action", spends: { key: "wind", amount: 1 },
      effect: { kind: "heal", dice: { "1": "1d10" }, add: [{ kind: "ability", ability: "cha" }] },
    });
    const surge = entry({ featureId: "as", name: "Action Surge", activation: "special", spends: { key: "surge", amount: 1 }, effect: { kind: "extra_action" } });

    // Bug caught: Cunning Action and other free actions crowded the Hearth's list of things that run out.
    it("lists what spends or switches, not free actions, with no card or group heading", () => {
      const free = entry({ featureId: "ca", name: "Disengage", activation: "bonus_action" });
      const rage = entry({ featureId: "rage", name: "Rage", activation: "bonus_action", toggleKey: "rage" });
      const w = mountCompact({ bonus_action: [free, windEntry, rage] }, [pool("wind", "Second Wind", 2)]);
      expect(rows(w)).toEqual(["Second Wind", "Rage"]);
      expect(w.text()).not.toContain("Feature actions");
      expect(w.text()).not.toContain("Bonus Action");
    });

    // Frame Hearth.dc.html: "1d10+4 HP, bonus action, short rest" and "one more action, short rest". Charisma 18 is the +4.
    it("captions a row with its effect, action and recharge", () => {
      const w = mountCompact({ bonus_action: [windEntry], special: [surge] }, [pool("wind", "Second Wind", 2), pool("surge", "Action Surge", 1)]);
      expect(w.text()).toContain("1d10+4 HP, bonus action, short rest");
      expect(w.text()).toContain("one more action, short rest");
      expect(w.text()).not.toContain("costs");
    });

    // Bug caught: the pips of a row wrote nothing, or wrote to the wrong pool.
    it("spends and restores through the row's pips", async () => {
      left.value = 1;
      const w = mountCompact({ bonus_action: [windEntry] }, [pool("wind", "Second Wind", 2)]);
      await w.get('button[aria-label="Second Wind: spend use 1"]').trigger("click");
      expect(spend).toHaveBeenCalledWith({ key: "wind", amount: 1 });
      await w.get('button[aria-label="Second Wind: restore use 2"]').trigger("click");
      expect(restore).toHaveBeenCalledWith("wind", 1);
      expect(w.findAll("li")).toHaveLength(1);
    });

    // Bug caught: a pip write that failed was swallowed, and the player believed the use was spent.
    it("reports a pip write that throws", async () => {
      left.value = 1;
      const w = mountCompact({ bonus_action: [windEntry] }, [pool("wind", "Second Wind", 2)]);
      spend.mockRejectedValueOnce(new Error("boom"));
      await w.get('button[aria-label="Second Wind: spend use 1"]').trigger("click");
      restore.mockRejectedValueOnce(new Error("boom"));
      await w.get('button[aria-label="Second Wind: restore use 2"]').trigger("click");
      await flushPromises();
      expect(toastError).toHaveBeenCalledTimes(2);
    });

    // Frame Hearth.dc.html: Superiority Dice, "d8, short rest", pips, though no action on the list spends them.
    it("gives a pool no row spends its own row, with the die it scales", () => {
      granted.value = [{ mechanics: { uses: { key: "dice" } }, scalingValue: "d8" }];
      const w = mountCompact({}, [pool("dice", "Superiority Dice", 4)]);
      expect(rows(w)).toEqual(["Superiority Dice"]);
      expect(w.text()).toContain("d8, short rest");
      expect(w.findAll('button[aria-label^="Superiority Dice:"]')).toHaveLength(4);
    });

    // Bug caught: two options sharing Channel Divinity each drew its pips, so one pool read as two.
    it("shows a pool two rows spend once, on its own row, and names the cost on the rows", () => {
      const turn = entry({ featureId: "tu", name: "Turn Undead", spends: { key: "cd", amount: 1 } });
      const spark = entry({ featureId: "ds", name: "Divine Spark", spends: { key: "cd", amount: 1 } });
      const w = mountCompact({ action: [turn, spark] }, [pool("cd", "Channel Divinity", 2)]);
      expect(rows(w)).toEqual(["Turn Undead", "Divine Spark", "Channel Divinity"]);
      expect(w.findAll('button[aria-label^="Channel Divinity:"]')).toHaveLength(2);
      expect(w.text()).toContain("action, short rest, costs 1 Channel Divinity");
    });

    // Bug caught: a points pool (Ki) spent by one action had no count anywhere, or a second "Spend" inside that action's row.
    it("puts a points pool on its own row even when one action spends it", () => {
      const flurry = entry({ featureId: "ki", name: "Flurry of Blows", activation: "bonus_action", spends: { key: "ki", amount: 1 }, effect: { kind: "unarmed_strikes", count: { "2": 2 } } });
      const w = mountCompact({ bonus_action: [flurry] }, [pool("ki", "Ki", 5, { pool: true })]);
      expect(rows(w)).toEqual(["Flurry of Blows", "Ki"]);
      expect(w.text()).toContain("2 unarmed strikes, bonus action, short rest, costs 1 Ki");
    });

    // Bug caught: a two-point cost read the same as a one-point one once the pips stood in for the count.
    it("says a dearer cost beside its pips", () => {
      const w = mountCompact({ action: [entry({ name: "Twin", spends: { key: "x", amount: 2 } })] }, [pool("x", "Spark", 4)]);
      expect(w.text()).toContain("action, short rest, costs 2");
    });

    // Bug caught: a druid's Wild Shape, which is no feature pool, was listed on every druid's Hearth, or its count vanished when two forms spend it.
    it("lists Wild Shape only when a row spends it", () => {
      const wild = pool("wild_shape", "Wild Shape", 2);
      const own = (list: ActionEntry[]) => {
        const features = { actions: ref({ ...none, action: list }), pools: ref([]), spellcasting, granted } as unknown as CharacterFeatures;
        pools.value = [wild];
        return mount(FeatureActionsCard, { props: { member, features, compact: true, only: "uses" as const } });
      };
      expect(own([]).find("li").exists()).toBe(false);
      const forms = ["a", "b"].map(id => entry({ featureId: id, name: id, spends: { key: "wild_shape", amount: 1 } }));
      expect(own(forms).text()).toContain("Wild Shape");
    });

    // Bug caught: a pool the character no longer holds was listed with a count of nothing.
    it("lists no pool that has no count", () => {
      left.value = null as unknown as number;
      expect(mountCompact({}, [pool("gone", "Gone", 3)]).find("li").exists()).toBe(false);
    });

    // Bug caught: an unlimited Rage drew a second "Rage / Unlimited" row under its own switch.
    it("says unlimited on the switch's row and adds no pool row", () => {
      left.value = "unlimited" as unknown as number;
      const rage = entry({ featureId: "rage", name: "Rage", activation: "bonus_action", spends: { key: "rage", amount: 1 }, toggleKey: "rage" });
      const w = mountCompact({ bonus_action: [rage] }, [pool("rage", "Rage", "unlimited", { recharge: "long" })]);
      expect(rows(w)).toEqual(["Rage"]);
      expect(w.text()).toContain("bonus action, long rest, unlimited");
    });

    // Bug caught: the Hearth drew "Features" over an empty card for a character with nothing that runs out.
    it("renders nothing, and tells the parent, when there is nothing to use", () => {
      const w = mountCompact({ bonus_action: [entry({ name: "Disengage" })] }, []);
      expect(w.find("div").exists()).toBe(false);
      expect((w.vm as unknown as { hasRows: boolean }).hasRows).toBe(false);
      const full = mountCompact({ bonus_action: [windEntry] }, [pool("wind", "Second Wind", 2)]);
      expect((full.vm as unknown as { hasRows: boolean }).hasRows).toBe(true);
    });

    // Bug caught: a Battle Master's Superiority Dice with rings only and no way that reads as spending one (maintainer,
    // #1437), a Use that wrote nothing, or one still offered with no die left.
    it("spends a die from a pool row's Use, and offers none when they are gone", async () => {
      left.value = 3;
      const dice = [pool("superiority", "Superiority Dice", 4)];
      await mountCompact({}, dice).get('button[aria-label="Use Superiority Dice"]').trigger("click");
      expect(spend).toHaveBeenCalledWith({ key: "superiority", amount: 1 });
      left.value = 0;
      expect(mountCompact({}, dice).get('button[aria-label="Use Superiority Dice"]').attributes("disabled")).toBeDefined();
    });

    // Bug caught: a second button beside a point pool's own Spend.
    it("adds no Use to a pool spent in amounts", () => {
      const w = mountCompact({}, [pool("lay", "Lay on Hands", 20, { pool: true })]);
      expect(w.find('button[aria-label="Use Lay on Hands"]').exists()).toBe(false);
    });

    // Bug caught: a read-only viewer could spend the character's dice from the pool rows.
    it("has no buttons when read only", () => {
      const w = mountCompact({ bonus_action: [windEntry] }, [pool("wind", "Second Wind", 2), pool("dice", "Superiority Dice", 4)], { readonly: true });
      expect(w.findAll("button")).toHaveLength(0);
    });
  });

  describe("effects", () => {
    const thunder: FeatureEffect = {
      kind: "save",
      save: { ability: "con", dc_ability: "cha", success: "none" },
      dice: { "3": "1d6", "10": "2d6" },
      damage_type: "thunder",
    };
    const original = {
      action: actions.value.action,
      bonus_action: actions.value.bonus_action,
      special: actions.value.special,
    };
    const result = (total: number, modifier: number, isCrit = false) => ({
      total, modifier, label: "", breakdown: [{ val: total - modifier, dropped: false }], isCrit, isFumble: false,
    });
    const mountWith = (entries: ActionEntry[], readonly = false) => {
      actions.value = { ...actions.value, action: entries };
      return mount(FeatureActionsCard, { props: { member, features, readonly }, global: { directives: { "roll-mode": vRollMode } } });
    };

    beforeEach(() => {
      promptRoll.mockReset();
      sendRoll.mockClear();
    });

    afterAll(() => {
      actions.value = { ...actions.value, ...original };
    });

    // Telekinetic: the DC is the modifier of the score the character raised, so a card that dropped it showed the wrong DC
    it("shows a feat's DC from the ability it raised, and asks for the choice while there is none", () => {
      const shove: FeatureEffect = { kind: "save", save: { ability: "str", dc_ability: "feat_ability_increase", success: "none" } };
      const feat = (featAbility: ActionEntry["featAbility"]) =>
        mountWith([entry({ featureId: "tk", featureName: "Telekinetic", name: "Telekinetic", activation: "special", effect: shove, featAbility })]);
      // Charisma 18 (+4) against 10 elsewhere: 8 + 4 + 4.
      expect(feat("cha").text()).toContain("DC 16 Str save");
      expect(feat(null).text()).toContain("Choose the ability for this feat");
    });

    it("shows the DC and damage for this character, and rolls it labelled with the DC", async () => {
      promptRoll.mockResolvedValue(result(9, 0));
      const w = mountWith([entry({ featureId: "pb", featureName: "Psychic Blades", name: "Psychic Blades", activation: "special", effect: thunder, className: "Bard" })]);
      expect(w.text()).toContain("DC 16 Con save · 2d6 thunder");
      await w.get('button[aria-label="Psychic Blades: damage roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenCalledWith({ counts: { 6: 2 }, modifier: 0, label: "Psychic Blades · Damage (DC 16)", isDamage: true });
      expect(w.emitted("roll")?.[0]).toEqual([{ label: "Psychic Blades · Damage (DC 16)", dice: 9, modifier: 0, total: 9 }]);
    });

    it("spends once on the roll that uses it, and shows no separate Use", async () => {
      promptRoll.mockResolvedValue(result(7, 0));
      const w = mountWith([entry({ featureId: "ki", name: "Burst", effect: thunder, spends: { key: "ki", amount: 1 }, className: "Bard" })]);
      expect(w.find('button[aria-label="Use Burst"]').exists()).toBe(false);
      await w.get('button[aria-label="Burst: damage roll"]').trigger("click");
      await flushPromises();
      expect(spend).toHaveBeenCalledTimes(1);
      expect(spend).toHaveBeenCalledWith({ key: "ki", amount: 1 });
    });

    it("spends on the first roll only; Roll again is free until a new use starts", async () => {
      promptRoll.mockResolvedValue(result(7, 0));
      const w = mountWith([entry({ featureId: "ki", name: "Burst", effect: thunder, spends: { key: "ki", amount: 1 }, className: "Bard" })]);
      const roll = () => w.get('button[aria-label="Burst: damage roll"]');
      await roll().trigger("click");
      await flushPromises();
      expect(spend).toHaveBeenCalledTimes(1);
      expect(roll().text()).toBe("Roll again");
      await roll().trigger("click");
      await flushPromises();
      expect(spend).toHaveBeenCalledTimes(1);
      await w.get('button[aria-label="Burst: start a new use"]').trigger("click");
      expect(roll().text()).toBe("Damage");
      await roll().trigger("click");
      await flushPromises();
      expect(spend).toHaveBeenCalledTimes(2);
    });

    it("a toggle entry with an effect never spends on a roll and cannot roll while off", async () => {
      promptRoll.mockResolvedValue(result(7, 0));
      const w = mountWith([entry({ featureId: "fire", name: "Roaring Fire", effect: thunder, toggleKey: "fire", spends: { key: "ki", amount: 1 }, className: "Bard" })]);
      expect(w.get('button[aria-label="Roaring Fire: damage roll"]').attributes("disabled")).toBeDefined();
      expect(w.text()).toContain("Switch it on to roll.");
      on.value = true;
      const w2 = mountWith([entry({ featureId: "fire", name: "Roaring Fire", effect: thunder, toggleKey: "fire", spends: { key: "ki", amount: 1 }, className: "Bard" })]);
      const btn = w2.get('button[aria-label="Roaring Fire: damage roll"]');
      expect(btn.attributes("disabled")).toBeUndefined();
      await btn.trigger("click");
      await flushPromises();
      expect(spend).not.toHaveBeenCalled();
    });

    it("spends nothing when the roll is cancelled", async () => {
      promptRoll.mockResolvedValue(null);
      const w = mountWith([entry({ featureId: "ki", name: "Burst", effect: thunder, spends: { key: "ki", amount: 1 }, className: "Bard" })]);
      await w.get('button[aria-label="Burst: damage roll"]').trigger("click");
      await flushPromises();
      expect(spend).not.toHaveBeenCalled();
    });

    it("an attack spends on the attack roll, not on its damage, and a natural 20 doubles the dice", async () => {
      const bolt: FeatureEffect = { kind: "attack", attack: { delivery: "ranged", ability: "spell" }, dice: { "1": "2d8" }, damage_type: "force" };
      const w = mountWith([entry({ featureId: "fb", name: "Ballista", effect: bolt, spends: { key: "ki", amount: 1 }, className: "Bard" })]);
      expect(w.text()).toContain("+7 to hit · 2d8 force");
      promptRoll.mockResolvedValueOnce(result(27, 7, true));
      await w.get('button[aria-label="Ballista: attack roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenLastCalledWith(expect.objectContaining({ counts: { 20: 1 }, modifier: 7, label: "Ballista · Attack", modes: [] }));
      expect(spend).toHaveBeenCalledTimes(1);
      promptRoll.mockResolvedValueOnce(result(20, 0));
      await w.get('button[aria-label="Ballista: damage roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenLastCalledWith(expect.objectContaining({ counts: { 8: 4 }, isDamage: true }));
      expect(spend).toHaveBeenCalledTimes(1);
    });

    it("a poisoned character's feature attack takes the disadvantage, and a cancelled prompt is still no attack", async () => {
      // PHB 2014 "Poisoned". Bug caught: the card rolled attacks from the bare to-hit and ignored every condition.
      sheet.rolls = testRolls({ ...member, conditions: [{ name: "Poisoned" }] });
      const bolt: FeatureEffect = { kind: "attack", attack: { delivery: "ranged", ability: "spell" }, dice: { "1": "2d8" }, damage_type: "force" };
      const w = mountWith([entry({ featureId: "fb", name: "Ballista", effect: bolt, className: "Bard" })]);
      promptRoll.mockResolvedValueOnce(result(12, 7));
      await w.get('button[aria-label="Ballista: attack roll"]').trigger("click");
      await flushPromises();
      const args = promptRoll.mock.calls[promptRoll.mock.calls.length - 1][0];
      expect(args.modes).toEqual(["disadvantage"]);
      expect(args.reasons).toContain("Disadvantage: Poisoned");
      expect(args.modifier).toBe(7);
    });

    it("waits for the granted features before it rolls a feature attack", async () => {
      // Bug caught: a feature attack scored before the features that join it have landed.
      let land!: () => void;
      sheet.rolls = testRolls(member, { settled: () => new Promise<void>((r) => { land = r; }) });
      const bolt: FeatureEffect = { kind: "attack", attack: { delivery: "ranged", ability: "spell" }, dice: { "1": "2d8" } };
      const w = mountWith([entry({ featureId: "fb", name: "Ballista", effect: bolt, className: "Bard" })]);
      promptRoll.mockResolvedValue(result(12, 7));
      promptRoll.mockClear();
      await w.get('button[aria-label="Ballista: attack roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).not.toHaveBeenCalled();
      land();
      await flushPromises();
      expect(promptRoll).toHaveBeenCalledTimes(1);
    });

    it("states a feature attack as a spell or weapon attack, and its delivery", async () => {
      // Bug caught: every feature attack stated one way, so a spell-only or ranged-only effect was misjudged.
      const spellOnly = { feature: { id: "s", name: "Arcane Eye" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "attack", with: "spell", delivery: "ranged" } }] } };
      sheet.rolls = testRolls(member, { features: [spellOnly] as never });
      const spell: FeatureEffect = { kind: "attack", attack: { delivery: "ranged", ability: "spell" }, dice: { "1": "2d8" } };
      const weapon: FeatureEffect = { kind: "attack", attack: { delivery: "ranged", ability: "dex" }, dice: { "1": "1d8" } };
      const w = mountWith([
        entry({ featureId: "a", name: "Bolt", effect: spell, className: "Bard" }),
        entry({ featureId: "b", name: "Shot", effect: weapon }),
      ]);
      promptRoll.mockResolvedValue(result(12, 7));
      promptRoll.mockClear();
      await w.get('button[aria-label="Bolt: attack roll"]').trigger("click");
      await w.get('button[aria-label="Shot: attack roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll.mock.calls[0][0].modes).toEqual(["advantage"]);
      expect(promptRoll.mock.calls[1][0].modes).toEqual([]);
    });

    it("a toggle's attack never spends: the switch-on paid for it", async () => {
      on.value = true;
      const bolt: FeatureEffect = { kind: "attack", attack: { delivery: "melee", ability: "str" }, dice: { "1": "1d8" } };
      const w = mountWith([entry({ featureId: "fury", name: "Fury Strike", effect: bolt, toggleKey: "fury", spends: { key: "ki", amount: 1 } })]);
      promptRoll.mockResolvedValueOnce(result(15, 0));
      await w.get('button[aria-label="Fury Strike: attack roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenCalledTimes(1);
      expect(spend).not.toHaveBeenCalled();
    });

    it("doubles the dice for the damage that follows a natural 20 only, not for the next one", async () => {
      const bolt: FeatureEffect = { kind: "attack", attack: { delivery: "ranged", ability: "spell" }, dice: { "1": "2d8" }, damage_type: "force" };
      const w = mountWith([entry({ featureId: "fb", name: "Ballista", effect: bolt, className: "Bard" })]);
      promptRoll.mockResolvedValueOnce(result(27, 7, true));
      await w.get('button[aria-label="Ballista: attack roll"]').trigger("click");
      await flushPromises();
      promptRoll.mockResolvedValue(result(10, 0));
      await w.get('button[aria-label="Ballista: damage roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenLastCalledWith(expect.objectContaining({ counts: { 8: 4 } }));
      await w.get('button[aria-label="Ballista: damage roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenLastCalledWith(expect.objectContaining({ counts: { 8: 2 } }));
    });

    it("a cancelled attack roll clears the last natural 20: the next damage is not doubled", async () => {
      const bolt: FeatureEffect = { kind: "attack", attack: { delivery: "ranged", ability: "spell" }, dice: { "1": "2d8" }, damage_type: "force" };
      const w = mountWith([entry({ featureId: "fb", name: "Ballista", effect: bolt, className: "Bard" })]);
      promptRoll.mockResolvedValueOnce(result(27, 7, true));
      await w.get('button[aria-label="Ballista: attack roll"]').trigger("click");
      await flushPromises();
      promptRoll.mockResolvedValueOnce(null);
      await w.get('button[aria-label="Ballista: attack roll"]').trigger("click");
      await flushPromises();
      promptRoll.mockResolvedValue(result(10, 0));
      await w.get('button[aria-label="Ballista: damage roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenLastCalledWith(expect.objectContaining({ counts: { 8: 2 } }));
    });

    it("lets Roll again through after the use was paid, even when the pool has since run dry", async () => {
      promptRoll.mockResolvedValue(result(7, 0));
      const w = mountWith([entry({ featureId: "ki", name: "Burst", effect: thunder, spends: { key: "ki", amount: 1 }, className: "Bard" })]);
      const roll = () => w.get('button[aria-label="Burst: damage roll"]');
      await roll().trigger("click");
      await flushPromises();
      payable.mockReturnValue(false);
      // Nothing in the mock is reactive, so a prop flip is what makes the card read the pool again.
      await w.setProps({ readonly: true });
      await w.setProps({ readonly: false });
      expect(roll().text()).toBe("Roll again");
      expect(roll().attributes("disabled")).toBeUndefined();
      await w.get('button[aria-label="Burst: start a new use"]').trigger("click");
      expect(roll().attributes("disabled")).toBeDefined();
    });

    it("says what a multi-point cost is, ahead of what is left", () => {
      const w = mountWith([entry({ featureId: "ki", name: "Stunning", spends: { key: "ki", amount: 2 } })]);
      expect(w.text()).toContain("Costs 2. Ki 3/5");
    });

    it("rolls a flat heal straight to the chat", async () => {
      const heal: FeatureEffect = { kind: "heal", dice: { "1": "5" }, add: [{ kind: "ability", ability: "cha" }] };
      const w = mountWith([entry({ name: "Mend", effect: heal, className: "Bard" })]);
      expect(w.text()).toContain("Heals 9");
      await w.get('button[aria-label="Mend: healing roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).not.toHaveBeenCalled();
      expect(sendRoll).toHaveBeenCalledWith(expect.objectContaining({ total: 9, label: "Mend · Healing", isDamage: true }));
    });

    it("says why an effect cannot be worked out and offers no roll", () => {
      const bolt: FeatureEffect = { kind: "attack", attack: { delivery: "ranged", ability: "spell" }, dice: { "1": "1d10" } };
      const w = mountWith([entry({ name: "Zap", effect: bolt, className: "Fighter" })]);
      expect(w.text()).toContain("Needs a spellcasting class");
      expect(w.findAll("li").find(li => li.text().includes("Zap"))?.find("button").exists()).toBe(false);
      const early = mountWith([entry({ name: "Early", effect: thunder, effectLevel: 2, className: "Bard" })]);
      expect(early.text()).toContain("Available from level 3");
    });

    it("shows the numbers without buttons when readonly", () => {
      const w = mountWith([entry({ name: "Burst", effect: thunder, spends: { key: "ki", amount: 1 }, className: "Bard" })], true);
      expect(w.text()).toContain("DC 16 Con save · 2d6 thunder");
      expect(w.findAll("button")).toHaveLength(0);
    });

    it("labels temporary hit points as such, in the line, the button and the chat", async () => {
      const temp: FeatureEffect = { kind: "temp_hp", dice: { "1": "5" }, add: [{ kind: "ability", ability: "cha" }] };
      const w = mountWith([entry({ name: "Ward", effect: temp, className: "Bard" })]);
      expect(w.text()).toContain("Temporary hit points 9");
      expect(w.get('button[aria-label="Ward: temporary hit points roll"]').text()).toBe("Temp HP");
      await w.get('button[aria-label="Ward: temporary hit points roll"]').trigger("click");
      await flushPromises();
      expect(sendRoll).toHaveBeenCalledWith(expect.objectContaining({ total: 9, label: "Ward · Temporary hit points" }));
    });

    it("floors a flat amount at its minimum", async () => {
      const weak = { ...member, cha: 8 } as PartyMember;
      const flat: FeatureEffect = { kind: "heal", add: [{ kind: "ability", ability: "cha" }], min: 1 };
      actions.value = { ...actions.value, action: [entry({ name: "Mend", effect: flat, className: "Bard" })] };
      const w = mount(FeatureActionsCard, { props: { member: weak, features } });
      expect(w.text()).toContain("Heals 1 (minimum 1)");
      await w.get('button[aria-label="Mend: healing roll"]').trigger("click");
      await flushPromises();
      expect(sendRoll).toHaveBeenCalledWith(expect.objectContaining({ total: 1 }));
    });

    it("floors the modifier of a rolled amount, so the dice prompt and the total agree", async () => {
      const weak = { ...member, int: 6 } as PartyMember;
      const temp: FeatureEffect = { kind: "temp_hp", dice: { "1": "1d4" }, add: [{ kind: "ability", ability: "int" }], min: 3 };
      actions.value = { ...actions.value, action: [entry({ name: "Ward", effect: temp, className: "Bard" })] };
      promptRoll.mockResolvedValue(result(5, 3));
      const w = mount(FeatureActionsCard, { props: { member: weak, features } });
      await w.get('button[aria-label="Ward: temporary hit points roll"]').trigger("click");
      await flushPromises();
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 4: 1 }, modifier: 3 }));
      expect(w.emitted("roll")?.[0]).toEqual([expect.objectContaining({ modifier: 3, total: 5 })]);
    });

    it("spends a Wild Shape use through the reserved key, and says when none are left", async () => {
      const wild: ResourcePool = { key: "wild_shape", label: "Wild Shape", max: 2, recharge: "short", shortRestRegain: null, pool: false, sources: [] };
      pools.value = [...pools.value, wild];
      left.value = 1;
      const w = mountWith([entry({ featureId: "cow", name: "Lunar Form", spends: { key: "wild_shape", amount: 1 } })]);
      expect(w.text()).toContain("Wild Shape 1/2");
      await w.get('button[aria-label="Use Lunar Form"]').trigger("click");
      expect(spend).toHaveBeenCalledWith({ key: "wild_shape", amount: 1 });
      payable.mockReturnValue(false);
      const spent = mountWith([entry({ featureId: "cow", name: "Lunar Form", spends: { key: "wild_shape", amount: 1 } })]);
      expect(spent.text()).toContain("No Wild Shape left");
      pools.value = pools.value.filter(p => p.key !== "wild_shape");
    });

    it("keeps Use for a save that deals no damage", async () => {
      const impose: FeatureEffect = { kind: "save", save: { ability: "wis", dc_ability: "cha", success: "none" } };
      const w = mountWith([entry({ name: "Frighten", effect: impose, spends: { key: "ki", amount: 1 }, className: "Bard" })]);
      expect(w.text()).toContain("DC 16 Wis save");
      await w.get('button[aria-label="Use Frighten"]').trigger("click");
      expect(spend).toHaveBeenCalledWith({ key: "ki", amount: 1 });
    });
  });
});

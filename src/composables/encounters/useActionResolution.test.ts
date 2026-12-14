import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import type { RollResult } from "@/lib/dice/dice";
import type { Monster } from "@/types/monster.types";
import type { RunCombatant } from "@/types/encounter.types";
import { emptyDefenses, type StatBlockEntry } from "@/types/statBlock.types";
import { useEncounterRunStore } from "@/stores/encounterRun";

const promptRoll = vi.fn();
const ruleset = ref<"2014" | "2024">("2024");
vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/composables/encounters/useFlanking", async () => (await import("@/test/optionalRulesFake")).flankingFake());
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset }) }));
// A party member whose sheet AC (17) differs from the stale copy on the combatant.
const party = ref([{ id: "pm-1", ac: 17, wildshape_state: null as { beast_ac: string } | null, class_choices: {}, level: 4, unspent_levels: 0, proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }]);
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: party }) }));
const grantsReady = ref(true);
const gearReady = ref(true);
const grantsSettled = { gate: Promise.resolve() as Promise<void> };
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({
  useCampaignGrants: () => ({ ready: grantsReady, grantedFor: () => [], settled: () => grantsSettled.gate }),
}));
// The sheet AC with the conditions it is asked with: a boon's `grants.ac` is in it once, as the engine puts it.
vi.mock("@/composables/party/useArmorClass", () => ({
  useArmorClass: () => ({ wornGearFor: () => [], gearReady, acFor: (m: { ac: number }, conditions: { grants?: { ac?: number } }[] = []) => m.ac + conditions.reduce((n, c) => n + (c.grants?.ac ?? 0), 0) }),
}));

import { useActionResolution } from "./useActionResolution";

/** A d20 result; with `dropped` the die that adv/dis threw away. */
function d20(kept: number, modifier = 0, dropped?: number): RollResult {
  return {
    total: kept + modifier,
    label: "",
    modifier,
    breakdown: [{ val: kept, dropped: false }, ...(dropped === undefined ? [] : [{ val: dropped, dropped: true }])],
    isCrit: kept === 20,
    isFumble: kept === 1,
  };
}
function dmg(total: number): RollResult {
  return { total, label: "", modifier: 0, breakdown: [], isCrit: false, isFumble: false, isDamage: true };
}

function combatant(id: string, over: Partial<RunCombatant> = {}): RunCombatant {
  return {
    instance_id: id,
    type: "monster",
    name: id,
    faction_id: "f",
    initiative: 10,
    hp: 30,
    max_hp: 30,
    ac: "14 (natural armor)",
    conditions: [],
    curses: [],
    death_saves: { successes: 0, failures: 0 },
    dex_mod: 0,
    ...over,
  };
}

const bite: StatBlockEntry = {
  name: "Bite",
  description: "",
  structured: {
    kind: "attack",
    source: "manual",
    attack: {
      delivery: "melee",
      bonus: 5,
      hit: [
        { dice: "1d8+3", type: "piercing" },
        { dice: "1d6", type: "fire" },
      ],
    },
  },
};

const breath: StatBlockEntry = {
  name: "Frost Breath",
  description: "",
  structured: {
    kind: "save",
    source: "manual",
    save: { ability: "dex", dc: 13, fail: [{ dice: "4d6", type: "cold" }], success: "half", conditions: [{ name: "Poisoned" }, { name: "Prone" }] },
  },
};

function monsterSource(id: string, over: Partial<Monster["stat_block"]> = {}): Monster {
  return {
    id,
    stat_block: {
      armor_class: 12,
      hit_points: "1d8",
      speed: "30 ft.",
      str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 10,
      challenge_rating: "1",
      defenses: emptyDefenses(),
      ...over,
    },
  } as unknown as Monster;
}

describe("useActionResolution", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    promptRoll.mockReset();
    ruleset.value = "2024";
  });

  describe("resolveAttack", () => {
    // Bug caught: a DM's ruling for a character's next roll left out of the attack (the extras read without `nextRoll`), or kept in `modes`
    // so the prompt never claims it: the ruling is then applied for good, or not at all.
    it("hands a character's next-roll ruling to the prompt as a one-shot to claim, and not as a standing mode", async () => {
      promptRoll.mockResolvedValue(d20(10, 5));
      const ruling = { rule_id: "e1", label: "DM's ruling", value: null, effects: [{ kind: "d20_mode", mode: "advantage", test: { roll: "any" } }], source: "dm", reason: "High ground", once_for: "pm-1" };
      Object.assign(party.value[0], { rule_effects: [ruling] });
      try {
        await useActionResolution().resolveAttack({
          attacker: combatant("pc", { type: "player", party_member_id: "pm-1" }),
          entry: bite,
          target: combatant("wolf", { ac: "15" }),
          withinFiveFeet: true,
        });
      } finally {
        Object.assign(party.value[0], { rule_effects: undefined });
      }
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({
        modes: [],
        modeReasons: [],
        oneShots: [{ mode: "advantage", reason: "Advantage: DM's ruling (High ground)", claim: { member: "pm-1", effect: "e1" } }],
      }));
    });

    it("hits on the total, passes the bonus and mode, and offers the damage parts", async () => {
      promptRoll.mockResolvedValue(d20(10, 5));
      const { resolveAttack } = useActionResolution();
      const out = await resolveAttack({
        attacker: combatant("wolf"),
        entry: bite,
        target: combatant("pc", { ac: "15" }),
        withinFiveFeet: true,
      });
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 20: 1 }, modifier: 5, modes: [] }));
      expect(out).toMatchObject({ natural: 10, total: 15, targetAc: 15, hit: true, critical: false, delivery: "melee" });
      expect(out?.damageParts).toHaveLength(2);
    });

    it("misses below AC and offers no damage", async () => {
      promptRoll.mockResolvedValue(d20(9, 5));
      const out = await useActionResolution().resolveAttack({
        attacker: combatant("wolf"), entry: bite, target: combatant("pc", { ac: "15" }), withinFiveFeet: true,
      });
      expect(out).toMatchObject({ hit: false, damageParts: null });
    });

    it("rolls with advantage against a Paralyzed target and reads the kept die; auto-crits within 5 ft", async () => {
      promptRoll.mockResolvedValue(d20(7, 5, 3));
      const out = await useActionResolution().resolveAttack({
        attacker: combatant("wolf"),
        entry: bite,
        target: combatant("pc", { ac: "10", conditions: [{ name: "Paralyzed" }] }),
        withinFiveFeet: true,
      });
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modes: ["advantage"] }));
      expect(out).toMatchObject({ natural: 7, hit: true, critical: true, autoCrit: true });
    });

    it("applies the 2024 exhaustion penalty to the attacker's roll, not in 2014", async () => {
      promptRoll.mockResolvedValue(d20(10, 1));
      const attacker = combatant("wolf", { conditions: [{ name: "Exhaustion", level: 2 }] });
      const target = combatant("pc", { ac: "15" });
      const out = await useActionResolution().resolveAttack({ attacker, entry: bite, target, withinFiveFeet: false });
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 1 }));
      expect(out).toMatchObject({ total: 11, hit: false });
    });

    it("natural 20 hits and crits, natural 1 misses, whatever the AC", async () => {
      const args = { attacker: combatant("wolf"), entry: bite, target: combatant("pc", { ac: "30" }), withinFiveFeet: false };
      promptRoll.mockResolvedValueOnce(d20(20, 5));
      expect(await useActionResolution().resolveAttack(args)).toMatchObject({ hit: true, critical: true });
      promptRoll.mockResolvedValueOnce(d20(1, 5));
      expect(await useActionResolution().resolveAttack({ ...args, target: combatant("pc", { ac: "1" }) })).toMatchObject({
        hit: false,
        fumble: true,
      });
    });

    it("leaves hit undecided when AC is unreadable, and null when the roll is cancelled", async () => {
      const args = { attacker: combatant("wolf"), entry: bite, target: combatant("pc", { ac: "" }), withinFiveFeet: false };
      promptRoll.mockResolvedValueOnce(d20(12, 5));
      expect(await useActionResolution().resolveAttack(args)).toMatchObject({ targetAc: null, hit: null, damageParts: null });
      promptRoll.mockResolvedValueOnce(null);
      expect(await useActionResolution().resolveAttack(args)).toBeNull();
    });

    it("overrideAttack turns a miss into a hit with damage, and a hit into a critical", async () => {
      promptRoll.mockResolvedValue(d20(2, 5));
      const { resolveAttack, overrideAttack } = useActionResolution();
      const miss = await resolveAttack({
        attacker: combatant("wolf"), entry: bite, target: combatant("pc", { ac: "20" }), withinFiveFeet: false,
      });
      if (!miss) throw new Error("no outcome");
      const hit = overrideAttack(miss, { hit: true, critical: true });
      expect(hit).toMatchObject({ hit: true, critical: true });
      expect(hit.damageParts).toHaveLength(2);
      expect(overrideAttack(hit, { hit: false })).toMatchObject({ critical: false, damageParts: null });
    });

    // Bug caught: the DM's override handing the damage of the plain entry back, so a hit made by hand on a dragon lost the weapon's extra against dragons.
    it("overrideAttack adds a weapon's extra against the kind of the target the store knows", async () => {
      const store = useEncounterRunStore();
      store.availableMonsters = [{ ...monsterSource("m-dragon"), monster_type: "dragon" } as Monster];
      promptRoll.mockResolvedValue(d20(2, 5));
      const slayer: StatBlockEntry = { ...bite, structured: { ...bite.structured, attack: { ...(bite.structured.attack as NonNullable<typeof bite.structured.attack>), weapon: { magical: true, critFrom: 20, extra: [{ label: "Slayer", dice: "1d6", against: ["dragon"] }] } } } };
      const { resolveAttack, overrideAttack } = useActionResolution();
      const missed = await resolveAttack({ attacker: combatant("wolf"), entry: slayer, target: combatant("pc", { monster_id: "m-dragon", ac: "20" }), withinFiveFeet: false });
      if (!missed) throw new Error("no outcome");
      expect(overrideAttack(missed, { hit: true }).damageParts).toHaveLength(3);
    });
  });

  // PHB 2014 "Making an Attack": a 1 always misses and a 20 always hits, whatever the AC. With no readable AC
  // nothing else can be decided, so anything but a natural 1 or 20 is left to the DM (null).
  describe("an attack at a target whose AC cannot be read", () => {
    const unreadable = () => combatant("pc", { ac: "see sheet" });
    it.each([
      [1, false, true],
      [2, null, false],
      [10, null, false],
      [19, null, false],
      [20, true, false],
    ])("a natural %i is hit=%s", async (natural, hit, fumble) => {
      promptRoll.mockResolvedValue(d20(natural, 5));
      const out = await useActionResolution().resolveAttack({
        attacker: combatant("wolf"), entry: bite, target: unreadable(), withinFiveFeet: true,
      });
      expect(out).toMatchObject({ targetAc: null, hit, fumble });
      expect(out?.critical).toBe(hit === true);
    });
  });

  describe("rollDamage", () => {
    // App convention: a roll that comes out negative (1d4-5) deals nothing rather than healing the target.
    it("never turns a negative damage roll or flat modifier into healing", async () => {
      promptRoll.mockResolvedValueOnce(dmg(-3));
      const { rollDamage } = useActionResolution();
      expect(await rollDamage({ parts: [{ dice: "1d4-5", type: "piercing" }], critical: false, label: "x" })).toEqual([
        { amount: 0, type: "piercing" },
      ]);
      expect(await rollDamage({ parts: [{ dice: "-2", type: "piercing" }], critical: false, label: "x" })).toEqual([
        { amount: 0, type: "piercing" },
      ]);
    });

    it("rolls each part separately with its type, doubling dice but not the modifier on a crit", async () => {
      promptRoll.mockResolvedValueOnce(dmg(11)).mockResolvedValueOnce(dmg(5));
      const out = await useActionResolution().rollDamage({
        parts: [{ dice: "1d8+3", type: "piercing" }, { dice: "1d6", type: "fire" }],
        critical: true,
        label: "Bite",
      });
      expect(out).toEqual([{ amount: 11, type: "piercing" }, { amount: 5, type: "fire" }]);
      expect(promptRoll).toHaveBeenNthCalledWith(1, expect.objectContaining({ counts: { 8: 2 }, modifier: 3, isDamage: true }));
      expect(promptRoll).toHaveBeenNthCalledWith(2, expect.objectContaining({ counts: { 6: 2 }, modifier: 0 }));
    });

    it("does not prompt for a flat part, and returns null when a roll is cancelled", async () => {
      const { rollDamage } = useActionResolution();
      expect(await rollDamage({ parts: [{ dice: "1", type: "piercing" }], critical: false, label: "Sting" })).toEqual([
        { amount: 1, type: "piercing" },
      ]);
      expect(promptRoll).not.toHaveBeenCalled();
      promptRoll.mockResolvedValueOnce(null);
      expect(await rollDamage({ parts: [{ dice: "1d6", type: "fire" }], critical: false, label: "x" })).toBeNull();
    });
  });

  describe("applyDamage", () => {
    it("runs the parts through defenses, takes HP, and offers the concentration DC", () => {
      const store = useEncounterRunStore();
      const target = combatant("mage", {
        concentration: { spellId: null, spellName: "Bless", castAtLevel: 1, startedRound: 1, appliedEffectIds: [] },
      });
      store.combatants = [target];
      const defenses = { ...emptyDefenses(), immunities: [{ types: ["fire" as const] }], resistances: [{ types: ["piercing" as const] }] };
      const out = useActionResolution().applyDamage({
        target,
        defenses,
        parts: [{ amount: 11, type: "piercing" }, { amount: 5, type: "fire" }],
      });
      expect(out.total).toBe(5);
      expect(out.parts.map((p) => p.applied)).toEqual(["resistant", "immune"]);
      expect(store.combatants[0].hp).toBe(25);
      expect(out.concentrationDc).toBe(10);
    });

    it("magical damage bypasses a nonmagical resistance, and zero damage forces no check or HP change", () => {
      const store = useEncounterRunStore();
      const target = combatant("ghoul", {
        concentration: { spellId: null, spellName: "X", castAtLevel: 1, startedRound: 1, appliedEffectIds: [] },
      });
      store.combatants = [target];
      const defenses = { ...emptyDefenses(), resistances: [{ types: ["slashing" as const], unless: ["magical" as const] }] };
      const { applyDamage } = useActionResolution();
      expect(applyDamage({ target, defenses, parts: [{ amount: 10, type: "slashing" }], magical: true }).total).toBe(10);
      const none = applyDamage({ target, defenses: { ...emptyDefenses(), immunities: [{ types: ["slashing"] }] }, parts: [{ amount: 9, type: "slashing" }] });
      expect(none).toMatchObject({ total: 0, concentrationDc: null });
      expect(store.combatants[0].hp).toBe(20);
    });

    it("reports the dying outcome of a player and passes the critical flag", () => {
      const store = useEncounterRunStore();
      const pc = combatant("pc", { type: "player", party_member_id: "pm", hp: 5, max_hp: 20 });
      store.combatants = [pc];
      const out = useActionResolution().applyDamage({ target: pc, defenses: emptyDefenses(), parts: [{ amount: 40, type: "cold" }] });
      expect(out.dying).toBe("died");
    });
  });

  describe("saves", () => {
    const sources = () => {
      const store = useEncounterRunStore();
      store.availableMonsters = [monsterSource("m-goblin"), monsterSource("m-ogre", { dex: 8, saving_throws: "Dex +4" })];
      return store;
    };

    it("rolls monsters with their stat-block bonus, auto-fails the paralyzed, and leaves party members unrolled", async () => {
      sources();
      promptRoll.mockResolvedValueOnce(d20(8, 2)).mockResolvedValueOnce(d20(10, 4));
      const goblin = combatant("g", { monster_id: "m-goblin" });
      const ogre = combatant("o", { monster_id: "m-ogre" });
      const stunned = combatant("s", { monster_id: "m-goblin", conditions: [{ name: "Stunned" }] });
      const hero = combatant("h", { type: "player", party_member_id: "pm" });
      const { resolveSaves, settleSave } = useActionResolution();
      const results = await resolveSaves({ entry: breath, targets: [goblin, ogre, stunned, hero] });
      expect(promptRoll).toHaveBeenCalledTimes(2);
      expect(promptRoll).toHaveBeenNthCalledWith(1, expect.objectContaining({ modifier: 2 }));
      expect(promptRoll).toHaveBeenNthCalledWith(2, expect.objectContaining({ modifier: 4 }));
      expect(results.map((r) => [r.bonus, r.total, r.success, r.autoFail])).toEqual([
        [2, 10, false, false],
        [4, 14, true, false],
        [2, null, false, true],
        [null, null, null, false],
      ]);
      expect(settleSave(results[3], 13)).toMatchObject({ total: 13, success: true });
      expect(settleSave(results[3], 12).success).toBe(false);
      // A stunned creature fails automatically; no total, however high, rescues it.
      expect(settleSave(results[2], 30).success).toBe(false);
    });

    it("never lets the attacker's roll-mode toggle reach the targets' own saves", async () => {
      sources();
      promptRoll.mockResolvedValue(d20(10, 2));
      const leaked = { dmMode: "advantage" as const };
      await useActionResolution().resolveSaves({
        entry: breath,
        targets: [combatant("g", { monster_id: "m-goblin", conditions: [{ name: "Restrained" }] }), combatant("o", { monster_id: "m-goblin" })],
        ...leaked,
      });
      expect(promptRoll).toHaveBeenNthCalledWith(1, expect.objectContaining({ modes: ["disadvantage"] }));
      expect(promptRoll).toHaveBeenNthCalledWith(2, expect.objectContaining({ modes: [] }));
    });

    it("halves the rolled damage once on a successful half save", () => {
      const store = sources();
      const saver = combatant("b", { monster_id: "m-goblin" });
      store.combatants = [saver];
      const base = { dc: 13, ability: "dex" as const, bonus: 0, coverBonus: 0 as const, mode: "normal" as const, reasons: [], offers: [], autoFail: false, natural: null, total: null, roll: null };
      const [applied] = useActionResolution().applySaveOutcome({
        attacker: combatant("x"),
        entry: breath,
        damageParts: [{ amount: 7, type: "fire" }, { amount: 7, type: "poison" }],
        results: [{ ...base, target: saver, success: true }],
      });
      expect(applied.damage?.total).toBe(7);
    });

    it("gives Restrained dex saves disadvantage and leaves a cancelled roll unresolved", async () => {
      sources();
      promptRoll.mockResolvedValueOnce(null);
      const [r] = await useActionResolution().resolveSaves({
        entry: breath,
        targets: [combatant("g", { monster_id: "m-goblin", conditions: [{ name: "Restrained" }] })],
      });
      expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modes: ["disadvantage"] }));
      expect(r.success).toBeNull();
    });

    it("applies full, half and no damage per result, imposes conditions on failures minus immunities", async () => {
      const store = sources();
      store.availableMonsters.push(
        monsterSource("m-undead", { defenses: { ...emptyDefenses(), condition_immunities: ["Poisoned"], resistances: [{ types: ["cold"] }] } }),
      );
      const failer = combatant("a", { monster_id: "m-goblin" });
      const saver = combatant("b", { monster_id: "m-goblin" });
      const undead = combatant("c", { monster_id: "m-undead" });
      const pending = combatant("d", { monster_id: "m-goblin" });
      store.combatants = [failer, saver, undead, pending];
      const { applySaveOutcome } = useActionResolution();
      const base = { dc: 13, ability: "dex" as const, bonus: 0, coverBonus: 0 as const, mode: "normal" as const, reasons: [], offers: [], autoFail: false, natural: null, total: null, roll: null };
      const applied = applySaveOutcome({
        attacker: combatant("x"),
        entry: breath,
        damageParts: [{ amount: 15, type: "cold" }],
        results: [
          { ...base, target: failer, success: false },
          { ...base, target: saver, success: true },
          { ...base, target: undead, success: false },
          { ...base, target: pending, success: null },
        ],
      });
      expect(applied.map((a) => [a.share, a.damage?.total ?? null])).toEqual([
        ["full", 15],
        ["half", 7],
        ["full", 7],
        [null, null],
      ]);
      const hp = (id: string) => store.combatants.find((c) => c.instance_id === id)?.hp;
      expect([hp("a"), hp("b"), hp("c"), hp("d")]).toEqual([15, 23, 23, 30]);
      expect(applied[0].conditionsApplied).toEqual(["Poisoned", "Prone"]);
      expect(applied[2]).toMatchObject({ conditionsApplied: ["Prone"], conditionsImmune: ["Poisoned"] });
      expect(store.combatants.find((c) => c.instance_id === "a")?.conditions).toEqual([
        { name: "Poisoned", source: { id: "x", spell: "Frost Breath" } },
        { name: "Prone", source: { id: "x", spell: "Frost Breath" } },
      ]);
      expect(store.combatants.find((c) => c.instance_id === "b")?.conditions).toEqual([]);
    });

    it("a successful save against a no-damage save takes nothing, and an existing condition is not toggled off", () => {
      const store = sources();
      const prone = combatant("p", { monster_id: "m-goblin", conditions: [{ name: "Prone" }] });
      store.combatants = [prone];
      const base = { dc: 13, ability: "dex" as const, bonus: 0, coverBonus: 0 as const, mode: "normal" as const, reasons: [], offers: [], autoFail: false, natural: null, total: null, roll: null };
      const web: StatBlockEntry = {
        ...breath,
        structured: { ...breath.structured, save: { ability: "dex", dc: 13, fail: [], success: "none", conditions: [{ name: "Prone" }] } },
      };
      const { applySaveOutcome } = useActionResolution();
      const [saved] = applySaveOutcome({ attacker: combatant("x"), entry: web, damageParts: [], results: [{ ...base, target: prone, success: true }] });
      expect(saved).toMatchObject({ share: "none", damage: null, conditionsApplied: [] });
      applySaveOutcome({ attacker: combatant("x"), entry: web, damageParts: [], results: [{ ...base, target: prone, success: false }] });
      expect(store.combatants[0].conditions).toEqual([{ name: "Prone" }]);
    });

    it("records what ends an imposed condition, a save-ends repeat taking the save's ability and DC (#1050)", () => {
      const store = sources();
      const target = combatant("t", { monster_id: "m-goblin" });
      store.combatants = [target];
      const base = { dc: 10, ability: "con" as const, bonus: 0, coverBonus: 0 as const, mode: "normal" as const, reasons: [], offers: [], autoFail: false, natural: null, total: null, roll: null };
      const claws: StatBlockEntry = {
        ...breath,
        name: "Claws",
        structured: {
          ...breath.structured,
          save: { ability: "con", dc: 10, fail: [], success: "none", conditions: [{ name: "Paralyzed", ends: { kind: "save", at: "end" } }] },
        },
      };
      useActionResolution().applySaveOutcome({ attacker: combatant("x"), entry: claws, damageParts: [], results: [{ ...base, target, success: false }] });
      expect(store.combatants[0].conditions).toEqual([
        { name: "Paralyzed", source: { id: "x", spell: "Claws" }, ends: { kind: "save", ability: "con", dc: 10, at: "end" } },
      ]);
    });
  });

  describe("rollConcentration", () => {
    it("rolls Con against max(10, half the damage)", async () => {
      useEncounterRunStore().availableMonsters = [monsterSource("m-goblin")];
      promptRoll.mockResolvedValue(d20(10, 1));
      const out = await useActionResolution().rollConcentration({ target: combatant("g", { monster_id: "m-goblin" }), damage: 30 });
      expect(out).toMatchObject({ dc: 15, total: 11, maintained: false });
    });

    it("refuses a combatant with no stat block", async () => {
      await expect(
        useActionResolution().rollConcentration({ target: combatant("h", { type: "player", party_member_id: "pm" }), damage: 5 }),
      ).rejects.toThrow(/no stat block/);
    });
  });
});

describe("useActionResolution condition saves (#1018)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    promptRoll.mockReset();
    ruleset.value = "2024";
    const store = useEncounterRunStore();
    store.availableMonsters = [monsterSource("m-goblin")];
  });

  const goblin = () => combatant("g", { monster_id: "m-goblin" });

  it("rolls a monster's save against the condition's DC and reports success", async () => {
    promptRoll.mockResolvedValue(d20(12, 2));
    const out = await useActionResolution().rollConditionSave({ target: goblin(), ability: "wis", dc: 14, label: "Paralyzed" });
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modifier: 0 }));
    expect(out).toEqual({ total: 12, success: false });
    promptRoll.mockResolvedValue(d20(15));
    const pass = await useActionResolution().rollConditionSave({ target: goblin(), ability: "wis", dc: 14, label: "Paralyzed" });
    expect(pass).toEqual({ total: 15, success: true });
  });

  // Bug caught: a made-up creature's block (#1437) is not found, so its save is left to "the player" and never rolled.
  it("rolls a made-up creature's save from the block it carries", async () => {
    promptRoll.mockResolvedValue(d20(15));
    const thug = combatant("thug", { stat_block: monsterSource("x").stat_block });
    expect(await useActionResolution().rollConditionSave({ target: thug, ability: "wis", dc: 14, label: "Paralyzed" })).toEqual({ total: 15, success: true });
  });

  it("fails automatically, without a die, a paralyzed creature's Strength or Dexterity save", async () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("g", { monster_id: "m-goblin", conditions: [{ name: "Paralyzed" }] })];
    const out = await useActionResolution().rollConditionSave({ target: goblin(), ability: "dex", dc: 10, label: "Burning" });
    expect(out).toEqual({ total: null, success: false });
    expect(promptRoll).not.toHaveBeenCalled();
  });

  it("returns null for a party member (the player rolls at the table) and for a cancelled roll", async () => {
    const hero = combatant("h", { type: "player", party_member_id: "pm" });
    expect(await useActionResolution().rollConditionSave({ target: hero, ability: "wis", dc: 14, label: "x" })).toBeNull();
    promptRoll.mockResolvedValue(null);
    expect(await useActionResolution().rollConditionSave({ target: goblin(), ability: "wis", dc: 14, label: "x" })).toBeNull();
  });

  it("offers the damage-time concentration DC only to a combatant with a concentration of its own: a holder is prompted by the turn reducer", () => {
    const store = useEncounterRunStore();
    const mage = combatant("mage", { monster_id: "m-goblin" });
    const held = combatant("g", { monster_id: "m-goblin", conditions: [{ name: "Paralyzed", source: { id: "mage", spell: "Hold Person", concentration: true } }] });
    store.combatants = [mage, held];
    const { applyDamage, defensesFor } = useActionResolution();
    const hit = applyDamage({ target: mage, parts: [{ amount: 4, type: null }], defenses: defensesFor(mage) });
    expect(hit.concentrationDc).toBeNull();
    expect(store.concentrationChecks).toEqual([expect.objectContaining({ instanceId: "mage", damage: 4 })]);
  });

  it("a lost concentration roll does not end conditions itself: the due strip resolves the check", async () => {
    const store = useEncounterRunStore();
    const held = combatant("g", { monster_id: "m-goblin", conditions: [{ name: "Paralyzed", source: { id: "mage", spell: "Hold Person", concentration: true } }] });
    store.combatants = [combatant("mage", { monster_id: "m-goblin" }), held];
    promptRoll.mockResolvedValue(d20(1));
    const check = await useActionResolution().rollConcentration({ target: store.combatants[0]!, damage: 4 });
    expect(check?.maintained).toBe(false);
    expect(store.combatants[1]!.conditions).toHaveLength(1);
  });
});

describe("useActionResolution armorClassFor", () => {
  beforeEach(() => setActivePinia(createPinia()));
  const pc = { instance_id: "p-1", type: "player", party_member_id: "pm-1", ac: "12", conditions: [] } as unknown as RunCombatant;

  it("rolls against a party member's live sheet AC, not the combatant's stale copy", () => {
    party.value[0].wildshape_state = null;
    expect(useActionResolution().armorClassFor(pc)).toBe(17);
  });

  it("rolls against the beast's AC in Wild Shape", () => {
    party.value[0].wildshape_state = { beast_ac: "13" };
    expect(useActionResolution().armorClassFor(pc)).toBe(13);
    party.value[0].wildshape_state = null;
  });

  const shieldOfFaith = { name: "Shield of Faith", grants: { ac: 2 } };

  // Bug caught: the combatant's Shield of Faith missing from a character's AC (asked without its conditions), or added twice (sheet AC and again on top).
  it("counts a party member's Shield of Faith once", () => {
    expect(useActionResolution().armorClassFor({ ...pc, conditions: [shieldOfFaith] } as RunCombatant)).toBe(19);
  });

  it("counts a Wild Shaped member's Shield of Faith on the beast's AC, once", () => {
    party.value[0].wildshape_state = { beast_ac: "13" };
    expect(useActionResolution().armorClassFor({ ...pc, conditions: [shieldOfFaith] } as RunCombatant)).toBe(15);
    party.value[0].wildshape_state = null;
  });

  // Bug caught: a monster's printed AC rolled against without the boon its target carries.
  it("adds a monster's Shield of Faith on top of its printed AC", () => {
    const goblin = { instance_id: "m-1", type: "monster", ac: "15 (leather armor)", conditions: [shieldOfFaith] } as unknown as RunCombatant;
    expect(useActionResolution().armorClassFor(goblin)).toBe(17);
  });

  it("reads a monster's printed AC", () => {
    const goblin = { instance_id: "m-1", type: "monster", ac: "15 (leather armor)", conditions: [] } as unknown as RunCombatant;
    expect(useActionResolution().armorClassFor(goblin)).toBe(15);
  });

  describe("the features of a character in the fight (#911 wave 4)", () => {
    // Bug caught: a PC attacker judged by conditions alone, so its features never reached an action roll.
    it("tells the rules a party member's level and proficiency once the grants have loaded, and nothing before", () => {
      const pc = combatant("pc", { type: "player", party_member_id: "pm-1" });
      grantsReady.value = false;
      expect(useActionResolution().creatureFor(pc)).toEqual({});
      grantsReady.value = true;
      expect(useActionResolution().creatureFor(pc)).toMatchObject({ level: 4, proficiencyBonus: 2 });
      expect(useActionResolution().creatureFor(combatant("wolf"))).toEqual({});
    });

    // Bug caught: an action rolled on half-loaded grants, scoring the character without its features.
    it("waits for the grants before it rolls", async () => {
      let release: () => void = () => {};
      grantsSettled.gate = new Promise<void>((resolve) => { release = resolve; });
      promptRoll.mockResolvedValue(d20(10, 5));
      const pending = useActionResolution().resolveAttack({ attacker: combatant("wolf"), entry: bite, target: combatant("pc", { ac: "15" }), withinFiveFeet: true });
      await Promise.resolve();
      expect(promptRoll).not.toHaveBeenCalled();
      release();
      await pending;
      expect(promptRoll).toHaveBeenCalled();
      grantsSettled.gate = Promise.resolve();
    });

    // Bug caught: ongoing damage (a burning character) was rolled and applied on half-loaded grants, so a resistance its features give was missed.
    it("waits for the grants before it rolls damage that will be applied through the target's defenses", async () => {
      let release: () => void = () => {};
      grantsSettled.gate = new Promise<void>((resolve) => { release = resolve; });
      promptRoll.mockResolvedValue(dmg(5));
      const pending = useActionResolution().rollDamage({ parts: [{ dice: "1d6", type: "fire" }], critical: false, label: "Burning" });
      await Promise.resolve();
      expect(promptRoll).not.toHaveBeenCalled();
      release();
      await pending;
      expect(promptRoll).toHaveBeenCalled();
      grantsSettled.gate = Promise.resolve();
    });

    // Bug caught: an action rolled before the inventory lands, scoring the character without its ring.
    it("waits for the worn gear before it rolls", async () => {
      gearReady.value = false;
      promptRoll.mockResolvedValue(d20(10, 5));
      const pending = useActionResolution().resolveAttack({ attacker: combatant("wolf"), entry: bite, target: combatant("pc", { ac: "15" }), withinFiveFeet: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(promptRoll).not.toHaveBeenCalled();
      gearReady.value = true;
      await pending;
      expect(promptRoll).toHaveBeenCalled();
    });

    // Bug caught: the decided mode sent beside the sources, so the prompt composed the DM's pick twice.
    it("hands the prompt the sources and not the mode they decided", async () => {
      promptRoll.mockResolvedValue(d20(10, 5));
      await useActionResolution().resolveAttack({ attacker: combatant("wolf", { conditions: [{ name: "Poisoned" }] }), entry: bite, target: combatant("pc", { ac: "15" }), withinFiveFeet: true, dmMode: "advantage" });
      const args = promptRoll.mock.calls[0][0];
      expect([...args.modes].sort()).toEqual(["advantage", "disadvantage"]);
      expect(args.mode).toBeUndefined();
    });
  });
});

describe("useActionResolution defensesFor (#911 wave 6)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    ruleset.value = "2024";
  });

  // Bug caught: Rage's resistance was added on the server only, so the browser runner dealt a raging barbarian's full damage.
  it("a Raging combatant resists bludgeoning, piercing and slashing in the browser too, and a combatant that is not Raging does not", () => {
    const store = useEncounterRunStore();
    const raging = combatant("tam", { conditions: [{ name: "Raging" }] });
    store.combatants = [raging, combatant("calm")];
    const { defensesFor } = useActionResolution();
    expect(defensesFor(raging).resistances).toEqual([{ types: ["bludgeoning", "piercing", "slashing"] }]);
    expect(defensesFor(combatant("calm")).resistances).toEqual([]);
  });

  // Bug caught: a held, stale reference to a combatant was asked, so a Rage put on it this round was missed until the list was rebuilt.
  it("reads the combatant as the fight holds it now", () => {
    const store = useEncounterRunStore();
    const stale = combatant("tam");
    store.combatants = [{ ...stale, conditions: [{ name: "Raging" }] }];
    expect(useActionResolution().defensesFor(stale).resistances).toHaveLength(1);
  });

  // Bug caught: Petrified was a table of d20 modes only, so a petrified creature took full damage and could be poisoned.
  it("a Petrified combatant resists all damage and cannot be Poisoned", () => {
    const store = useEncounterRunStore();
    const stone = combatant("stone", { conditions: [{ name: "Petrified" }] });
    store.combatants = [stone];
    const defenses = useActionResolution().defensesFor(stone);
    expect(defenses.resistances[0]?.types).toHaveLength(13);
    expect(defenses.condition_immunities).toEqual(["Poisoned"]);
  });

  // Bug caught: a Wild Shape form's own resistances were read from nowhere, so a druid in a polar bear's shape took cold damage in full.
  it("a character in a Wild Shape form takes the form's printed defenses on top of its own", () => {
    const store = useEncounterRunStore();
    store.availableMonsters.push(monsterSource("m-bear", { defenses: { ...emptyDefenses(), resistances: [{ types: ["cold"] }] } }));
    const druid = combatant("druid", { type: "player", party_member_id: "pm-1", wildshape: { monster_id: "m-bear", beast_name: "Bear", beast_image_url: null, beast_hp: 20, beast_max_hp: 20, beast_ac: "12", beast_dex: 10 } });
    store.combatants = [druid];
    expect(useActionResolution().defensesFor(druid).resistances).toEqual([{ types: ["cold"] }]);
  });
});

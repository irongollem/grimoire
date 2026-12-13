// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import type { Monster } from "@/types/monster.types";
import { RUNNER_TAKE_TURN, createRunnerTakeTurn } from "@/components/encounters/runnerResolve";
import PlayTurnCard from "./PlayTurnCard.vue";

vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/composables/encounters/useFlanking", async () => (await import("@/test/optionalRulesFake")).flankingFake());
const mocks = vi.hoisted(() => ({
  classes: [] as unknown[],
  /** What the card handed `useTurnPrompts`, and what it should answer. */
  turn: { input: null as null | { combatant: () => RunCombatant | null }, prompts: { start: [] as unknown[], end: [] as unknown[] }, roll: vi.fn() },
}));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/encounters/useActionResolution", () => ({ useActionResolution: () => ({ creatureFor: () => ({}), rollConditionSave: vi.fn() }) }));
vi.mock("@/composables/encounters/useEventSaves", async () => {
  const { ref: r } = await import("vue");
  return {
    useTurnPrompts: (input: { combatant: () => RunCombatant | null }) => {
      mocks.turn.input = input;
      return { prompts: r(mocks.turn.prompts), results: r({}), rolling: r(false), roll: mocks.turn.roll };
    },
  };
});
vi.mock("@/composables/useRowsByIds", async (orig) => ({
  ...(await orig<typeof import("@/composables/useRowsByIds")>()),
  useRowsByIds: (await import("@/test/classRowsByIds")).classRowsByIds(() => mocks.classes as never[]),
}));
vi.mock("@/composables/party/useCharacterClasses", async (orig) => ({
  ...(await orig<object>()),
  useAllCampaignCharacterClasses: (await import("@/test/classRowsByIds")).campaignClassRows(() => mocks.classes as never[]),
}));

vi.mock("@/composables/features/useGrantedClassFeatures", async (orig) => {
  const { ref: r } = await import("vue");
  return { ...(await orig<object>()), useCampaignGrants: () => ({ ready: r(true), grantedFor: () => [], settled: () => Promise.resolve() }) };
});
vi.mock("@/composables/party/useWornGear", async () => {
  const { ref: r } = await import("vue");
  return { useWornGear: () => ({ wornGearFor: () => [], isReady: r(true) }) };
});

function c(id: string, over: Partial<RunCombatant> = {}): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "enemy", initiative: 10, hp: 12, max_hp: 20, ac: "14",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, position: { x: 3, y: 3 }, monster_id: "ogre", ...over,
  };
}

const ogre = {
  id: "ogre", name: "Ogre", size: "large", monster_type: "giant",
  stat_block: { speed: "30 ft.", actions: [{ name: "Greatclub" }], bonus_actions: [] },
} as unknown as Monster;

function setup(extra: Partial<RunCombatant> = {}, partyMembers: PartyMember[] = [], extraStubs: Record<string, unknown> = { RunnerActionList: { props: ["sections"], template: "<div data-testid='actions'>{{ sections.map(s => s.label).join() }}</div>" } }, monsters: Monster[] = [ogre]) {
  const store = useEncounterRunStore();
  store.factions = [
    { id: "players", name: "Players", color: "#123", hostile_to: ["enemy"] },
    { id: "enemy", name: "Enemy", color: "#321", hostile_to: ["players"] },
  ];
  store.availableMonsters = monsters;
  store.combatants = [
    c("Ogre", { initiative: 20, ...extra }),
    c("Goblin 3", { initiative: 12, faction_id: "players", position: { x: 5, y: 3 }, monster_id: undefined }),
    c("Mira", { initiative: 5, faction_id: "players", position: { x: 9, y: 9 }, monster_id: undefined }),
  ];
  store.started = true;
  store.round = 1;
  store.activeIndex = 0;
  const provide = { [RUNNER_TAKE_TURN as symbol]: createRunnerTakeTurn(async () => ({ turn: null, outcomes: [], provokedPlayer: [], reactionOffered: null, reactionOfferId: null }), String) };
  const w = mount(PlayTurnCard, { props: { partyMembers }, global: { provide, stubs: { PlayPcAttacks: { props: ["member", "senderName", "combatant"], template: "<div data-testid='pc-attacks'>{{ member.id }} {{ senderName }}</div><i data-testid='pc-attacks-conditions'>{{ combatant.conditions.map((x) => x.name).join() }}</i>" }, ...extraStubs } } });
  return { store, w };
}

// #1125 decision 10 / frame 10: the right column on someone's turn, read top to bottom.
describe("PlayTurnCard", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.classes = [];
    mocks.turn.prompts = { start: [], end: [] };
    mocks.turn.roll.mockReset();
  });

  // #1437: an inline-flex portrait inside a plain span stretched the ring into an ellipse.
  it("keeps the portrait's ring a circle", () => {
    const { w } = setup();
    expect(w.get("[data-testid=turn-card-portrait-ring]").classes()).toEqual(expect.arrayContaining(["aspect-square", "inline-flex", "rounded-full"]));
  });

  it("names whose turn it is with their AC, hit points and conditions", () => {
    const { w } = setup({ conditions: [{ name: "Raging" }] });
    expect(w.text()).toContain("Whose turn");
    expect(w.get("[data-testid=turn-card-line]").text()).toBe("Large giant · AC 14 · 12 / 20 HP · Raging");
  });

  it("says how far the turn has moved against the speed, and shows the bar's caption", () => {
    const { w } = setup({ movement_used: 20 });
    expect(w.get("[data-testid=turn-card-moving]").text()).toBe("Moving 20 of 30 ft");
    expect(w.text()).toContain("Gilt: moved · then speed · dashed: a Dash");
  });

  // Bug: a creature the DM made up (#1437) has no bestiary row, so its turn offered no attack.
  it("offers the attack of a made-up creature", () => {
    const { w } = setup({ monster_id: undefined, stat_block: ogre.stat_block });
    expect(w.get("[data-testid=actions]").text()).toBe("Actions");
  });

  it("with no speed on the board it still counts the feet, and draws no bar", () => {
    const { w } = setup({ movement_used: 10, monster_id: undefined });
    expect(w.get("[data-testid=turn-card-moving]").text()).toBe("Moved 10 ft · Speed unknown");
    expect(w.text()).not.toContain("Gilt: moved");
    expect(w.find("[role=img]").exists()).toBe(false);
  });

  it("Back to start is for a token that has moved, and asks the map to take the moves back", async () => {
    const { store, w } = setup();
    const back = () => w.findAll("button").find((b) => b.text() === "Back to start")!;
    expect(back().attributes("disabled")).toBeDefined();
    store.recordMove("Ogre", { x: 1, y: 1 }, 10);
    await w.vm.$nextTick();
    expect(back().attributes("disabled")).toBeUndefined();
    await back().trigger("click");
    expect(w.emitted("back-to-start")).toHaveLength(1);
  });

  it("says who is next to the turn-taker: the foe beside them, not the one across the room", async () => {
    const { w } = setup();
    // Goblin 3 stands at (5,3): the Large ogre at (3,3) covers x 3 to 5, so they touch.
    expect(w.get("[data-testid=turn-card-next-to]").text()).toBe("next to Goblin 3");
  });

  it("says nothing about neighbours when no foe is close", () => {
    const { store, w } = setup();
    store.combatants[1].position = { x: 12, y: 12 };
    return w.vm.$nextTick().then(() => expect(w.find("[data-testid=turn-card-next-to]").exists()).toBe(false));
  });

  it("taps mark the action, bonus action and reaction spent, and tap again takes them back", async () => {
    const { store, w } = setup();
    const chip = (label: string) => w.findAll("button").find((b) => b.text() === label || b.text() === `${label} used`)!;
    await chip("Action").trigger("click");
    await chip("Bonus action").trigger("click");
    await chip("Reaction").trigger("click");
    expect(store.combatants[0]).toMatchObject({ action_used: true, bonus_used: true, reactionUsed: true });
    expect(chip("Action").attributes("aria-pressed")).toBe("true");
    await chip("Action").trigger("click");
    await chip("Bonus action").trigger("click");
    expect(store.combatants[0]).toMatchObject({ action_used: false, bonus_used: false });
  });

  it("lists a character's attacks on the card, under their own name, not a pointer to the sheet", async () => {
    const pm = { id: "pm", level: 5, speed: 30, class_choices: {}, origin_grants: { species: null, background: null }, unspent_levels: 0, proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, conditions: [] } as unknown as PartyMember;
    const { w } = setup({ type: "player", party_member_id: "pm", monster_id: undefined }, [pm]);
    expect(w.get("[data-testid=pc-attacks]").text()).toBe("pm Ogre");
    expect(w.text()).not.toContain("on the full sheet");
  });

  // Bug caught: the card's attacks rolled without the combatant, so a poisoned character attacked at no disadvantage.
  it("hands the character's attacks the combatant, so its conditions bear on the roll", () => {
    const pm = { id: "pm", level: 5, speed: 30, class_choices: {}, origin_grants: { species: null, background: null }, unspent_levels: 0, proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, conditions: [] } as unknown as PartyMember;
    const { w } = setup({ type: "player", party_member_id: "pm", monster_id: undefined, conditions: [{ name: "Poisoned" }] }, [pm]);
    expect(w.get("[data-testid=pc-attacks-conditions]").text()).toBe("Poisoned");
  });

  it("describes a character by every class they hold, not the primary alone (#1284)", () => {
    const pm = { id: "pm", level: 7, speed: 30, class_choices: {}, origin_grants: { species: null, background: null }, unspent_levels: 0, proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, conditions: [] } as unknown as PartyMember;
    const row = (class_name: string, levels: number, is_primary: boolean, sort_order: number) => ({ party_member_id: "pm", class_name, levels, is_primary, sort_order });
    const turn = { type: "player" as const, party_member_id: "pm", monster_id: undefined };
    mocks.classes = [row("Fighter", 4, true, 0), row("Wizard", 3, false, 1)];
    expect(setup(turn, [pm]).w.get("[data-testid=turn-card-line]").text()).toContain("Fighter 4 / Wizard 3 · AC");
    mocks.classes = [row("Barbarian", 7, true, 0)];
    expect(setup(turn, [pm]).w.get("[data-testid=turn-card-line]").text()).toContain("Barbarian 7 · AC");
  });

  it("lists a monster's actions to roll, and sends a character to the full sheet for theirs", () => {
    expect(setup().w.get("[data-testid=actions]").text()).toBe("Actions");
    const { store, w } = setup();
    store.combatants[0] = c("Ogre", { initiative: 20, type: "player", party_member_id: "pm", monster_id: undefined });
    return w.vm.$nextTick().then(() => {
      expect(w.find("[data-testid=actions]").exists()).toBe(false);
      expect(w.text()).toContain("Their attacks and spells are on the full sheet.");
    });
  });

  it("Enlarge or Reduce sets the size for the fight, and 'own size' puts it back", async () => {
    const { store, w } = setup();
    const select = w.get("select[aria-label='Size for this fight']");
    await select.setValue("huge");
    expect(store.combatants[0].size_override).toBe("huge");
    await select.setValue("");
    expect(store.combatants[0].size_override).toBeNull();
  });

  it("tells the DM where damage lands and who the card moves to on Next turn, and Next turn hands over", async () => {
    const { store, w } = setup();
    expect(w.get("[data-testid=turn-card-handoff]").text()).toBe(
      "Damage and healing land on whoever is selected on the map or in the list, not only on Ogre. Next turn moves the card to Goblin 3.",
    );
    await w.findAll("button").find((b) => b.text() === "Next turn")!.trigger("click");
    expect(store.activeCombatant?.instance_id).toBe("Goblin 3");
  });

  it("names a late roller above the actor as who the card moves to, not the creature below", async () => {
    const { store, w } = setup({ acted_round: 1 });
    store.combatants = store.combatants.map((x) => (x.instance_id === "Mira" ? { ...x, initiative: 25 } : x));
    store.activeIndex = 1;
    await w.vm.$nextTick();
    expect(w.get("[data-testid=turn-card-handoff]").text()).toContain("Next turn moves the card to Mira.");
  });

  it("fails if the card's Pin does nothing, or does not show that it is held", async () => {
    const { w } = setup();
    const pin = w.get("[data-testid=turn-card-pin]");
    expect(pin.attributes("aria-pressed")).toBe("false");
    await pin.trigger("click");
    expect(w.emitted("toggle-pin")).toHaveLength(1);
    await w.setProps({ pinned: true });
    expect(pin.attributes("aria-pressed")).toBe("true");
  });

  it("opens the full sheet on request", async () => {
    const { w } = setup();
    await w.findAll("button").find((b) => b.text() === "Open the full sheet")!.trigger("click");
    expect(w.emitted("open-sheet")).toHaveLength(1);
  });

  it("fails if the active monster's card has no Run this turn for me above its actions", () => {
    const { w } = setup();
    expect(w.text()).toContain("Run this turn for me");
  });

  it("fails if a party-side creature with a stat block is offered Run this turn for me", () => {
    const { w } = setup({ type: "player" });
    expect(w.text()).not.toContain("Run this turn for me");
  });

  // Bug caught: the turn's saves were read for the selected creature, not the one whose turn it is, so they showed on the wrong card.
  it("reads the turn's saves for the active combatant, not for whoever is selected", () => {
    const { w } = setup();
    expect(mocks.turn.input?.combatant()?.instance_id).toBe("Ogre");
    expect(w.find("[data-testid=turn-save-prompts]").exists()).toBe(false);
  });

  // Bug caught: a save the active creature owes at the start of its turn never showed up on the DM's card, or could not be rolled from it.
  it("lists the saves the active creature owes, and rolls the one tapped", async () => {
    mocks.turn.prompts = { start: [{ key: "a", ability: "con", dc: 13, from: "Cold: Frozen", onFail: [] }], end: [] };
    const { w } = setup();
    expect(w.get("[data-testid=turn-start-saves]").text()).toContain("Constitution save, DC 13, from Cold: Frozen");
    await w.get("[data-testid=turn-start-saves]").findAll("button").find((b) => b.text() === "Roll")!.trigger("click");
    expect(mocks.turn.roll).toHaveBeenCalledWith(expect.objectContaining({ key: "a" }));
  });

  // #1437: the panel opened on one creature's attack stayed open on the next turn, and its first roll spent that entry.
  it("fails if a resolve panel opened on one turn is still open on the next creature's", async () => {
    const attack = (name: string) => ({
      name, description: name,
      structured: { kind: "attack" as const, source: "manual" as const, attack: { delivery: "melee" as const, bonus: 4, reach: 5, hit: [{ dice: "1d6", type: "slashing" as const }] } },
    });
    const { store, w } = setup({}, [], { RunnerResolvePanel: { template: "<div data-testid='resolve' />" } }, [
      { ...ogre, stat_block: { speed: "30 ft.", actions: [attack("Greatclub")], bonus_actions: [] } },
      { ...ogre, id: "wolf", stat_block: { speed: "40 ft.", actions: [attack("Bite")], bonus_actions: [] } },
    ] as unknown as Monster[]);
    store.combatants = [c("Ogre", { initiative: 20 }), c("Wolf", { initiative: 12, monster_id: "wolf" })];
    await w.vm.$nextTick();
    await w.get("[data-testid=use-Greatclub-Attack]").trigger("click");
    expect(w.find("[data-testid=resolve]").exists()).toBe(true);
    store.activeIndex = 1;
    await w.vm.$nextTick();
    expect(w.find("[data-testid=use-Bite-Attack]").exists()).toBe(true);
    expect(w.find("[data-testid=resolve]").exists()).toBe(false);
  });
});

import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake());
import { ref } from "vue";
import RestDialog from "./RestDialog.vue";
import type { PartyMember } from "@/types/party.types";

const classes = vi.hoisted(() => ({ rows: undefined as unknown[] | undefined }));
const hpState = vi.hoisted(() => ({ known: true }));
const rule = vi.hoisted(() => ({ slow: false }));
vi.mock("@/composables/rules/useOptionalRules", async () => { const { computed } = await import("vue"); return { useIsRuleEnabled: (key: string) => computed(() => key === "slow_natural_healing" && rule.slow) }; });

vi.mock("@/composables/party/useHpMax", async () => { const kit = await import("@/test/hpMaxFake"); return kit.hpMaxFake({ features: [kit.TOUGHNESS], known: () => hpState.known }); });
vi.mock("@/composables/party/useCharacterClasses", () => ({
  useCharacterClasses: () => ({ data: ref(classes.rows), error: ref(null) }),
}));
const DICE: Record<string, number | null> = { Fighter: 10, Wizard: 6, Mystery: null };
vi.mock("@/composables/party/useClassHitDice", () => ({ useClassHitDice: () => ({ hitDieOf: (row: { class_name: string }) => DICE[row.class_name] }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: () => Promise.resolve({ total: 5 }) }) }));
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({ useMemberGrants: () => ({ granted: ref([]) }) }));
vi.mock("@/composables/party/useCharacterSpells", () => ({ useCharacterSpells: () => ({ data: ref([]) }) }));

const member = {
  id: "pm1", ruleset: "2014", con: 12, max_hp: 30, current_hp: 10, conditions: [], wildshapes_used: 0, wildshape_state: null, resources_used: {},
} as unknown as PartyMember;

/** A class row: its own die (by name, see DICE), levels and dice used. */
const cls = (id: string, class_name: string, levels: number, hit_dice_used = 0) => ({ id, class_name, levels, hit_dice_used, is_primary: id === "c1" });

function sleep() {
  const wrapper = mount(RestDialog, {
    props: { member, mode: "long", effectiveSpellSlots: [] },
    global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
  });
  return wrapper;
}

beforeEach(() => {
  classes.rows = undefined;
  hpState.known = true;
  rule.slow = false;
});

// #1291 wave 2: the hit dice total is the levels spent on the class rows, so it is 0 until they load. A long rest
// confirmed then had no dice to spend or give back, and read as a character with none.
describe("RestDialog before the class rows load", () => {
  it("does not let a long rest be confirmed, so no hit dice are written", async () => {
    const wrapper = sleep();
    const button = wrapper.findAll("button").find((b) => b.text() === "Sleep");
    expect(button?.attributes("disabled")).toBeDefined();
    await button?.trigger("click");
    expect(wrapper.emitted("confirm")).toBeUndefined();
  });

  // Bug caught: the dialog wrote the hit dice itself, and a refused rest still left them written.
  it("sends no dice to spend on a long rest", async () => {
    classes.rows = [cls("c1", "Fighter", 4, 2)];
    const wrapper = sleep();
    await wrapper.findAll("button").find((b) => b.text() === "Sleep")?.trigger("click");
    const [hitDice] = wrapper.emitted("confirm")?.[0] ?? [];
    expect(hitDice).toEqual({});
  });
});

// Bug caught: both editions were told half the dice came back, and a 2024 character was told it kept the rest spent.
describe("RestDialog long rest hit dice sentence", () => {
  const sentence = (ruleset: "2014" | "2024") => {
    classes.rows = [cls("c1", "Fighter", 4, 4)];
    return mount(RestDialog, {
      props: { member: { ...member, ruleset } as unknown as PartyMember, mode: "long", effectiveSpellSlots: [] },
      global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
    }).text();
  };
  it("gives half of a 2014 character's dice back (PHB 2014 Long Rest)", () => {
    expect(sentence("2014")).toMatch(/regain 2 expended hit\s+dice/);
  });
  it("gives every spent die back to a 2024 character (PHB 2024 Long Rest)", () => {
    expect(sentence("2024")).toMatch(/regain 4 expended hit\s+dice/);
  });
});

describe("RestDialog short rest hit dice per class", () => {
  const shortRest = () => mount(RestDialog, {
    props: { member, mode: "short", effectiveSpellSlots: [] },
    global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
  });
  const buttonWith = (w: ReturnType<typeof shortRest>, text: string) => w.findAll("button").find((b) => b.text().includes(text));

  // Bug caught: a Fighter / Wizard had one die button, the primary class's, for every die spent.
  it("offers one roll per class row with its own die, and spends from that row", async () => {
    classes.rows = [cls("c1", "Fighter", 3), cls("c2", "Wizard", 3)];
    const w = shortRest();
    expect(buttonWith(w, "Roll d10 Fighter")).toBeDefined();
    await buttonWith(w, "Roll d6 Wizard")?.trigger("click");
    await flushPromises();
    await buttonWith(w, "Finish Rest")?.trigger("click");
    expect(w.emitted("confirm")?.[0]?.[0]).toEqual({ c2: 1 });
    expect(w.text()).toContain("3 / 3 d10, 2 / 3 d6");
  });

  // Bug caught: a single class's button read differently from before ("Roll d10 Fighter"), where the class is no news.
  it("a single class keeps the plain label", () => {
    classes.rows = [cls("c1", "Fighter", 3)];
    expect(buttonWith(shortRest(), "Roll d10 (")).toBeDefined();
  });

  // Bug caught: a row with every die spent could still be rolled, and the server then refused the whole rest.
  it("disables the roll of a row with no dice left", () => {
    classes.rows = [cls("c1", "Fighter", 3, 3), cls("c2", "Wizard", 3)];
    const w = shortRest();
    expect(buttonWith(w, "Roll d10 Fighter")?.attributes("disabled")).toBeDefined();
    expect(buttonWith(w, "Roll d6 Wizard")?.attributes("disabled")).toBeUndefined();
  });

  // Bug caught: a class whose definition had not loaded was given a guessed die.
  it("offers no roll for a row whose definition has not loaded", () => {
    classes.rows = [cls("c1", "Mystery", 2)];
    expect(buttonWith(shortRest(), "Roll d")).toBeUndefined();
  });
});

// A long rest heals to the maximum the rules give (30 hit dice + 5 Dwarven Toughness), never to the stored 30; and a character at
// 2014 Exhaustion 4 first falls to level 3, which no longer halves the maximum, so it heals to the whole 35, not to the halved 17.
describe("RestDialog hit points", () => {
  async function longRest(conditions: unknown[]) {
    classes.rows = [cls("c1", "Fighter", 4)];
    const wrapper = mount(RestDialog, {
      props: { member: { ...member, conditions } as unknown as PartyMember, mode: "long", effectiveSpellSlots: [] },
      global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
    });
    await wrapper.findAll("button").find((b) => b.text() === "Sleep")?.trigger("click");
    return { wrapper, confirmed: wrapper.emitted("confirm")?.[0] };
  }

  it("shows the composed maximum, and the one it will have once Exhaustion eases", async () => {
    expect((await longRest([])).wrapper.text()).toMatch(/\/\s*35/);
    expect((await longRest([{ name: "Exhaustion", level: 4 }])).wrapper.text()).toMatch(/\/\s*35/);
    expect((await longRest([{ name: "Exhaustion", level: 5 }])).wrapper.text()).toMatch(/\/\s*17/);
  });

  // Bug caught: hit points worked out before the rest moved a tracker that changes the maximum.
  it("asks for full healing and leaves the number to the rest", async () => {
    const { confirmed } = await longRest([]);
    expect(confirmed?.[1]).toBe("full");
  });
});

// A long rest writes the maximum into the current hit points: before the features and gear load that is only the hit dice part.
describe("RestDialog before the maximum is known", () => {
  it("does not let a rest be confirmed", async () => {
    classes.rows = [cls("c1", "Fighter", 4)];
    hpState.known = false;
    const wrapper = sleep();
    const button = wrapper.findAll("button").find((b) => b.text() === "Sleep");
    expect(button?.attributes("disabled")).toBeDefined();
    await button?.trigger("click");
    expect(wrapper.emitted("confirm")).toBeUndefined();
  });
});

// The long rest summary promises "All class resources restored"; it must not promise it to a character that spent none.
describe("RestDialog class resources line", () => {
  const linesOf = (resources_used: PartyMember["resources_used"]) => mount(RestDialog, {
    props: { member: { ...member, resources_used } as unknown as PartyMember, mode: "long", effectiveSpellSlots: [] },
    global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
  }).text();

  it("is shown when a use is spent", () => {
    expect(linesOf({ ki_points: { used: 2, rest: "short" } })).toContain("All class resources");
  });

  // Bug caught: the line was shown for any stored pool, so a character with Ki it never spent was told it was restored.
  it("is not shown when nothing is spent", () => {
    expect(linesOf({})).not.toContain("All class resources");
  });
});

// Slow Natural Healing (DMG, #911 wave 10b): a long rest heals nothing by itself; its hit dice are spent as a short rest's are.
describe("RestDialog under Slow Natural Healing", () => {
  const sleepSlow = (over: Record<string, unknown> = {}, mode: "short" | "long" = "long") => {
    classes.rows = [cls("c1", "Fighter", 4, 2)];
    return mount(RestDialog, {
      props: { member: { ...member, ...over } as unknown as PartyMember, mode, effectiveSpellSlots: [] },
      global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
    });
  };
  const button = (w: ReturnType<typeof sleepSlow>, text: string) => w.findAll("button").find((b) => b.text().includes(text));

  // Bug caught: the rule on, and the long rest still promising full hit points and offering no dice.
  it("says the rest gives no hit points itself and offers the hit dice roll", () => {
    rule.slow = true;
    const w = sleepSlow();
    expect(w.text()).toContain("You regain no hit points from the rest itself.");
    expect(w.text()).not.toContain("Full HP restored");
    expect(button(w, "Roll d10")).toBeDefined();
  });

  // Bug caught: the rule off changing a long rest (dice offered, or the full-heal line gone).
  it("leaves a long rest as it was when the rule is off", () => {
    const w = sleepSlow();
    expect(w.text()).toContain("Full HP restored");
    expect(w.text()).not.toContain("no hit points from the rest itself");
    expect(button(w, "Roll d10")).toBeUndefined();
  });

  // Bug caught: the dice spent at the end of a long rest healing nothing, or the rest still healing "full".
  it("heals only what the dice gave, and sends the dice spent", async () => {
    rule.slow = true;
    const w = sleepSlow();
    await button(w, "Roll d10")?.trigger("click");
    await flushPromises();
    await button(w, "Sleep")?.trigger("click");
    const [hitDice, healing] = w.emitted("confirm")?.[0] ?? [];
    expect(hitDice).toEqual({ c1: 1 });
    expect(healing).toBe(5);
  });

  // Bug caught: a rest with no dice rolled still reading as a full heal.
  it("heals nothing when no die was rolled", async () => {
    rule.slow = true;
    const w = sleepSlow();
    await button(w, "Sleep")?.trigger("click");
    const [hitDice, healing] = w.emitted("confirm")?.[0] ?? [];
    expect(hitDice).toEqual({});
    expect(healing).toBe(0);
  });

  // Bug caught: the recovered-dice sentence counted dice before the rest spent them (4 levels, 2 used, 1 rolled: 2014 gives back half of 4).
  it("counts the dice given back after the ones spent", () => {
    rule.slow = true;
    expect(sleepSlow().text()).toMatch(/regain 2 expended hit\s+dice/);
  });
});

// Bug caught: a rest that recharged a wand saying nothing, so the player never learns what is back or how many are left.
describe("RestDialog items recharged", () => {
  const withRecharged = (recharged: { id: string; name: string; regained: number; left: number; max: number }[]) => mount(RestDialog, {
    props: { member, mode: null, effectiveSpellSlots: [], recharged },
    global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
  });

  it("lists each item with what it got back and what it has left", () => {
    const items = withRecharged([{ id: "i1", name: "Wand of Fireballs", regained: 4, left: 6, max: 7 }, { id: "i2", name: "Rod", regained: 1, left: 3, max: 7 }]).findAll("li").map((li) => li.text());
    expect(items).toEqual(["✓ Wand of Fireballs: +4 charges (6 left)", "✓ Rod: +1 charge (3 left)"]);
  });

  it("lists nothing when no item was recharged", () => {
    expect(withRecharged([]).findAll("li")).toHaveLength(0);
  });
});

// Bug caught: the slots the sheet hands the dialog ignored, so a caster is told nothing comes back.
describe("RestDialog spell slots line", () => {
  it("is shown when a slot is spent", () => {
    const text = mount(RestDialog, {
      props: { member, mode: "long", effectiveSpellSlots: [{ level: 1, max: 2, used: 1, pool: "spellcasting", recovery: "long" }] },
      global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
    }).text();
    expect(text).toContain("All spell slots restored");
  });
});

// The short rest's list is the same source as the long one's and the Hearth card's.
describe("RestDialog short rest list", () => {
  const short = (over: Record<string, unknown>) => mount(RestDialog, {
    props: { member: { ...member, ...over } as unknown as PartyMember, mode: "short", effectiveSpellSlots: [] },
    global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
  }).text();

  // Bug caught: a short rest's dialog silent about the pool it is about to give back.
  it("names the pool a short rest gives back", () => {
    const text = short({ resources_used: { second_wind: { used: 1, rest: "short" } } });
    expect(text).toContain("Second Wind restored");
    expect(text).not.toContain("Nothing to recover");
  });

  // Bug caught: an empty list reading as an unfinished one.
  it("says there is nothing to recover when nothing is spent", () => {
    expect(short({})).toContain("Nothing to recover.");
  });
});

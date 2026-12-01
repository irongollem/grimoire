import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import RestDialog from "./RestDialog.vue";
import type { PartyMember } from "@/types/party.types";

const classes = vi.hoisted(() => ({ rows: undefined as unknown[] | undefined }));
const hpState = vi.hoisted(() => ({ known: true }));

vi.mock("@/composables/party/useHpMax", async () => { const kit = await import("@/test/hpMaxFake"); return kit.hpMaxFake({ features: [kit.TOUGHNESS], known: () => hpState.known }); });
vi.mock("@/composables/party/useCharacterClasses", () => ({
  useCharacterClasses: () => ({ data: ref(classes.rows), error: ref(null) }),
}));
vi.mock("@/composables/party/useClassHitDice", () => ({ useClassHitDice: () => ({ hitDieOf: () => 8 }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ roll: vi.fn() }) }));
vi.mock("@/composables/player/useWildshapeDruid", () => ({
  useWildshapeDruid: () => ({ rules: ref({ shortRestRegain: "all" }) }),
}));

const member = {
  id: "pm1", con: 12, max_hp: 30, current_hp: 10, hit_dice_remaining: 2, conditions: [], wildshapes_used: 0, wildshape_state: null, resources_used: {},
} as unknown as PartyMember;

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
});

// #1291 wave 2: the hit dice total is the levels spent on the class rows, so it is 0 until they load. A long rest
// confirmed then wrote hit_dice_remaining = min(0, ...) and took every hit die away.
describe("RestDialog before the class rows load", () => {
  it("does not let a long rest be confirmed, so no hit dice are written", async () => {
    const wrapper = sleep();
    const button = wrapper.findAll("button").find((b) => b.text() === "Sleep");
    expect(button?.attributes("disabled")).toBeDefined();
    await button?.trigger("click");
    expect(wrapper.emitted("confirm")).toBeUndefined();
  });

  it("recovers half the spent levels' dice once they have loaded", async () => {
    // Fighter 4 with 2 of 4 dice left: a long rest gives back max(1, floor(4 / 2)) = 2 (PHB 2014 "Long Rest").
    classes.rows = [{ id: "c1", levels: 4, is_primary: true }];
    const wrapper = sleep();
    await wrapper.findAll("button").find((b) => b.text() === "Sleep")?.trigger("click");
    expect(wrapper.emitted("confirm")?.[0]?.[0]).toMatchObject({ hit_dice_remaining: 4 });
  });
});

// A long rest heals to the maximum the rules give (30 hit dice + 5 Dwarven Toughness), never to the stored 30; and a character at
// 2014 Exhaustion 4 first falls to level 3, which no longer halves the maximum, so it heals to the whole 35, not to the halved 17.
describe("RestDialog hit points", () => {
  async function longRest(conditions: unknown[]) {
    classes.rows = [{ id: "c1", levels: 4, is_primary: true }];
    const wrapper = mount(RestDialog, {
      props: { member: { ...member, conditions } as unknown as PartyMember, mode: "long", effectiveSpellSlots: [] },
      global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
    });
    await wrapper.findAll("button").find((b) => b.text() === "Sleep")?.trigger("click");
    return wrapper.emitted("confirm")?.[0]?.[0];
  }

  it("heals to the composed maximum", async () => {
    expect(await longRest([])).toMatchObject({ current_hp: 35 });
  });

  it("heals to the maximum it will have once Exhaustion eases", async () => {
    expect(await longRest([{ name: "Exhaustion", level: 4 }])).toMatchObject({ current_hp: 35 });
    expect(await longRest([{ name: "Exhaustion", level: 5 }])).toMatchObject({ current_hp: 17 });
  });
});

// A long rest writes the maximum into the current hit points: before the features and gear load that is only the hit dice part.
describe("RestDialog before the maximum is known", () => {
  it("does not let a rest be confirmed", async () => {
    classes.rows = [{ id: "c1", levels: 4, is_primary: true }];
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

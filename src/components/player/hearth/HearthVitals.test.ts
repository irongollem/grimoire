import { mount, RouterLinkStub } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import HearthVitals from "./HearthVitals.vue";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/composables/party/useMemberVitals", async () => {
  const vue = await import("vue");
  return {
    useMemberVitals: () => ({
      wildshape: vue.ref(null),
      armorClass: vue.ref(18),
      initiative: vue.ref(1),
      speed: vue.ref({ walk: "25", others: null, tip: "" }),
      passivePerception: vue.ref(12),
      hp: vue.ref({ current: 27, max: 31, temp: 0, pct: 87, tempPct: 0, textClass: "", barClass: "", tip: "" }),
    }),
  };
});

const RollWith = defineComponent({ name: "PlayerRollModeControl", props: ["creature", "rulings", "shown"], setup: () => () => h("div") });
const focus = vi.fn();
const Entry = defineComponent({ name: "PlayerHpControls", props: ["member", "wildshape", "intent"], emits: ["applied"], setup: (_, { expose }) => { expose({ focus }); return () => h("div"); } });
const Conditions = defineComponent({ name: "PlayerConditions", emits: ["roll"], setup: () => () => h("div") });

function mountVitals(member: Partial<PartyMember>) {
  const creature = ref({ name: "Bram" }).value;
  return mount(HearthVitals, {
    props: { member: { id: "pm-1", conditions: [], active_effects: [], ...member } as unknown as PartyMember, rolls: { creature: () => creature } as never },
    global: { stubs: { RouterLink: RouterLinkStub, PlayerRollModeControl: RollWith, PlayerConditions: Conditions, PlayerHpControls: Entry, transition: false } },
  });
}

describe("HearthVitals", () => {
  // #1437 y2: the choice is wanted before a roll, condition or not, and a DM's ruling must be named beside it.
  it("offers Roll with even without a condition, naming attacks, checks and the DM's ruling", () => {
    const wrapper = mountVitals({
      active_effects: [{ id: "e1", label: "High ground", source: "dm", ends: "next_roll", reason: "High ground", effects: [{ kind: "d20_mode", test: { roll: "any" }, mode: "advantage" }] }] as never,
    });
    const control = wrapper.findComponent(RollWith);
    expect(control.props("shown")).toEqual(["attack rolls", "ability checks"]);
    expect(control.props("creature")).toEqual({ name: "Bram" });
    expect(control.props("rulings").map((r: { mode: string }) => r.mode)).toEqual(["advantage"]);
  });

  it("hands a roll made from a condition up to the turn's toast", () => {
    const wrapper = mountVitals({ conditions: [{ name: "Poisoned" }] as never });
    wrapper.findComponent(Conditions).vm.$emit("roll", { total: 11 });
    expect(wrapper.emitted("roll")).toEqual([[{ total: 11 }]]);
  });

  // Bug caught: the amount boxes back on the card all the time (#1437 y2), an entry that opens for the wrong thing, or
  // one that cannot be put away.
  it("opens the amount entry from Damage or Heal, and closes it on the same button or once applied", async () => {
    const wrapper = mountVitals({});
    const entry = wrapper.findComponent(Entry);
    const open = () => (entry.element.parentElement as HTMLElement).style.display !== "none";
    const press = (label: string) => wrapper.findAll("button").find((b) => b.text() === label)!.trigger("click");

    expect(open()).toBe(false);
    await press("− Damage");
    expect([open(), entry.props("intent")]).toEqual([true, "damage"]);
    expect(focus).toHaveBeenCalled();
    await press("+ Heal");
    expect([open(), entry.props("intent")]).toEqual([true, "heal"]);
    await press("+ Heal");
    expect(open()).toBe(false);
    await press("− Damage");
    entry.vm.$emit("applied");
    await wrapper.vm.$nextTick();
    expect(open()).toBe(false);
  });

  // Bug caught: the Hearth left without its way to the rest of the sheet (maintainer, #1437).
  it("links to the full character sheet", () => {
    const link = mountVitals({}).findComponent(RouterLinkStub);
    expect([link.text(), link.props("to")]).toEqual(["Full character sheet", { name: "play-character" }]);
  });
});

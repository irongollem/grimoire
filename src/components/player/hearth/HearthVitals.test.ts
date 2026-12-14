import { mount } from "@vue/test-utils";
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
const Conditions = defineComponent({ name: "PlayerConditions", emits: ["roll"], setup: () => () => h("div") });

function mountVitals(member: Partial<PartyMember>) {
  const creature = ref({ name: "Bram" }).value;
  return mount(HearthVitals, {
    props: { member: { id: "pm-1", conditions: [], active_effects: [], ...member } as unknown as PartyMember, rolls: { creature: () => creature } as never },
    global: { stubs: { PlayerRollModeControl: RollWith, PlayerConditions: Conditions, PlayerHpControls: true, RouterLink: true } },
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
});

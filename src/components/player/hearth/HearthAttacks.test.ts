import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import HearthAttacks from "./HearthAttacks.vue";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/components/player/attacks/PlayerAttackList.vue", async () => {
  const vue = await import("vue");
  return {
    default: vue.defineComponent({
      name: "PlayerAttackList",
      props: ["member", "rolls", "features", "wildshapeMonster", "density"],
      emits: ["roll"],
      // Like the real list for a beast with nothing to roll: nothing but a comment node.
      setup: (props) => () => (props.wildshapeMonster?.name === "Frog" ? vue.createCommentVNode("") : vue.h("p", "Longsword")),
    }),
  };
});

function mountAttacks(beast: { name: string } | null = null) {
  const sheet = { rolls: { kind: "turn" }, beastMonster: ref(beast), onChildRoll: vi.fn() };
  const wrapper = mount(HearthAttacks, {
    props: { member: { id: "pm-1" } as PartyMember, features: {} as never, sheet: sheet as never },
  });
  return { wrapper, sheet };
}

describe("HearthAttacks", () => {
  it("gives the list the form worn, so a shaped druid is not offered their own weapons", () => {
    const { wrapper } = mountAttacks({ name: "Brown Bear" });
    const list = wrapper.findComponent({ name: "PlayerAttackList" });
    expect(list.props("wildshapeMonster")).toEqual({ name: "Brown Bear" });
    expect(list.props("density")).toBe("compact");
  });

  it("sends an attack to the turn's toast", () => {
    const { wrapper, sheet } = mountAttacks();
    wrapper.findComponent({ name: "PlayerAttackList" }).vm.$emit("roll", { total: 17 });
    expect(sheet.onChildRoll).toHaveBeenCalledWith({ total: 17 });
  });

  // The heading is hidden by a CSS selector on an empty list; anything else put in that wrapper would leave "Attacks" over nothing.
  it("leaves the list's wrapper empty, and so the section hidden, when the form has nothing to roll", () => {
    expect(mountAttacks({ name: "Frog" }).wrapper.find(".hearth-attack-list").element.matches(":empty")).toBe(true);
    expect(mountAttacks().wrapper.find(".hearth-attack-list").element.matches(":empty")).toBe(false);
  });
});

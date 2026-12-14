import { mount } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import HearthFeatures from "./HearthFeatures.vue";
import type { PartyMember } from "@/types/party.types";

const rows = vi.hoisted(() => ({ has: null as { value: boolean } | null }));

vi.mock("@/components/features/FeatureActionsCard.vue", async () => {
  const vue = await import("vue");
  return {
    default: vue.defineComponent({
      name: "FeatureActionsCard",
      props: ["member", "features", "rolls", "compact", "only"],
      emits: ["roll"],
      setup(_props, { expose }) {
        expose({ get hasRows() { return rows.has!.value; } });
        return () => vue.h("p", "Second Wind");
      },
    }),
  };
});

function mountFeatures(hasRows: boolean) {
  rows.has = ref(hasRows);
  return mount(HearthFeatures, {
    props: { member: { id: "pm-1" } as PartyMember, features: {} as never, rolls: {} as never },
    attachTo: document.body,
  });
}

describe("HearthFeatures", () => {
  it("shows no Features heading over nothing, and shows it once a row arrives", async () => {
    const wrapper = mountFeatures(false);
    await nextTick();
    expect(wrapper.find("section").isVisible()).toBe(false);
    rows.has!.value = true;
    await nextTick();
    expect(wrapper.find("section").isVisible()).toBe(true);
    wrapper.unmount();
  });

  it("asks the card for what has uses only, and passes its rolls up", () => {
    const wrapper = mountFeatures(true);
    const card = wrapper.findComponent({ name: "FeatureActionsCard" });
    expect(card.props("only")).toBe("uses");
    card.vm.$emit("roll", { total: 8 });
    expect(wrapper.emitted("roll")).toEqual([[{ total: 8 }]]);
    wrapper.unmount();
  });
});

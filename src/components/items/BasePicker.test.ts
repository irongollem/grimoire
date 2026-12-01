import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import BasePicker from "./BasePicker.vue";

vi.mock("@/composables/items/useItemsByIds", () => ({
  useItemsByIds: () => ({
    data: ref(
      new Map([
        ["srd_longsword", { id: "srd_longsword", name: "Longsword", image_url: "long.webp" }],
        ["srd_greatsword", { id: "srd_greatsword", name: "Greatsword", image_url: null }],
      ]),
    ),
  }),
}));

const bases = { items: [{ item: "srd_longsword" }, { item: "srd_greatsword", image_url: "great.webp" }] };
const mountIt = (props: Record<string, unknown>) =>
  mount(BasePicker, { props: { entryId: "srd_flame_tongue", bases, modelValue: "", ...props } });

describe("BasePicker", () => {
  it("names each base and emits the whole reference of the one chosen", async () => {
    // Fails on an emit of the bare base id: the reference must carry the entry.
    const w = mountIt({});
    const options = w.findAll("[data-testid=base-option]");
    expect(w.text()).toContain("Longsword");
    expect(w.text()).toContain("Greatsword");
    await options[1].setValue(true);
    expect(w.emitted("update:modelValue")?.[0]).toEqual(["srd_flame_tongue@srd_greatsword"]);
  });
  it("shows nothing for an entry without bases", () => {
    // Fails on an empty fieldset that still asks for a choice.
    expect(mountIt({ bases: null }).find("[data-testid=base-picker]").exists()).toBe(false);
  });
  it("offers Any base only when asked, as the bare entry", async () => {
    // Fails on an ingredient that cannot say "any base", and on a regular picker that offers it.
    expect(mountIt({}).find("[data-testid=base-any]").exists()).toBe(false);
    const w = mountIt({ anyOption: true });
    await w.get("[data-testid=base-any]").setValue(true);
    expect(w.emitted("update:modelValue")?.[0]).toEqual(["srd_flame_tongue"]);
  });
  it("prefers the entry's picture of a base over the base's own", () => {
    // Fails on a list that always shows the plain base art.
    const w = mountIt({});
    const srcs = w.findAll("img").map((i) => i.attributes("src"));
    expect(srcs).toContain("great.webp");
    expect(srcs).toContain("long.webp");
  });
});

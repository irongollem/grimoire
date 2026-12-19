import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import LookSection from "@/mapwright/components/LookSection.vue";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";

vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()),
  useIsMobile: () => ref(false),
}));

const recipe = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });

describe("LookSection", () => {
  it("restyles hand and paint by their stored values, not their labels (bug: \"Ink only\" sent as the paint)", async () => {
    const wrapper = mount(LookSection, { props: { recipe } });
    const press = (label: string) => wrapper.findAll("button").find((b) => b.text() === label)!.trigger("click");
    const other = recipe.paint === "ink" ? "Flat" : "Ink only";
    await press(other);
    expect(wrapper.emitted("restyle")).toEqual([[{ paint: other === "Flat" ? "flat" : "ink" }]]);
  });

  it("shuts every row while the screen is locked (bug: a restyle accepted while Keep is writing)", () => {
    const wrapper = mount(LookSection, { props: { recipe, disabled: true } });
    const rows = wrapper.findAll("button").filter((b) => b.text() !== "Look");
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.every((b) => b.attributes("disabled") !== undefined)).toBe(true);
  });
});

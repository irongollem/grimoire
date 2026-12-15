// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, ref } from "vue";

const h = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  reason: { value: "" },
  toastError: vi.fn(),
}));
vi.mock("@/composables/encounters/useEncounters", () => ({ useUpdateEncounter: () => ({ mutateAsync: h.mutateAsync, isPending: { value: false } }) }));
vi.mock("@/composables/encounters/useCombatExploration", async () => {
  const { computed } = await import("vue");
  return { useCombatExploration: () => ({ battleMapDisabledReason: computed(() => h.reason.value) }) };
});
vi.mock("@/composables/locations/useLocations", () => ({ useAllLocations: () => ({ data: ref([{ id: "l1", name: "Cellar" }, { id: "l2", name: "Keep" }]) }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: h.toastError, fromError: (_e: unknown, f: string) => f }) }));

import RunnerChooseMapDialog from "./RunnerChooseMapDialog.vue";

const Combobox = defineComponent({
  name: "EntityCombobox",
  props: ["modelValue", "options"],
  emits: ["update:modelValue"],
  template: "<div data-testid='combo' :data-value='modelValue' />",
});
const mountIt = (props: Record<string, unknown> = {}) =>
  mount(RunnerChooseMapDialog, { props: { open: true, encounterId: "e1", locationId: null, ...props }, global: { stubs: { EntityCombobox: Combobox, Teleport: true, Transition: false } } });

describe("RunnerChooseMapDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.reason.value = "";
    h.mutateAsync.mockResolvedValue({});
  });

  // Bug caught: picking a place only changed the picker and never linked the fight to it.
  it("writes the picked place to the encounter's location_id, and clearing writes null", async () => {
    const w = mountIt();
    w.findComponent(Combobox).vm.$emit("update:modelValue", "l1");
    await w.vm.$nextTick();
    expect(h.mutateAsync).toHaveBeenCalledWith({ id: "e1", update: { location_id: "l1" } });
    w.findComponent(Combobox).vm.$emit("update:modelValue", "");
    await w.vm.$nextTick();
    expect(h.mutateAsync).toHaveBeenLastCalledWith({ id: "e1", update: { location_id: null } });
  });

  // Bug caught: a place with no usable map looked linked and the DM was left with a blank screen and no why.
  it("shows the gate's reason under the picker for a chosen place that cannot be played", async () => {
    h.reason.value = "Line up the grid on this place's map first";
    const w = mountIt({ locationId: "l1" });
    expect(w.get("[data-testid=choose-map-reason]").text()).toBe("Line up the grid on this place's map first");
  });

  it("says nothing of a reason with no place chosen, whatever the gate says about that", () => {
    h.reason.value = "Link this encounter to a location to use the battle map";
    expect(mountIt().find("[data-testid=choose-map-reason]").exists()).toBe(false);
  });

  // Bug caught: a failed write was swallowed, leaving the picker showing a place the fight did not have.
  it("a failed save puts the picker back, says so, and does not close", async () => {
    h.mutateAsync.mockRejectedValue(new Error("denied"));
    const w = mountIt({ locationId: "l2" });
    w.findComponent(Combobox).vm.$emit("update:modelValue", "l1");
    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith("Could not link the fight to that place."));
    await w.vm.$nextTick();
    expect(w.findComponent(Combobox).attributes("data-value")).toBe("l2");
    expect(w.emitted("update:open")).toBeUndefined();
  });

  it("Done closes through the model and nothing else", async () => {
    const w = mountIt();
    await w.findAll("button").find((b) => b.text() === "Done")!.trigger("click");
    expect(w.emitted("update:open")).toEqual([[false]]);
  });
});

// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";

const loaded = ref(true);
vi.mock("@/composables/names/useNameCultures", () => ({
  useNameCultures: () => ({
    groups: ref([{ label: "Grimoire Names", cultures: [{ id: "coastal", name: "Coastal" }] }]),
    cultureById: (id: string) => (id === "coastal" ? { id, name: "Coastal" } : null),
    loaded,
  }),
}));

import NameCulturePicker from "./NameCulturePicker.vue";

const mountPicker = (modelValue: string | null) => mount(NameCulturePicker, { props: { modelValue, nullLabel: "Inherit (Automatic)" } });
const select = (w: ReturnType<typeof mountPicker>) => w.get("select").element as HTMLSelectElement;
const shown = (w: ReturnType<typeof mountPicker>) => select(w).selectedOptions[0]?.textContent;

describe("NameCulturePicker", () => {
  // Bug caught: a pinned culture still loading read as the null label, telling the DM the pin was gone.
  it("shows Loading… for a pin whose cultures are still on their way, never the Inherit line", () => {
    loaded.value = false;
    expect(shown(mountPicker("coastal"))).toBe("Loading…");
    loaded.value = true;
  });

  it("shows the pinned culture by name once loaded, and the null label with no pin", () => {
    loaded.value = true;
    const w = mountPicker("coastal");
    expect(shown(w)).toBe("Coastal");
    expect(w.text()).not.toContain("Loading…");
    expect(shown(mountPicker(null))).toBe("Inherit (Automatic)");
  });

  // Bug caught: no pin and still loading showing Loading… (nothing is pending for it).
  it("does not say Loading… when nothing is pinned", () => {
    loaded.value = false;
    expect(shown(mountPicker(null))).toBe("Inherit (Automatic)");
    loaded.value = true;
  });
});

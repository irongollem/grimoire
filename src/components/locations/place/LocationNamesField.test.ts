// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import LocationNamesField from "./LocationNamesField.vue";

const loaded = ref(true);
const known = new Map([["coastal", "Coastal"], ["pinned", "Highcairn"]]);
vi.mock("@/composables/names/useNameCultures", () => ({
  useNameCultures: () => ({
    groups: ref([{ label: "Grimoire Names", cultures: [{ id: "coastal", name: "Coastal" }, { id: "pinned", name: "Highcairn" }] }]),
    cultureById: (id: string) => (known.has(id) ? { id, name: known.get(id)! } : null),
    loaded,
  }),
}));

const place = (id: string, parent_id: string | null, name_culture_id: string | null = null) => ({ id, name: id.toUpperCase(), parent_id, name_culture_id });
const mountField = (props: Record<string, unknown>) =>
  mount(LocationNamesField, { props: { modelValue: null, parentId: null, places: [], name: "Saltmere", ...props } });
const options = (w: ReturnType<typeof mountField>) => w.findAll("option").map((o) => o.text());

describe("LocationNamesField", () => {
  // Bug caught: the Inherit line naming the place's own pin, or the wrong ancestor, so the DM is told something false about what blank does.
  it("says what blank inherits: the nearest ancestor's culture, by name", () => {
    const places = [place("coast", null, "pinned"), place("shire", "coast", "coastal"), place("quay", "shire")];
    expect(options(mountField({ places, parentId: "quay" }))[0]).toBe("Inherit (Coastal, from SHIRE)");
  });

  // Bug caught: a top-level place with nothing above it claiming an inheritance.
  it("says Automatic when nothing above pins one", () => {
    expect(options(mountField({ places: [place("coast", null)], parentId: "coast" }))[0]).toBe("Inherit (Automatic: by species, biome and era)");
  });

  // Bug caught: a parent cycle in the data hanging the form.
  it("survives a parent cycle", () => {
    const places = [place("a", "b"), place("b", "a")];
    expect(options(mountField({ places, parentId: "a" }))[0]).toBe("Inherit (Automatic: by species, biome and era)");
  });

  // Bug caught: a pin to a culture that is gone looking like a valid choice, or blanking silently so it cannot be seen.
  it("shows a pin to a culture that is no longer there as missing, and Inherit resets it to null", async () => {
    const w = mountField({ modelValue: "gone" });
    expect(options(w)).toContain("(missing culture)");
    expect((w.get("select").element as HTMLSelectElement).value).toBe("gone");
    await w.get("select").setValue("");
    expect(w.emitted("update:modelValue")?.[0]).toEqual([null]);
  });

  // Bug caught: a culture still being read counted as missing, flashing "(missing culture)" on every open.
  it("does not call a pin missing while the cultures are still loading", () => {
    loaded.value = false;
    expect(options(mountField({ modelValue: "gone" }))).not.toContain("(missing culture)");
    loaded.value = true;
  });

  // Bug caught: a picked culture emitted as the display name instead of its id.
  it("emits the culture's id", async () => {
    const w = mountField({});
    await w.get("select").setValue("coastal");
    expect(w.emitted("update:modelValue")?.[0]).toEqual(["coastal"]);
  });

  // Bug caught: the hint under the field naming no place, or still reading "this place" for a named one.
  it("names the place in its hint", () => {
    expect(mountField({}).text()).toContain("NPCs and names made for Saltmere start here. Places inside it inherit it.");
  });
});

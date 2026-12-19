import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useMapImportStore } from "@/stores/mapImport";
import AppButton from "@/components/common/controls/AppButton.vue";
import PlaceMapEmpty from "./PlaceMapEmpty.vue";
import type { Location, LocationType } from "@/types/location.types";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  openDrawing: vi.fn(),
  update: vi.fn(),
  toastError: vi.fn(),
  setBattleMap: vi.fn(),
  host: { value: null as { place: { name: string } } | null },
}));

vi.mock("@/mapwright/public/usePlaceMap", () => ({ useWindowHost: () => ({ host: mocks.host }) }));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/cartographer/public/composables/useOpenSiteDrawing", () => ({ useOpenSiteDrawing: () => ({ openDrawing: mocks.openDrawing }) }));
vi.mock("@/composables/locations/useLocations", () => ({ useUpdateLocation: () => ({ mutateAsync: mocks.update }) }));
vi.mock("@/composables/locations/usePlacePicture", () => ({
  usePlacePicture: () => ({ busy: ref(false), setBattleMap: mocks.setBattleMap }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.toastError, fromError: (e: unknown) => String(e) }) }));

const place: {
  id: string;
  name: string;
  location_type: LocationType;
  source_map_id: string | null;
  is_battle_map: boolean;
  map_url: string | null;
  map_motion: null;
  map_layer_url: string | null;
  map_recipe: null;
  plan_size: { cols: number; rows: number } | null;
} = {
  id: "ash", name: "Ashmouth", location_type: "tavern", source_map_id: null, is_battle_map: false, map_url: null, map_motion: null, map_layer_url: null, map_recipe: null, plan_size: null,
};

function mountCard(isSite: boolean, over: Partial<typeof place> = {}) {
  return mount(PlaceMapEmpty, { props: { location: { ...place, ...over } as unknown as Location, isSite } });
}
const press = (w: ReturnType<typeof mountCard>, label: string) =>
  w.findAllComponents(AppButton).find((b) => b.props("label") === label)!.vm.$emit("click");

beforeEach(() => {
  setActivePinia(createPinia());
  for (const m of Object.values(mocks)) if ("mockReset" in m) m.mockReset();
  mocks.openDrawing.mockResolvedValue(undefined);
  mocks.host.value = null;
  mocks.update.mockResolvedValue({});
});

// #1125 frame 04: "<Name> has no map." with three ways to start, each into the full-screen editor.
describe("PlaceMapEmpty", () => {
  it("names the place that has no map", () => {
    expect(mountCard(true).text()).toContain("Ashmouth has no map.");
  });

  it("Draw one makes the site's drawing first, then opens the editor on it", async () => {
    const w = mountCard(true);
    press(w, "Draw one");
    await flushPromises();
    expect(mocks.openDrawing).toHaveBeenCalledWith(expect.objectContaining({ id: "ash" }));
    expect(mocks.push).toHaveBeenCalledWith("/locations/ash/map?layer=drawing");
    expect(mocks.openDrawing.mock.invocationCallOrder[0]).toBeLessThan(mocks.push.mock.invocationCallOrder[0]!);
  });

  it("Bring a map takes a file and goes to Bring with this place as where it lives, writing nothing yet", async () => {
    const w = mountCard(true);
    const file = new File(["x"], "ashmouth_30x20.webp", { type: "image/webp" });
    const input = w.get('input[type="file"]');
    Object.defineProperty(input.element, "files", { value: [file] });
    await input.trigger("change");
    expect(mocks.push).toHaveBeenCalledWith("/cartographer/bring");
    expect(useMapImportStore().file).toBe(file);
    expect(useMapImportStore().targetPlaceId).toBe("ash");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.openDrawing).not.toHaveBeenCalled();
  });

  it("Blank grid sets a 30 by 20 plan, then opens the editor on the Plan", async () => {
    const w = mountCard(true);
    press(w, "Blank grid");
    await flushPromises();
    expect(mocks.update).toHaveBeenCalledWith({ id: "ash", update: { plan_size: { cols: 30, rows: 20 } } });
    expect(mocks.push).toHaveBeenCalledWith("/locations/ash/map?layer=zoning");
    expect(mocks.update.mock.invocationCallOrder[0]).toBeLessThan(mocks.push.mock.invocationCallOrder[0]!);
  });

  it("stays on the tab, and says why, when the setup write fails", async () => {
    mocks.update.mockRejectedValue(new Error("denied"));
    const w = mountCard(true);
    press(w, "Blank grid");
    await flushPromises();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledTimes(1);
  });

  it("a dropped file goes to Bring with the place locked as its home, instead of being lost", async () => {
    const w = mountCard(false);
    const file = new File(["x"], "daggerford.png", { type: "image/png" });
    await w.get("section").trigger("drop", { dataTransfer: { files: [file] } });
    expect(mocks.push).toHaveBeenCalledWith("/cartographer/bring");
    expect(useMapImportStore().file).toBe(file);
    expect(useMapImportStore().targetPlaceId).toBe("ash");
  });

  it("choosing nothing in the file dialog does nothing", async () => {
    const w = mountCard(true);
    await w.get('input[type="file"]').trigger("change");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("a drop with no file in it does nothing", async () => {
    const w = mountCard(true);
    await w.get("section").trigger("drop", { dataTransfer: { files: [] } });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("says a battle map is why the Atlas shows nothing", () => {
    expect(mountCard(false, { is_battle_map: true }).text()).toContain("battle map");
  });

  // A battle map is the one non-site place with a full-screen editor left: the Cartographer workbench.
  it("offers a battle map its own editor, on the Base image", async () => {
    const w = mountCard(false, { is_battle_map: true });
    press(w, "Edit battle map");
    await flushPromises();
    expect(mocks.push).toHaveBeenCalledWith("/locations/ash/map?layer=base");
  });

  it("offers a battle map the way back into the Atlas, by unflagging it", () => {
    const w = mountCard(false, { is_battle_map: true });
    press(w, "Show it in the Atlas");
    expect(mocks.setBattleMap).toHaveBeenCalledWith(false);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("offers an ordinary place neither battle-map action, and no editor", () => {
    const labels = mountCard(false).findAllComponents(AppButton).map((b) => b.props("label"));
    expect(labels).toEqual(["Bring a map"]);
  });

  const buttons = (over: Partial<typeof place>) =>
    mountCard(false, over).findAllComponents(AppButton).map((b) => [b.props("label"), b.props("variant")]);

  it.each(["town", "village", "city", "district", "world", "continent"] as const)(
    "offers a %s a rolled map first, and Bring steps back (bug: no way into Mapwright from a bare town)",
    async (location_type) => {
      expect(buttons({ location_type })).toEqual([["Roll a map", "primary"], ["Bring a map", "outline"]]);
      const w = mountCard(false, { location_type });
      press(w, "Roll a map");
      expect(mocks.push).toHaveBeenCalledWith("/locations/ash/generate");
    },
  );

  it.each([
    ["tavern", {}],
    ["room", { location_type: "room" }],
    ["town with a Drawing", { location_type: "town", map_layer_url: "https://x/d.png" }],
    ["town with a Plan", { location_type: "town", plan_size: { cols: 2, rows: 2 } }],
  ] as const)("offers a %s only Bring, as primary (bug: a rolled map over the wrong place or over work)", (_name, over) => {
    expect(buttons(over)).toEqual([["Bring a map", "primary"]]);
  });

  it.each(["none", "search", "all"])("offers Roll a map with the campaign's AI at '%s' (bug: a free feature hidden as if it were AI)", async (ai_level) => {
    const { useCampaignStore } = await import("@/stores/campaign");
    useCampaignStore().$patch({ activeCampaign: { id: "c", ai_level } } as never);
    expect(buttons({ location_type: "town" }).map(([label]) => label)).toContain("Roll a map");
    expect(mountCard(false, { location_type: "town" }).text()).not.toMatch(/generat/i);
  });

  it("offers a battle map no generator (bug: a generated town replaces a fight's map)", () => {
    expect(buttons({ location_type: "town", is_battle_map: true }).map(([label]) => label)).not.toContain("Roll a map");
  });

  it("offers an ancestor's map only where there is one to look at", () => {
    // Bug: a window offered under an ancestor that was never rolled, which keeps a window onto nothing.
    const has = () => mountCard(false, { location_type: "district" }).text().includes("Show this part of Harmere's map");
    expect(has()).toBe(false);
    mocks.host.value = { place: { name: "Harmere" } };
    expect(has()).toBe(true);
  });
});

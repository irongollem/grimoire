import { createPinia, setActivePinia } from "pinia";
import { effectScope, ref, shallowRef } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNoMapActions } from "./useNoMapActions";
import { useMapImportStore } from "@/stores/mapImport";
import type { Location } from "@/types/location.types";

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
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.toastError, fromError: String }) }));

const base = {
  id: "ash", location_type: "tavern", source_map_id: null, is_battle_map: false, map_layer_url: null, plan_size: null,
} as unknown as Location;
const actions = (over: Partial<Location> = {}) => {
  const place = shallowRef<Location | null>({ ...base, ...over });
  return effectScope().run(() => useNoMapActions(place))!;
};

beforeEach(() => {
  setActivePinia(createPinia());
  for (const m of Object.values(mocks)) if ("mockReset" in m) m.mockReset();
  mocks.openDrawing.mockResolvedValue(undefined);
  mocks.update.mockResolvedValue({});
  mocks.host.value = null;
});

// #1125 frame 04, now the offers of #1460.
describe("useNoMapActions", () => {
  it("Draw makes the site's drawing first, then opens the editor on it", async () => {
    await actions().draw();
    expect(mocks.openDrawing).toHaveBeenCalledWith(expect.objectContaining({ id: "ash" }));
    expect(mocks.push).toHaveBeenCalledWith("/locations/ash/map?layer=drawing");
    expect(mocks.openDrawing.mock.invocationCallOrder[0]).toBeLessThan(mocks.push.mock.invocationCallOrder[0]!);
  });

  it("Blank grid sets a 30 by 20 plan before opening the Plan", async () => {
    await actions().blankGrid();
    expect(mocks.update).toHaveBeenCalledWith({ id: "ash", update: { plan_size: { cols: 30, rows: 20 } } });
    expect(mocks.push).toHaveBeenCalledWith("/locations/ash/map?layer=zoning");
    expect(mocks.update.mock.invocationCallOrder[0]).toBeLessThan(mocks.push.mock.invocationCallOrder[0]!);
  });

  it("stays put and says why when the setup write fails", async () => {
    mocks.update.mockRejectedValue(new Error("denied"));
    await actions().blankGrid();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledTimes(1);
  });

  it("Bring holds the file with this place as its home, writing nothing", () => {
    const file = new File(["x"], "a.png");
    actions().bring(file);
    expect(useMapImportStore().file).toBe(file);
    expect(useMapImportStore().targetPlaceId).toBe("ash");
    expect(mocks.push).toHaveBeenCalledWith("/cartographer/bring");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("acts on a battle map: its editor on the Base image, or back into the Atlas", async () => {
    const of = actions({ is_battle_map: true });
    await of.editBattleMap();
    expect(mocks.push).toHaveBeenCalledWith("/locations/ash/map?layer=base");
    void of.showInAtlas();
    expect(mocks.setBattleMap).toHaveBeenCalledWith(false);
  });

  it.each([
    ["a town", { location_type: "town" }, true],
    ["a tavern", {}, false],
    ["a battle map town (bug: a generated town replaces a fight's map)", { location_type: "town", is_battle_map: true }, false],
    ["a town with a Drawing (bug: a rolled map over work)", { location_type: "town", map_layer_url: "https://x/d.png" }, false],
  ] as const)("offers %s a roll: %s", (_name, over, offered) => {
    expect(actions(over as Partial<Location>).offersRoll.value).toBe(offered);
  });

  it("Roll opens the map maker on this place", () => {
    actions().roll();
    expect(mocks.push).toHaveBeenCalledWith(expect.stringMatching(/\/generate$/));
  });

  it("offers no window on a battle map", () => {
    mocks.host.value = { place: { name: "Harmere" } };
    expect(actions({ location_type: "district" }).windowHost.value).not.toBeNull();
    expect(actions({ location_type: "district", is_battle_map: true }).windowHost.value).toBeNull();
  });
});

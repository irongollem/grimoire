// @vitest-environment happy-dom
import { effectScope, nextTick, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Location, MapPin } from "@/types/location.types";

const mocks = vi.hoisted(() => ({ create: vi.fn(), canCreate: true, quota: false, push: vi.fn(), toastError: vi.fn() }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/composables/locations/useLocations", () => ({ useCreateLocation: () => ({ mutateAsync: mocks.create, isPending: { value: false } }) }));
vi.mock("@/composables/billing/useCreateGate", async () => {
  const { ref: r } = await import("vue");
  const showPaywall = r(false);
  return { useCreateGate: () => ({ canCreate: { get value() { return mocks.canCreate; } }, showPaywall, gateQuotaError: () => { if (mocks.quota) showPaywall.value = true; return mocks.quota; } }) };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.toastError, fromError: () => "failed" }) }));

import { useLocationsUiStore } from "@/stores/ui/locations";
import { useAtlasNewPlace } from "./useAtlasNewPlace";

const town = { id: "town", name: "Redbrook", location_type: "town" } as Location;

function setup(over: { canPin?: boolean; place?: Location | null } = {}) {
  const select = vi.fn();
  const pins = ref<MapPin[]>([]);
  const place = ref<Location | null>(over.place === undefined ? town : over.place);
  const scope = effectScope();
  const np = scope.run(() => useAtlasNewPlace({ place, canPin: ref(over.canPin ?? true), pins, select }))!;
  return { np, select, pins, ui: useLocationsUiStore(), place };
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  mocks.canCreate = true;
  mocks.quota = false;
  mocks.create.mockResolvedValue({ id: "new", name: "Tanner's yard", location_type: "building", image_url: null });
});

describe("useAtlasNewPlace", () => {
  // Bug: a map that takes pins going straight to the name, so "Place inside" never asks where it stands.
  it("asks for a click first on a map that takes pins, and goes to the name where there is nothing to click", async () => {
    const own = setup();
    own.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    expect(own.np.step.value).toBe("aim");
    for (const other of [setup({ canPin: false }), setup({ place: { ...town, id: "other" } })]) {
      other.ui.atlasNewPlace = { parentId: "town" };
      await nextTick();
      expect(other.np.step.value).toBe("name");
    }
  });

  // Bug: the place written without its pin, the pin without the place, or the new place not shown.
  it("writes the place inside the parent with the pin at the click, and shows it", async () => {
    const s = setup();
    s.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    s.np.pick({ x: 0.3, y: 0.7 }, { x: 10, y: 20 });
    await s.np.create("  Tanner's yard ", "building");
    expect(mocks.create).toHaveBeenCalledWith({ name: "Tanner's yard", location_type: "building", parent_id: "town" });
    expect(s.pins.value).toEqual([expect.objectContaining({ child_location_id: "new", x: 0.3, y: 0.7 })]);
    expect(s.select).toHaveBeenCalledWith("new");
    expect(s.ui.atlasNewPlace).toBeNull();
  });

  // Bug: "No pin" still pinning at the last click.
  it("writes no pin after No pin", async () => {
    const s = setup();
    s.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    s.np.skipPin();
    await s.np.create("Tanner's yard", "building");
    expect(s.pins.value).toEqual([]);
    expect(s.select).toHaveBeenCalledWith("new");
  });

  // Bug: a free-tier account creating past the cap, or the paywall raised and the place shown anyway.
  it("opens the paywall at the cap, both before the slip and when the server refuses", async () => {
    mocks.canCreate = false;
    const capped = setup();
    capped.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    expect(capped.np.showPaywall.value).toBe(true);
    expect(capped.np.step.value).toBeNull();

    mocks.canCreate = true;
    mocks.quota = true;
    mocks.create.mockRejectedValue(new Error("quota_exceeded"));
    const s = setup();
    s.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    s.np.skipPin();
    await s.np.create("Tanner's yard", "building");
    expect(s.select).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  // Bug: a blank name written as a place.
  it("does not create with a blank name", async () => {
    const s = setup();
    s.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    await s.np.create("   ", "building");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  // Bug: the type preset (a store) ignored, or the default not the one for the parent.
  it("presets the type from the request, else from the parent", async () => {
    const s = setup();
    s.ui.atlasNewPlace = { parentId: "town", type: "store" };
    await nextTick();
    expect(s.np.startType.value).toBe("store");
    s.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    expect(s.np.startType.value).toBe("building");
  });

  // Bug: Full form dropping the parent, or leaving the request armed.
  it("opens the full form under the same parent", async () => {
    const s = setup();
    s.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    s.np.fullForm();
    expect(mocks.push).toHaveBeenCalledWith("/locations/new?parent=town&type=building");
    expect(s.ui.atlasNewPlace).toBeNull();
  });

  // Bug: Full form sending the default type instead of the preset one.
  it("carries the preset type to the full form", async () => {
    const s = setup();
    s.ui.atlasNewPlace = { parentId: "town", type: "store" };
    await nextTick();
    s.np.fullForm();
    expect(mocks.push).toHaveBeenCalledWith("/locations/new?parent=town&type=store");
  });

  // Bug: a half-made place surviving a move to another place.
  it("drops the request when the table moves on", async () => {
    const s = setup();
    s.ui.atlasNewPlace = { parentId: "town" };
    await nextTick();
    s.place.value = { ...town, id: "elsewhere" };
    await nextTick();
    expect(s.ui.atlasNewPlace).toBeNull();
  });
});

// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { effectScope, nextTick, ref } from "vue";
import { useAtlasCards } from "./useAtlasCards";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { AtlasTab } from "@/lib/locations/atlasCards";

const m = vi.hoisted(() => ({ dock: null as unknown as { value: boolean }, belowLg: false, barNav: false }));
vi.mock("@/composables/layout/useSideDockOpen", () => ({ useSideDockOpen: () => m.dock }));
vi.mock("@/composables/useBreakpoint", async () => {
  const { ref: r } = await import("vue");
  return { useBelow: () => r(m.belowLg), useIsBarNav: () => r(m.barNav) };
});

function cards(options: { width?: number; tab?: AtlasTab; sheetPx?: () => number; hasDetails?: () => boolean } = {}) {
  const width = ref(options.width ?? 1440);
  const editing = ref(false);
  const scope = effectScope();
  const tab = ref<AtlasTab>(options.tab ?? "places");
  const made = scope.run(() => useAtlasCards({ width: () => width.value, tab: () => tab.value, editing: () => editing.value, sheetPx: options.sheetPx, hasDetails: options.hasDetails }))!;
  return { ...made, width, editing, tab };
}
const open = () => {
  const ui = useLocationsUiStore();
  return { places: ui.atlasPlacesOpen, details: ui.atlasDetailsOpen };
};

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  m.dock = ref(false);
  m.belowLg = false;
  m.barNav = false;
});

describe("useAtlasCards", () => {
  // Bug: both cards covering a narrow screen, leaving no map to aim into.
  it("folds places when the screen stops holding both", async () => {
    useLocationsUiStore().atlasPlacesOpen = true;
    const c = cards();
    expect(open()).toEqual({ places: true, details: true });
    c.width.value = 1000;
    await nextTick();
    expect(open()).toEqual({ places: false, details: true });
    c.openPlaces();
    expect(open()).toEqual({ places: true, details: false });
  });

  // Bug: a link to the notice boards arriving with the card that holds them folded away again.
  it("folds the details instead when places holds the notice boards", async () => {
    useLocationsUiStore().atlasPlacesOpen = true;
    cards({ width: 1000, tab: "notice-boards" });
    expect(open()).toEqual({ places: true, details: false });
  });

  // Bug: the wide boards card and the details card squeezing the map to nothing, or the details staying folded after.
  it("folds the details for the notice boards and brings them back with Places", async () => {
    const c = cards();
    c.tab.value = "notice-boards";
    await nextTick();
    expect(open().details).toBe(false);
    c.tab.value = "places";
    await nextTick();
    expect(open().details).toBe(true);
  });

  it("folds the details when the side dock opens", async () => {
    cards();
    m.dock.value = true;
    await nextTick();
    expect(open().details).toBe(false);
  });

  // Bug: Details pressed with the card folded showing nothing to write in; writing left wide for every later read.
  it("opens the details to write, wide each time, without touching the reading width", async () => {
    const ui = useLocationsUiStore();
    ui.atlasDetailsOpen = false;
    ui.atlasWritingWide = false;
    const c = cards();
    c.editing.value = true;
    await nextTick();
    expect([ui.atlasDetailsOpen, ui.atlasWritingWide, ui.atlasDetailsWide]).toEqual([true, true, false]);
    expect(c.free.value.right).toBeGreaterThan(680);
    c.editing.value = false;
    await nextTick();
    expect(c.free.value.right).toBeLessThan(680);
  });

  // Bug: the map aimed under a card, or under the chat tab.
  it("leaves free what the open cards and the chat tab do not cover", () => {
    useLocationsUiStore().atlasPlacesOpen = true;
    expect(cards().free.value).toMatchObject({ left: 324, right: 438 });
    m.barNav = true;
    expect(cards().free.value).toMatchObject({ right: 404 });
  });

  // Bug: a phone folding the card that is its whole page, or aiming the map as if cards floated over it.
  it("folds nothing and covers nothing below lg", async () => {
    m.belowLg = true;
    useLocationsUiStore().atlasPlacesOpen = true;
    const c = cards({ width: 390 });
    m.dock.value = true;
    await nextTick();
    expect(open()).toEqual({ places: true, details: true });
    expect(c.free.value).toMatchObject({ right: 12, left: 12 });
  });

  // Bug: the map aimed at the middle of the whole screen, so the selected place sits behind the sheet (frames 17, 18).
  it("aims the phone's map above the sheet, under the crumb row", () => {
    m.belowLg = true;
    expect(cards({ width: 390, sheetPx: () => 269 }).free.value).toEqual({ top: 56, right: 12, bottom: 281, left: 12 });
  });

  // Bug: room kept for a sheet that is not there when there is no place to read.
  it("keeps no room for a sheet while there is no place for it to be about", () => {
    m.belowLg = true;
    expect(cards({ width: 390, sheetPx: () => 269, hasDetails: () => false }).free.value.bottom).toBe(12);
  });

  // Bug: the sheet's room taken from a desk's map, where the cards float beside it.
  it("ignores the sheet on a desk", () => {
    expect(cards({ sheetPx: () => 269 }).free.value.bottom).toBe(12);
  });
});

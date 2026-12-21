import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { useAtlasStripRequest } from "./useAtlasStripRequest";

beforeEach(() => setActivePinia(createPinia()));

function setup(hasStrip = true) {
  const ui = useLocationsUiStore();
  const placeId = ref<string | null>("town");
  const reveal = vi.fn();
  useAtlasStripRequest({ placeId, hasStrip: () => hasStrip, reveal });
  return { ui, placeId, reveal };
}

describe("useAtlasStripRequest", () => {
  it("reveals the strip for the place on the table and clears the request", async () => {
    const { ui, reveal } = setup();
    ui.atlasStripFor = "town";
    await nextTick();
    expect(reveal).toHaveBeenCalledOnce();
    expect(ui.atlasStripFor).toBeNull();
  });

  // Bug: the details card shows a picked pin's place, so its button can ask for a map that is not on the table.
  it("ignores a request for another place, and does not keep it for when the DM gets there", async () => {
    const { ui, placeId, reveal } = setup();
    ui.atlasStripFor = "inn";
    await nextTick();
    placeId.value = "inn";
    await nextTick();
    expect(reveal).not.toHaveBeenCalled();
    expect(ui.atlasStripFor).toBeNull();
  });

  // Bug: a stand-in, a site's plan or a map with nothing unplaced has no strip to reveal.
  it("ignores a request where the map has no strip", async () => {
    const { ui, reveal } = setup(false);
    ui.atlasStripFor = "town";
    await nextTick();
    expect(reveal).not.toHaveBeenCalled();
  });
});

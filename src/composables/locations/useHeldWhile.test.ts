import { createPinia, setActivePinia, storeToRefs } from "pinia";
import { effectScope, nextTick, ref } from "vue";
import { beforeEach, describe, expect, it } from "vitest";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { useHeldWhile } from "./useHeldWhile";

function sheetWhile(busy: () => boolean, enabled: () => boolean): void {
  const { atlasSheetHeight } = storeToRefs(useLocationsUiStore());
  useHeldWhile(busy, enabled, atlasSheetHeight, () => "handle");
}

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("useHeldWhile", () => {
  // Bug: the sheet staying over the ghosts, so half the map cannot be dragged on.
  it("drops the sheet to its handle while the job runs, and puts it back after", async () => {
    const ui = useLocationsUiStore();
    ui.atlasSheetHeight = "raised";
    const busy = ref(false);
    sheetWhile(() => busy.value, () => true);
    busy.value = true;
    await nextTick();
    expect(ui.atlasSheetHeight).toBe("handle");
    busy.value = false;
    await nextTick();
    expect(ui.atlasSheetHeight).toBe("raised");
  });

  // Bug: the desk's sheet-less layout writing a stored height that the phone would later open on.
  it("leaves the stored height alone off the phone", async () => {
    const ui = useLocationsUiStore();
    ui.atlasSheetHeight = "rest";
    const busy = ref(false);
    sheetWhile(() => busy.value, () => false);
    busy.value = true;
    await nextTick();
    expect(ui.atlasSheetHeight).toBe("rest");
  });

  // Bug: choosing another place while Place all runs replaces the map, the job's end is never seen, and the sheet
  // stays at its handle with the place's details hidden.
  it("puts the sheet back when the map goes away with the job still running", async () => {
    const ui = useLocationsUiStore();
    ui.atlasSheetHeight = "rest";
    const busy = ref(false);
    const scope = effectScope();
    scope.run(() => sheetWhile(() => busy.value, () => true));
    busy.value = true;
    await nextTick();
    expect(ui.atlasSheetHeight).toBe("handle");
    scope.stop();
    expect(ui.atlasSheetHeight).toBe("rest");
  });
});

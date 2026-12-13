import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useSideDockOpen } from "./useSideDockOpen";
import { useAppUiStore } from "@/stores/ui/app";
import { useAskUiStore } from "@/stores/ui/ask";
import { useLookupUiStore } from "@/stores/ui/lookup";

describe("useSideDockOpen", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: one of the dock's tabs left out, so the page lays out as if nothing sat beside it.
  it.each([
    ["chat", () => (useAppUiStore().chatOpen = true)],
    ["the Familiar", () => useAskUiStore().openPanel()],
    ["Look up", () => useLookupUiStore().openPanel()],
  ])("counts %s", (_tab, open) => {
    const dock = useSideDockOpen();
    expect(dock.value).toBe(false);
    open();
    expect(dock.value).toBe(true);
  });
});

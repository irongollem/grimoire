// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, nextTick, ref } from "vue";
import { useAskUiStore } from "@/stores/ui/ask";

const canOpen = ref(true);
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenPlayerFamiliar: () => canOpen }));

import { usePlayerFamiliarEntry } from "./usePlayerFamiliarEntry";

let entry: ReturnType<typeof usePlayerFamiliarEntry>;
const Layout = defineComponent({
  setup() {
    entry = usePlayerFamiliarEntry();
    return () => null;
  },
});
// `mod` is Cmd on a Mac and Ctrl elsewhere; the DOM's platform decides which, so each is pressed on its own.
const hotkey = () => {
  for (const mod of [{ metaKey: true }, { ctrlKey: true }]) document.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true, ...mod }));
};

describe("usePlayerFamiliarEntry", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    canOpen.value = true;
  });

  // Bugs caught: the panel (and its reads) loaded on every page before anyone asked; mod+j doing nothing.
  it("mounts the panel only once the Familiar has been opened, as by mod+j", async () => {
    const w = mount(Layout);
    expect(entry.mounted.value).toBe(false);
    hotkey();
    await nextTick();
    expect([useAskUiStore().open, entry.mounted.value]).toEqual([true, true]);
    w.unmount();
  });

  // Bugs caught: the DM's open panel carried into the player layout as an empty column, a panel mounted for a DM
  // playing a character, or mod+j opening nothing they can see.
  it("shuts, mounts nothing and ignores mod+j outside the player rule", async () => {
    canOpen.value = false;
    const ask = useAskUiStore();
    ask.openPanel();
    const w = mount(Layout);
    expect([ask.open, entry.mounted.value]).toEqual([false, false]);
    hotkey();
    await nextTick();
    expect(ask.open).toBe(false);
    w.unmount();
  });
});

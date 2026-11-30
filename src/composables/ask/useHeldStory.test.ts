import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { effectScope, nextTick, ref } from "vue";
import { ASK_PREFILL_TTL_MS, useAskPrefillStore } from "@/stores/ui/askPrefill";
import { useHeldStory } from "./useHeldStory";

const ID = "document_import";

function setup(first: boolean) {
  const importOpen = ref(first);
  const openPaste = vi.fn();
  const { held } = effectScope().run(() => useHeldStory(() => importOpen.value, openPaste))!;
  return { importOpen, openPaste, held, store: useAskPrefillStore() };
}

beforeEach(() => setActivePinia(createPinia()));

describe("useHeldStory", () => {
  // Bug caught: a story offered while another import is in review expires unseen, so it never reaches the paste step.
  it("holds a story past its expiry while an import is open, then offers it whole and opens the paste step", async () => {
    vi.useFakeTimers();
    useAskPrefillStore().offer(ID, "The light is out.", { ownWriting: "true" });
    const { importOpen, openPaste, held, store } = setup(true);
    expect(held.value?.text).toBe("The light is out.");
    expect(openPaste).not.toHaveBeenCalled();

    vi.advanceTimersByTime(ASK_PREFILL_TTL_MS * 10);
    importOpen.value = false;
    await nextTick();
    expect(openPaste).toHaveBeenCalled();
    expect(held.value).toBeNull();
    expect(store.takeOffer(ID)).toEqual({ text: "The light is out.", inputs: { ownWriting: "true" } });
    vi.useRealTimers();
  });

  // Bug caught: telling the story again while the first is held leaves the DM with the old version.
  it("keeps the newest story", async () => {
    const { held, store } = setup(true);
    store.offer(ID, "old");
    await nextTick();
    store.offer(ID, "new");
    await nextTick();
    expect(held.value?.text).toBe("new");
  });
});

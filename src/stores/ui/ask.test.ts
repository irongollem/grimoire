// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { useAskUiStore } from "./ask";

describe("useAskUiStore", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: opening the panel leaving the "result ready" dot on the button.
  it("clears the unread dot when the panel opens", () => {
    const ask = useAskUiStore();
    ask.markUnread();
    ask.openPanel();
    expect(ask.hasUnread).toBe(false);
  });

  // Bug caught: a search query sent twice (once by the panel's mount, once by its watcher).
  it("hands the waiting query over exactly once", () => {
    const ask = useAskUiStore();
    ask.openPanel("  who is Mara?  ");
    expect(ask.takePendingQuery()).toBe("who is Mara?");
    expect(ask.takePendingQuery()).toBeNull();
  });

  // Bug caught: closing the panel resetting everOpened, which would unmount it and abandon a running turn.
  it("stays mounted-worthy once opened, even when closed", () => {
    const ask = useAskUiStore();
    ask.openPanel();
    ask.closePanel();
    expect(ask.open).toBe(false);
    expect(ask.everOpened).toBe(true);
  });

  // Bug caught: the search row (sends) and Suggest (writes, unsent) sharing one slot, so one of them did the other's job.
  it("sends by default and only writes into the box when asked not to", () => {
    const ask = useAskUiStore();
    ask.openPanel("who is Mara?");
    expect(ask.pendingQuery).toBe("who is Mara?");
    expect(ask.prefill).toBeNull();
    ask.takePendingQuery();
    ask.openPanel("Suggest a truth.", { send: false });
    expect(ask.pendingQuery).toBeNull();
    expect(ask.takePrefill()).toBe("Suggest a truth.");
    expect(ask.takePrefill()).toBeNull();
  });

  // Bug caught: the panel's mount and its watcher both taking the waiting generator, so a button made two cards.
  it("opens the panel on a generator and hands it over exactly once", () => {
    const ask = useAskUiStore();
    ask.openGenerator("npc", { inputs: { relation: "sibling" } });
    expect(ask.open).toBe(true);
    expect(ask.pendingQuery).toBeNull();
    expect(ask.takePendingGenerator()).toEqual({ generatorId: "npc", inputs: { relation: "sibling" } });
    expect(ask.takePendingGenerator()).toBeNull();
  });
});

describe("the Name card's remembered picks (#1449)", () => {
  beforeEach(() => localStorage.clear());

  // Bug caught: the era kept only in the store's memory, so every new session started on the default again.
  it("remembers the era across sessions, never on the campaign", async () => {
    setActivePinia(createPinia());
    useAskUiStore().nameEra = "ancient";
    await nextTick();
    setActivePinia(createPinia());
    expect(useAskUiStore().nameEra).toBe("ancient");
  });

  // Bug caught: a stale stored value (an era that no longer exists) reaching the engine's grid lookup.
  it("reads a stored value that is no longer a choice as the default", () => {
    localStorage.setItem("ask.nameEra", "stone age");
    localStorage.setItem("ask.nameEngine", "wat");
    setActivePinia(createPinia());
    const ask = useAskUiStore();
    expect(ask.nameEra).toBe("late medieval");
    expect(ask.nameEngine).toBe("meaningful");
  });

  // Bug caught: a Name card opened twice by one request (the panel's mount and its watcher).
  it("hands the waiting Name card over exactly once", () => {
    setActivePinia(createPinia());
    const ask = useAskUiStore();
    ask.openNames();
    expect(ask.open).toBe(true);
    expect(ask.takePendingNames()).toEqual({ cultureId: null });
    expect(ask.takePendingNames()).toBeNull();
  });

  // Bug caught: a culture asked for (the editor's Build names, a shelf row) dropped on the way to the card, so it opened on Automatic.
  it("carries the culture a Name card was asked to start on", () => {
    setActivePinia(createPinia());
    const ask = useAskUiStore();
    ask.openNames("grimoire_names_coastal");
    expect(ask.takePendingNames()).toEqual({ cultureId: "grimoire_names_coastal" });
  });
});

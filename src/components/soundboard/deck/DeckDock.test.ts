import { mount } from "@vue/test-utils";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { nextTick, reactive, ref } from "vue";

const snapshot = ref({ pages: [{ id: "p", name: "Mill" }], pageIndex: 0, lanes: [], rows: 1, cells: [], keyRow: 0, tool: "play", lockedTool: "play", hush: false, paused: false, audibleCount: 2, masterVolume: 1 });
// Refs inside a reactive object, as a Pinia store holds its state, so storeToRefs sees them.
const ui = reactive({
  deckSize: ref<"tucked" | "row" | "deck" | "full">("tucked"),
  deckPeekEnabled: ref(true),
  deckPeekSignal: ref(0),
  deckControls: ref("simple"),
  deckDuringFight: ref<null | "closed" | "open">(null),
});

// The deck's own answer to showRow, kept on the page, so the bar reads back what it asked for.
const dispatch = vi.fn((action: { type: string; row?: number }) => {
  if (action.type === "showRow" && action.row !== undefined) {
    snapshot.value = { ...snapshot.value, keyRow: Math.min(action.row, snapshot.value.rows - 1) };
  }
});
vi.mock("@/composables/soundboard/useDeck", () => ({ useDeck: () => ({ snapshot, dispatch }) }));
vi.mock("@/stores/ui/soundboard", () => ({ useSoundboardUiStore: () => ui }));

const { default: DeckDock } = await import("./DeckDock.vue");

const stubs = {
  RouterLink: { template: "<a><slot /></a>" },
  DeckDockBody: { template: "<div data-testid='body' />" },
  DeckHeader: true,
  DeckGrid: true,
  DeckTransport: true,
  DeckSizeControl: true,
  DeckSettingsPopover: true,
  AppButton: true,
};

function dock(props: { empty?: boolean } = {}) {
  return mount(DeckDock, { props, global: { stubs } });
}

beforeEach(() => {
  snapshot.value = { ...snapshot.value, pageIndex: 0, rows: 1, keyRow: 0 };
  dispatch.mockClear();
  ui.deckSize = "tucked";
  ui.deckPeekEnabled = true;
  ui.deckPeekSignal = 0;
  ui.deckDuringFight = null;
});

describe("DeckDock", () => {
  it("opens the tucked handle to the row on click, and says how many are playing", async () => {
    const w = dock();
    expect(w.get("[data-testid='deck-handle']").text()).toContain("2 playing");
    await w.get("[data-testid='deck-handle']").trigger("click");
    expect(ui.deckSize).toBe("row");
  });

  it("peeks over the page on a signal from the handle, without changing the size", async () => {
    const w = dock();
    expect(w.find("[data-testid='deck-peek']").exists()).toBe(false);
    ui.deckPeekSignal += 1;
    await nextTick();
    expect(w.find("[data-testid='deck-peek']").exists()).toBe(true);
    expect(ui.deckSize).toBe("tucked");
  });

  // The peek used to wait out its timer whatever the DM did, and every key press re-armed it (8 Nov 2026).
  it("puts the peek away on a click elsewhere, and keeps it on a click inside", async () => {
    const w = mount(DeckDock, { global: { stubs }, attachTo: document.body });
    ui.deckPeekSignal += 1;
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    w.get("[data-testid='body']").element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await nextTick();
    expect(w.find("[data-testid='deck-peek']").exists()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    document.body.click();
    await nextTick();
    expect(w.find("[data-testid='deck-peek']").exists()).toBe(false);
    w.unmount();
  });

  it("does not peek on a signal when the setting is off", async () => {
    ui.deckPeekEnabled = false;
    const w = dock();
    ui.deckPeekSignal += 1;
    await nextTick();
    expect(w.find("[data-testid='deck-peek']").exists()).toBe(false);
  });

  it("does not peek when the deck is already at Deck size", async () => {
    ui.deckSize = "deck";
    const w = dock();
    ui.deckPeekSignal += 1;
    await nextTick();
    expect(w.find("[data-testid='deck-peek']").exists()).toBe(false);
  });

  it("with no pads shows a single link to build the deck, whatever the size", () => {
    ui.deckSize = "deck";
    const w = dock({ empty: true });
    expect(w.text()).toContain("Build your deck");
    expect(w.find("[data-testid='body']").exists()).toBe(false);
  });

  describe("the one-row bar steps through the rows", () => {
    function rowBar(rows: number) {
      snapshot.value = { ...snapshot.value, rows };
      ui.deckSize = "row";
      return dock();
    }
    const shownRow = (w: ReturnType<typeof dock>) => w.get("deck-grid-stub").attributes("rowstart");

    it("moves to the next row and back with the buttons, and cannot go past either end", async () => {
      const w = rowBar(3);
      expect(shownRow(w)).toBe("0");
      expect(w.get("[data-testid='deck-row-up']").attributes("disabled")).toBe("true");
      await w.get("[data-testid='deck-row-down']").trigger("click");
      await w.get("[data-testid='deck-row-down']").trigger("click");
      expect(shownRow(w)).toBe("2");
      expect(w.get("[data-testid='deck-row-down']").attributes("disabled")).toBe("true");
      await w.get("[data-testid='deck-row-up']").trigger("click");
      expect(shownRow(w)).toBe("1");
    });

    it("steps one row on a scroll and keeps the scroll from moving the page", async () => {
      const w = rowBar(3);
      const event = new WheelEvent("wheel", { deltaY: 100, cancelable: true });
      w.get("[data-testid='deck-dock'] > div.h-19").element.dispatchEvent(event);
      await nextTick();
      expect(shownRow(w)).toBe("1");
      expect(event.defaultPrevented).toBe(true);
    });

    it("leaves the scroll to the page when there is only one row", async () => {
      const w = rowBar(1);
      expect(w.find("[data-testid='deck-row-steps']").exists()).toBe(false);
      const event = new WheelEvent("wheel", { deltaY: 100, cancelable: true });
      w.get("[data-testid='deck-dock'] > div.h-19").element.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });

    // 5 Nov 2026: the bar could only step forward, so the way back was round every page or nowhere.
    it("steps pages both ways (fails if the bar had no way back)", async () => {
      const w = rowBar(1);
      await w.get("[data-testid='deck-page-prev']").trigger("click");
      await w.get("[data-testid='deck-page-next']").trigger("click");
      expect(dispatch.mock.calls.map(([a]) => a)).toEqual([
        { type: "pageStep", delta: -1 },
        { type: "pageStep", delta: 1 },
      ]);
    });

    it("shows the deck's row in view, the one keys 1 to 8 fire, and moves it through the deck", async () => {
      // A row of its own would let the bar show one row while the keys fired another.
      snapshot.value = { ...snapshot.value, keyRow: 2 };
      const w = rowBar(4);
      expect(shownRow(w)).toBe("2");
      await w.get("[data-testid='deck-row-down']").trigger("click");
      expect(dispatch).toHaveBeenCalledWith({ type: "showRow", row: 3 });
    });
  });

  describe("during a fight", () => {
    // Fails if the fight reads or writes the saved size: the DM's per-device
    // choice for every other page would change under a fight.
    it("draws the tucked handle when closed, opens and closes by it, and never writes the saved size", async () => {
      ui.deckSize = "full";
      ui.deckDuringFight = "closed";
      const w = dock();
      expect(w.get("[data-testid='deck-dock']").attributes("data-size")).toBe("tucked");
      await w.get("[data-testid='deck-handle']").trigger("click");
      expect(ui.deckDuringFight).toBe("open");
      expect(w.get("[data-testid='deck-dock']").attributes("data-size")).toBe("deck");
      ui.deckDuringFight = "closed";
      await nextTick();
      expect(ui.deckSize).toBe("full");
      w.unmount();
    });

    // Fails if Esc is not bound (or is bound while closed, where it would eat the map's Esc).
    it("closes on Escape while open, and the hint says the keys play sounds", async () => {
      ui.deckDuringFight = "open";
      const w = dock();
      expect(w.get("[data-testid='deck-keys-hint']").text()).toBe("Keys play sounds while this is open");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
      await nextTick();
      expect(ui.deckDuringFight).toBe("closed");
      expect(w.find("[data-testid='deck-keys-hint']").exists()).toBe(false);
      w.unmount();
    });

    // Fails if the hover peek stays on: a map would grow a drawer under the pointer.
    it("does not peek over the map", async () => {
      ui.deckDuringFight = "closed";
      const w = dock();
      ui.deckPeekSignal += 1;
      await nextTick();
      expect(w.find("[data-testid='deck-peek']").exists()).toBe(false);
      w.unmount();
    });
  });
});

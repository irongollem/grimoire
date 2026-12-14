import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive, ref } from "vue";
import { useHotkeys } from "@/composables/useHotkeys";

const snapshot = ref({ pages: [{ id: "p", name: "Mill" }], pageIndex: 0, lanes: [], rows: 1, cells: [], tool: "play", lockedTool: "play", hush: false, paused: false, audibleCount: 1, masterVolume: 1 });
// Refs inside a reactive object, as a Pinia store holds its state, so storeToRefs sees them.
const ui = reactive({
  deckSize: ref<"tucked" | "row" | "deck" | "full">("row"),
  deckPeekEnabled: ref(true),
  deckPeekSignal: ref(0),
  deckControls: ref("full"),
  deckDuringFight: ref<null | "closed" | "open">(null),
});

vi.mock("@/composables/soundboard/useDeck", () => ({ useDeck: () => ({ snapshot, dispatch: vi.fn() }) }));
vi.mock("@/stores/ui/soundboard", () => ({ useSoundboardUiStore: () => ui }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({ dmMode: "play" }) }));

const { default: DeckPhoneSheet } = await import("./DeckPhoneSheet.vue");

const stubs = {
  RouterLink: { template: "<a><slot /></a>" },
  DeckGrid: true,
  DeckToolStrip: true,
  DeckTransport: true,
  DeckNowChips: true,
  DeckSettingsPopover: true,
  AppButton: true,
};

async function grab(dy: number) {
  const w = mount(DeckPhoneSheet, { global: { stubs } });
  const grabber = w.get("[data-testid='deck-grabber']");
  await grabber.trigger("pointerdown", { clientY: 500, pointerId: 1 });
  await grabber.trigger("pointerup", { clientY: 500 + dy, pointerId: 1 });
  return w;
}

beforeEach(() => {
  ui.deckSize = "row";
  ui.deckPeekEnabled = true;
  ui.deckDuringFight = null;
});

describe("DeckPhoneSheet's grabber", () => {
  // Fails if the threshold is gone or flipped: a finger that wobbles 20px on a
  // tap would grow the open sheet to full screen instead of folding it.
  it("treats a small wobble as a tap, which folds the open sheet instead of growing it", async () => {
    ui.deckSize = "deck";
    await grab(-20);
    expect(ui.deckSize).toBe("row");
  });

  it("steps the size up on a real drag up, and down on a drag down", async () => {
    await grab(-60);
    expect(ui.deckSize).toBe("deck");
    await grab(60);
    expect(ui.deckSize).toBe("row");
  });

  it("does not step past the largest size", async () => {
    ui.deckSize = "full";
    await grab(-80);
    expect(ui.deckSize).toBe("full");
  });
});

describe("DeckPhoneSheet during a fight", () => {
  // Fails if the grabber writes the saved size in a fight, or does not toggle the run screen's state.
  it("opens and closes by the grabber without touching the saved size", async () => {
    ui.deckSize = "tucked";
    ui.deckDuringFight = "closed";
    await grab(0);
    expect(ui.deckDuringFight).toBe("open");
    await grab(0);
    expect(ui.deckDuringFight).toBe("closed");
    expect(ui.deckSize).toBe("tucked");
  });

  // Fails if the folded deck keeps floating above a bottom nav that a fight does not show: it then covers the turn bar.
  it("sits flush at the bottom while folded in a fight, and above the nav elsewhere", () => {
    ui.deckDuringFight = "closed";
    const inFight = mount(DeckPhoneSheet, { global: { stubs } }).get("[data-testid='deck-phone']").classes();
    expect(inFight).toContain("bottom-0");
    ui.deckDuringFight = null;
    const elsewhere = mount(DeckPhoneSheet, { global: { stubs } }).get("[data-testid='deck-phone']").classes();
    expect(elsewhere).not.toContain("bottom-0");
  });

  // Fails if the open sheet has no Escape of its own: the overlay layer cuts every page and global binding off while it is
  // open, so without one the only way to close the deck is its grabber.
  it("closes on Escape while open, even with a page-level Escape bound beneath it", async () => {
    const pageEscape = vi.fn();
    const page = mount({ template: "<i />", setup() { useHotkeys([{ combo: "escape", description: "Un-pick", handler: pageEscape }], { layer: "page" }); } });
    ui.deckDuringFight = "open";
    const w = mount(DeckPhoneSheet, { global: { stubs } });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    await nextTick();
    expect(ui.deckDuringFight).toBe("closed");
    expect(pageEscape).not.toHaveBeenCalled();
    w.unmount();
    page.unmount();
  });
});

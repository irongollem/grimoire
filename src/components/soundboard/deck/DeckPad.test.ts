import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import DeckPad from "./DeckPad.vue";
import { fixtureCell, fixtureEmpty } from "./deckFixtures";
import type { DeckCellView, DeckTool } from "@/lib/audio/deck/deckSurface";

interface Extra {
  tool?: DeckTool;
  editing?: boolean;
  holdToEdit?: boolean;
  size?: "sm" | "md" | "lg";
}

function mountPad(cell: DeckCellView, extra: Extra = {}) {
  return mount(DeckPad, {
    props: { cell, size: extra.size ?? "md", tool: extra.tool ?? "play", editing: extra.editing ?? false, holdToEdit: extra.holdToEdit ?? false },
  });
}

/** The pad button itself: the root is a wrapper that also holds the quill and the other overlays. */
const padEl = (w: ReturnType<typeof mountPad>): Element => w.get("[data-pad-state]").element;

const pointer = (type: string, init: Record<string, number | string> = {}) =>
  new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, ...init });

describe("DeckPad press and release", () => {
  it("sends exactly one release for one press, however many events end it", async () => {
    // pointerup is followed by lostpointercapture in a browser; a Gate pad that
    // heard two releases (or a Repeat pad that heard none) would misbehave.
    const w = mountPad(fixtureCell({ mode: "gate", modeWord: "While held" }));
    const pad = w.get("[data-pad-state]");
    await pad.trigger("pointerdown", { button: 0, pointerId: 1 });
    await pad.trigger("pointerup");
    await pad.trigger("lostpointercapture");
    expect(w.emitted("press")).toHaveLength(1);
    expect(w.emitted("release")).toHaveLength(1);
  });

  it("does not release at all when nothing was pressed", async () => {
    const w = mountPad(fixtureCell());
    await w.get("[data-pad-state]").trigger("lostpointercapture");
    await w.get("[data-pad-state]").trigger("pointercancel");
    expect(w.emitted("release")).toBeUndefined();
  });

  it("ignores key auto-repeat so a held Enter is one press", async () => {
    const w = mountPad(fixtureCell());
    const pad = w.get("[data-pad-state]");
    await pad.trigger("keydown", { key: "Enter" });
    await pad.trigger("keydown", { key: "Enter", repeat: true });
    await pad.trigger("keydown", { key: "Enter", repeat: true });
    await pad.trigger("keyup", { key: "Enter" });
    expect(w.emitted("press")).toHaveLength(1);
    expect(w.emitted("release")).toHaveLength(1);
  });

  it("releases a held key when the pad loses focus, so a Gate pad cannot stick on", async () => {
    const w = mountPad(fixtureCell({ mode: "gate", modeWord: "While held" }));
    const pad = w.get("[data-pad-state]");
    await pad.trigger("keydown", { key: " " });
    await pad.trigger("blur");
    // The keyup never arrives once focus is gone, so the blur must have released.
    expect(w.emitted("release")).toHaveLength(1);
    // And a stray auto-repeat from the dying key must not press again.
    await pad.trigger("keydown", { key: " ", repeat: true });
    expect(w.emitted("press")).toHaveLength(1);
  });

  it("with the Volume tool a drag sets the level and never presses", async () => {
    const w = mountPad(fixtureCell(), { tool: "volume" });
    const el = padEl(w);
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ top: 0, height: 100, left: 0, width: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    el.dispatchEvent(pointer("pointerdown", { clientY: 50 }));
    el.dispatchEvent(pointer("pointermove", { clientY: 20 }));
    el.dispatchEvent(pointer("pointerup", { clientY: 20 }));
    expect(w.emitted("padVolume")).toEqual([[0.5], [0.8]]);
    expect(w.emitted("press")).toBeUndefined();
    expect(w.emitted("release")).toBeUndefined();
  });
});

describe("DeckPad under a finger", () => {
  // A phone scrolls the deck with the same finger that plays it.
  const touch = (type: string, init: Record<string, number> = {}) => pointer(type, { pointerType: "touch", clientX: 10, clientY: 10, ...init });
  const down = (w: ReturnType<typeof mountPad>) => padEl(w).dispatchEvent(touch("pointerdown"));
  const up = (w: ReturnType<typeof mountPad>) => padEl(w).dispatchEvent(touch("pointerup"));

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("on the soundboard page, locked (hold to edit)", () => {
    const locked = { holdToEdit: true };

    it("a tap lifted at 599 ms plays once and never opens the sheet", () => {
      // Bug: a threshold off by one (or a hold that still fired) turned a long tap into an edit.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), locked);
      down(w);
      vi.advanceTimersByTime(599);
      up(w);
      expect(w.emitted("press")).toHaveLength(1);
      expect(w.emitted("release")).toHaveLength(1);
      expect(w.emitted("hold")).toBeUndefined();
    });

    it("a hold of 600 ms opens the sheet and never plays, even after the lift", () => {
      // Bug: the lift after the sheet opened was still read as a tap, so opening a pad's sheet also fired it.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), locked);
      down(w);
      vi.advanceTimersByTime(600);
      expect(w.emitted("hold")).toHaveLength(1);
      up(w);
      padEl(w).dispatchEvent(new MouseEvent("click", { bubbles: true }));
      vi.advanceTimersByTime(2000);
      expect(w.emitted("press")).toBeUndefined();
      expect(w.emitted("release")).toBeUndefined();
      expect(w.emitted("select")).toBeUndefined();
      expect(w.emitted("hold")).toHaveLength(1);
    });

    it("holding a playing toggle pad for 600 ms opens the sheet without stopping it", () => {
      // Bug: a hold that pressed first would have toggled a playing pad off under the DM's thumb.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell({ mode: "toggle", modeWord: "Loops", light: "looping", loop: true }), locked);
      down(w);
      vi.advanceTimersByTime(600);
      up(w);
      expect(w.emitted("hold")).toHaveLength(1);
      expect(w.emitted("press")).toBeUndefined();
    });

    it("a gate pad plays from 120 ms, never opens a sheet however long it is held, and releases on the lift", () => {
      // Bug: a gate is an instrument; a sheet opening after 600 ms would cut the note and cover the deck.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell({ mode: "gate", modeWord: "While held" }), locked);
      down(w);
      vi.advanceTimersByTime(119);
      expect(w.emitted("press")).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(w.emitted("press")).toHaveLength(1);
      vi.advanceTimersByTime(2000);
      expect(w.emitted("hold")).toBeUndefined();
      expect(w.emitted("release")).toBeUndefined();
      up(w);
      expect(w.emitted("press")).toHaveLength(1);
      expect(w.emitted("release")).toHaveLength(1);
    });

    it("a finger that moved 11 px at 300 ms does nothing, ever", () => {
      // Bug: a scroll that began on a pad played it, or opened its sheet, once the timers ran out.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), locked);
      down(w);
      vi.advanceTimersByTime(300);
      padEl(w).dispatchEvent(touch("pointermove", { clientY: 21 }));
      vi.advanceTimersByTime(2000);
      up(w);
      expect(w.emitted("press")).toBeUndefined();
      expect(w.emitted("hold")).toBeUndefined();
      expect(w.emitted("select")).toBeUndefined();
    });

    it("a 10 px wobble is still a hold", () => {
      // Bug: a slop of 0 made every real finger a scroll.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), locked);
      down(w);
      padEl(w).dispatchEvent(touch("pointermove", { clientY: 20 }));
      vi.advanceTimersByTime(600);
      expect(w.emitted("hold")).toHaveLength(1);
    });

    it("a cancel after the sheet opened plays nothing", () => {
      // Bug: the cancel's release path pressed first, so a scroll that ended a hold fired the pad.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), locked);
      down(w);
      vi.advanceTimersByTime(600);
      padEl(w).dispatchEvent(touch("pointercancel"));
      padEl(w).dispatchEvent(touch("lostpointercapture"));
      expect(w.emitted("press")).toBeUndefined();
      expect(w.emitted("release")).toBeUndefined();
    });

    it("the lock flipping mid-hold does not change what the finger was doing", async () => {
      // Bug: reading `editing` at the timer, not at pointerdown, made a session starting under a thumb turn a tap into a select.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), locked);
      down(w);
      await w.setProps({ editing: true });
      up(w);
      expect(w.emitted("press")).toHaveLength(1);
      expect(w.emitted("select")).toBeUndefined();
    });

    it("a mouse hold never opens the sheet: the mouse plays at once", () => {
      // Bug: the hold timer was armed for every pointer, so a mouse click-and-hold opened a phone sheet.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), locked);
      padEl(w).dispatchEvent(pointer("pointerdown", { pointerType: "mouse" }));
      vi.advanceTimersByTime(2000);
      expect(w.emitted("press")).toHaveLength(1);
      expect(w.emitted("hold")).toBeUndefined();
    });

    it("shows the ring only once the hold is under way, and not for a gate", async () => {
      // Bug: a ring that appeared on every touch flashed on every tap; one on a gate promised a sheet that never comes.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), locked);
      down(w);
      vi.advanceTimersByTime(200);
      await w.vm.$nextTick();
      expect(w.find("[data-hold-ring]").exists()).toBe(false);
      vi.advanceTimersByTime(100);
      await w.vm.$nextTick();
      expect(w.find("[data-hold-ring]").exists()).toBe(true);
      up(w);
      await w.vm.$nextTick();
      expect(w.find("[data-hold-ring]").exists()).toBe(false);

      const gate = mountPad(fixtureCell({ mode: "gate", modeWord: "While held" }), locked);
      down(gate);
      vi.advanceTimersByTime(400);
      await gate.vm.$nextTick();
      expect(gate.find("[data-hold-ring]").exists()).toBe(false);
    });
  });

  describe("on the soundboard page, editing", () => {
    const editing = { editing: true, holdToEdit: true };

    it("a tap selects the pad and does not play it", () => {
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), editing);
      down(w);
      vi.advanceTimersByTime(300);
      up(w);
      expect(w.emitted("select")).toHaveLength(1);
      expect(w.emitted("press")).toBeUndefined();
    });

    it("a hold of 600 ms opens the sheet and neither plays nor selects", () => {
      vi.useFakeTimers();
      const w = mountPad(fixtureCell(), editing);
      down(w);
      vi.advanceTimersByTime(600);
      up(w);
      expect(w.emitted("hold")).toHaveLength(1);
      expect(w.emitted("press")).toBeUndefined();
      expect(w.emitted("select")).toBeUndefined();
    });

    it("a gate pad is still only selected or edited by touch while editing", () => {
      // Bug: arranging a deck on a phone made noise because the gate rule ignored the lock.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell({ mode: "gate", modeWord: "While held" }), editing);
      down(w);
      vi.advanceTimersByTime(300);
      expect(w.emitted("press")).toBeUndefined();
      vi.advanceTimersByTime(300);
      expect(w.emitted("hold")).toHaveLength(1);
    });

    it("a mouse click on a pad still plays it", () => {
      // Bug: editing swallowed the mouse, so the desktop deck went silent while unlocked.
      const w = mountPad(fixtureCell(), editing);
      padEl(w).dispatchEvent(pointer("pointerdown", { pointerType: "mouse" }));
      padEl(w).dispatchEvent(pointer("pointerup", { pointerType: "mouse" }));
      expect(w.emitted("press")).toHaveLength(1);
      expect(w.emitted("release")).toHaveLength(1);
      expect(w.emitted("select")).toBeUndefined();
    });
  });

  describe("in the dock (no hold to edit)", () => {
    it("plays a tap when the finger lifts where it landed", () => {
      vi.useFakeTimers();
      const w = mountPad(fixtureCell());
      down(w);
      expect(w.emitted("press")).toBeUndefined();
      up(w);
      expect(w.emitted("press")).toHaveLength(1);
      expect(w.emitted("release")).toHaveLength(1);
    });

    it("a trigger pad fires at 120 ms and a long hold opens nothing", () => {
      // Bug: the dock has no sheet; arming the 600 ms hold there would have swallowed the release.
      vi.useFakeTimers();
      const w = mountPad(fixtureCell());
      down(w);
      vi.advanceTimersByTime(120);
      expect(w.emitted("press")).toHaveLength(1);
      vi.advanceTimersByTime(2000);
      expect(w.emitted("hold")).toBeUndefined();
    });

    it("does not play a swipe that starts on the pad", () => {
      vi.useFakeTimers();
      const w = mountPad(fixtureCell());
      down(w);
      padEl(w).dispatchEvent(touch("pointermove", { clientY: 40 }));
      padEl(w).dispatchEvent(touch("pointerup", { clientY: 40 }));
      vi.advanceTimersByTime(500);
      expect(w.emitted("press")).toBeUndefined();
    });

    it("does not play when the browser takes the touch for a scroll", () => {
      vi.useFakeTimers();
      const w = mountPad(fixtureCell());
      down(w);
      padEl(w).dispatchEvent(touch("pointercancel"));
      vi.advanceTimersByTime(500);
      expect(w.emitted("press")).toBeUndefined();
      expect(w.emitted("release")).toBeUndefined();
    });

    it("holds a Gate pad while a still finger stays down, and releases it on lift", () => {
      vi.useFakeTimers();
      const w = mountPad(fixtureCell({ mode: "gate", modeWord: "While held" }));
      down(w);
      vi.advanceTimersByTime(200);
      expect(w.emitted("press")).toHaveLength(1);
      expect(w.emitted("release")).toBeUndefined();
      up(w);
      expect(w.emitted("release")).toHaveLength(1);
    });

    it("a mouse still plays the moment it goes down", () => {
      const w = mountPad(fixtureCell());
      padEl(w).dispatchEvent(pointer("pointerdown", { pointerType: "mouse" }));
      expect(w.emitted("press")).toHaveLength(1);
    });
  });
});

describe("DeckPad overlays", () => {
  it("the quill edits with the pad's element and does not press the pad", async () => {
    // Bug: the quill shared the pad's press area, so opening the editor also fired the sound.
    const w = mountPad(fixtureCell({ name: "Door slam" }), { editing: true });
    const quill = w.get("[data-pad-quill]");
    expect(quill.attributes("aria-label")).toBe("Edit Door slam");
    await quill.trigger("pointerdown", { button: 0 });
    await quill.trigger("pointerup");
    await quill.trigger("click");
    expect(w.emitted("edit")).toEqual([[w.get("[data-pad-state]").element]]);
    expect(w.emitted("press")).toBeUndefined();
  });

  it("shows the quill only when editing, and never on a guest", () => {
    expect(mountPad(fixtureCell()).find("[data-pad-quill]").exists()).toBe(false);
    const guest = fixtureCell({ padId: null, guest: { sourceId: "fight:1", label: "Goblin ambush", target: "p" } });
    expect(mountPad(guest, { editing: true }).find("[data-pad-quill]").exists()).toBe(false);
  });

  it("the mix dot keeps the mix and does not press the pad, and shows only when the mix differs", async () => {
    // Bug: the dot sat inside the pad's press area, so keeping a mix also stopped the sound.
    const w = mountPad(fixtureCell({ name: "Rain", mixDiffers: true, light: "looping" }));
    const dot = w.get("[data-mix-dot]");
    expect(dot.attributes("aria-label")).toBe("Keep this mix on Rain");
    await dot.trigger("pointerdown", { button: 0 });
    await dot.trigger("click");
    expect(w.emitted("keepMix")).toHaveLength(1);
    expect(w.emitted("press")).toBeUndefined();
    expect(mountPad(fixtureCell({ mixDiffers: false })).find("[data-mix-dot]").exists()).toBe(false);
  });

  it("a lit playlist has a next-track button that does not press the pad; an unlit one has none", async () => {
    const lit = mountPad(fixtureCell({ kind: "playlist", category: "music", light: "playing", count: 12 }));
    await lit.get("[data-next-track]").trigger("pointerdown", { button: 0 });
    await lit.get("[data-next-track]").trigger("click");
    expect(lit.emitted("nextTrack")).toHaveLength(1);
    expect(lit.emitted("press")).toBeUndefined();
    expect(mountPad(fixtureCell({ kind: "playlist", category: "music", light: "ready" })).find("[data-next-track]").exists()).toBe(false);
    expect(mountPad(fixtureCell({ kind: "sound", light: "playing" })).find("[data-next-track]").exists()).toBe(false);
  });
});

describe("DeckPad appearance", () => {
  it("shows how it plays as a glyph and a word on every pad, the default included", () => {
    // Bug: the word was hidden on a default-mode pad (the old Simple rule), so Once and Loops read as nothing.
    for (const word of ["Loops", "Plays through", "Once", "While held", "Repeats"] as const) {
      const w = mountPad(fixtureCell({ modeWord: word }));
      expect(w.get("[data-mode-word]").text()).toBe(word);
      expect(w.find("[data-launch-glyph]").exists()).toBe(true);
    }
  });

  it("says a scene's random layers from its layer list, and draws a dashed bar for each", () => {
    // Bug: counting loops instead of random layers, or drawing every layer solid.
    const cell = fixtureCell({ kind: "scene", category: "ambient", count: 4, sceneLayers: ["loop", "random", "loop", "random"] });
    const w = mountPad(cell, { size: "lg" });
    expect(w.get("[data-pad-sub]").text()).toBe("2 of 4 fire at random");
    expect(w.findAll("[data-layer]").map((bar) => bar.attributes("data-layer"))).toEqual(["loop", "random", "loop", "random"]);
    expect(w.get("[data-kind-tag]").text()).toBe("Scene");
  });

  it("a phone-sized scene gives the random line's room to its name, and keeps its tag and bars", () => {
    // Bug: the line squeezing a quarter-phone-wide pad's name to a word (PhoneDeck artboard has no line).
    const w = mountPad(fixtureCell({ kind: "scene", category: "ambient", count: 4, sceneLayers: ["loop", "random"] }), { size: "md" });
    expect(w.find("[data-pad-sub]").exists()).toBe(false);
    expect(w.findAll("[data-layer]")).toHaveLength(2);
    expect(w.get("[data-kind-tag]").text()).toBe("Scene");
  });

  it("leaves the scene line and bars out while its layers are not known", () => {
    const w = mountPad(fixtureCell({ kind: "scene", category: "ambient", count: 4, sceneLayers: null }));
    expect(w.find("[data-pad-sub]").exists()).toBe(false);
    expect(w.find("[data-scene-bars]").exists()).toBe(false);
  });

  it("a playlist shows its tag and the track it is on, and a sound shows neither", () => {
    const list = mountPad(fixtureCell({ kind: "playlist", category: "music", trackName: "The road south", light: "playing", count: 12 }));
    expect(list.get("[data-kind-tag]").text()).toBe("Playlist");
    expect(list.get("[data-pad-sub]").text()).toBe("The road south");
    const sound = mountPad(fixtureCell({ trackName: "stray" }));
    expect(sound.find("[data-kind-tag]").exists()).toBe(false);
    expect(sound.find("[data-pad-sub]").exists()).toBe(false);
  });

  it("names its kind, so a playlist reads apart from a music track and a scene from an ambience track", () => {
    // Bug: colour is per category, so with no kind glyph these pairs looked identical.
    const label = (over: Partial<DeckCellView>) => mountPad(fixtureCell(over)).get("[data-pad-state]").attributes("aria-label");
    expect(label({ kind: "sound", category: "music" })).toContain("Music track");
    expect(label({ kind: "playlist", category: "music" })).toContain("Playlist");
    expect(label({ kind: "sound", category: "ambient" })).toContain("Ambience track");
    expect(label({ kind: "scene", category: "ambient" })).toContain("Scene");
    expect(mountPad(fixtureCell({ kind: "scene", category: "ambient" }), { size: "lg" }).get("[data-kind-glyph]").attributes("title")).toBe("Scene");
  });

  it("renders an empty slot of a locked deck as a non-interactive, hidden element", () => {
    const w = mountPad(fixtureEmpty());
    expect(w.element.tagName).toBe("DIV");
    expect(w.attributes("aria-hidden")).toBe("true");
    expect(w.attributes("tabindex")).toBeUndefined();
  });

  it("renders an empty slot while editing as a button that adds a sound", async () => {
    const w = mountPad(fixtureEmpty(), { editing: true });
    await w.trigger("click");
    expect(w.emitted("select")).toHaveLength(1);
    expect(w.element.tagName).toBe("BUTTON");
    expect(w.attributes("data-pad-state")).toBe("empty");
  });

  it("says why a blocked pad is blocked, in words on the pad", () => {
    const w = mountPad(fixtureCell({ light: "blocked", blockedReason: "Spotify: this device only" }));
    expect(w.text()).toContain("Spotify: this device only");
    expect(w.get("[data-pad-state]").attributes("aria-label")).toContain("Spotify: this device only");
  });

  it("shows the chip for the active tool: Loop off on a non-looping pad, Stop only when audible", () => {
    expect(mountPad(fixtureCell({ loop: false }), { tool: "loop" }).find("[data-tool-chip]").text()).toBe("Loop off");
    expect(mountPad(fixtureCell({ light: "ready" }), { tool: "stop" }).find("[data-tool-chip]").exists()).toBe(false);
    expect(mountPad(fixtureCell({ light: "playing" }), { tool: "stop" }).find("[data-tool-chip]").text()).toBe("Stop");
    expect(mountPad(fixtureCell({ volume: 0.42 }), { tool: "volume" }).find("[data-tool-chip]").text()).toBe("42%");
  });

  it("marks one dot per take and fills the next one", () => {
    const w = mountPad(fixtureCell({ takes: 3, nextTake: 1 }));
    const dots = w.findAll("[title='3 takes'] > span");
    expect(dots).toHaveLength(3);
    expect(dots.map((d) => d.classes().includes("opacity-100"))).toEqual([false, true, false]);
  });
});

describe("DeckPad guest", () => {
  const guest = fixtureCell({
    padId: null,
    guest: { sourceId: "fight:1", label: "Goblin ambush", target: "playlist-1" },
    name: "Battle theme",
    meta: "From Goblin ambush",
    light: "playing",
  });

  it("draws a guest as a playable pad, not an empty or void slot", () => {
    // Bug: padId === null was read as "empty", so the audio playing by itself had no pad to stop.
    for (const editing of [false, true]) {
      const w = mountPad(guest, { editing });
      expect(w.find("[data-pad-state='playing']").exists()).toBe(true);
      expect(w.text()).toContain("From Goblin ambush");
      expect(w.find("[data-pad-state='empty']").exists()).toBe(false);
      expect(w.find("[data-pad-state='void']").exists()).toBe(false);
    }
  });

  it("presses like a pad", async () => {
    const w = mountPad(guest);
    await w.get("[data-pad-state='playing']").trigger("pointerdown", { button: 0, pointerId: 1 });
    expect(w.emitted("press")).toHaveLength(1);
  });

  it("is not draggable while editing", () => {
    // Bug: dragging a guest would carry a null pad id and drop nothing.
    expect(mountPad(guest, { editing: true }).find("[data-guest]").attributes("draggable")).toBe("false");
  });
});

// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { safeSessionStorage } from "@/lib/safeLocalStorage";
import { createPinia, setActivePinia } from "pinia";
import { useTableUiStore } from "./table";

describe("playing at the AI table", () => {
  beforeEach(() => {
    safeSessionStorage().clear();
    setActivePinia(createPinia());
  });

  // Bug caught: a DM sitting down and still reading the campaign with the DM's own eyes.
  it("puts the shell on the player side as the played character, and takes it off again on leaving", () => {
    const ui = useTableUiStore();
    expect([ui.playingAs, ui.playingAsMemberId]).toEqual([false, null]);
    ui.enterTablePlay("rosie");
    expect([ui.playingAs, ui.playingAsMemberId]).toEqual([true, "rosie"]);
    ui.exitTablePlay();
    expect(ui.tablePlay).toBeNull();
    expect([ui.playingAs, ui.playingAsMemberId]).toEqual([false, null]);
  });

  // Bug caught: a reload in the middle of a sitting dropping the seat, so the router turns the DM away from the story.
  it("is still the played character after a reload of the tab", () => {
    const first = useTableUiStore();
    first.enterTablePlay("rosie");
    first.setTablePlaySession("s1");
    setActivePinia(createPinia());
    const reloaded = useTableUiStore();
    expect(reloaded.tablePlay).toEqual({ memberId: "rosie", sessionId: "s1" });
    expect(reloaded.playingAs).toBe(true);
    expect(reloaded.playingAsMemberId).toBe("rosie");
  });

  // Bug caught: leaving the table and coming back to a new tab state that still claims to be playing.
  it("is not playing after a reload once the table was left", () => {
    const first = useTableUiStore();
    first.enterTablePlay("rosie");
    first.exitTablePlay();
    setActivePinia(createPinia());
    expect(useTableUiStore().tablePlay).toBeNull();
  });

  // Bug caught: hand-edited or stale storage read as a seat at the table for nobody.
  it("reads stored junk as not playing", () => {
    safeSessionStorage().setItem("grimoire:table-play", JSON.stringify({ memberId: "" }));
    setActivePinia(createPinia());
    expect(useTableUiStore().playingAs).toBe(false);
    safeSessionStorage().setItem("grimoire:table-play", "{not json");
    setActivePinia(createPinia());
    expect(useTableUiStore().playingAs).toBe(false);
  });
});

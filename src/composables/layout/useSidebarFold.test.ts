// @vitest-environment happy-dom
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

const narrow = vi.hoisted(() => ({ value: false }));
vi.mock("@/composables/useBreakpoint", () => ({ useBelow: () => ref(narrow.value) }));

/** A fresh module, as after a reload: the saved choice is read once. */
async function load() {
  vi.resetModules();
  return (await import("./useSidebarFold")).useSidebarFold;
}

beforeEach(() => {
  safeLocalStorage().clear();
  narrow.value = false;
});

describe("useSidebarFold (#1437 y5)", () => {
  // Bug caught: a narrow laptop window opening on a full sidebar, or a wide one opening folded.
  it.each([
    [true, true],
    [false, false],
  ])("with nothing saved, below 64rem %s means folded %s", async (below, folded) => {
    narrow.value = below;
    expect((await load())().folded.value).toBe(folded);
  });

  // Bug caught: the width default overriding the player's own choice after a reload, in either direction.
  it.each([true, false])("a saved folded=%s wins over the width default", async (chosen) => {
    narrow.value = !chosen;
    (await load())().toggle();
    // Reload at a width whose default is the opposite of the choice.
    expect((await load())().folded.value).toBe(chosen);
  });

  // Bug caught: the layout's hotkey folding its own copy while the sidebar on screen stays put.
  it("is one value for the sidebar and the hotkey", async () => {
    const useSidebarFold = await load();
    const sidebar = useSidebarFold();
    useSidebarFold().toggle();
    expect(sidebar.folded.value).toBe(true);
  });
});

// @vitest-environment happy-dom
import { reactive, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

const narrow = vi.hoisted(() => ({ value: false }));
vi.mock("@/composables/useBreakpoint", () => ({ useBelow: () => ref(narrow.value) }));
const route = reactive({ path: "/npcs", name: "npcs" });
const auth = reactive({ user: { id: "u1" } });
vi.mock("vue-router", () => ({ useRoute: () => route }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));

/** A fresh module, as after a reload: the saved choice is read once. */
async function load() {
  vi.resetModules();
  return (await import("./useSidebarFold")).useSidebarFold;
}

async function loadDm() {
  vi.resetModules();
  return (await import("./useSidebarFold")).useDmSidebarFold;
}

function goTo(path: string, name: string) {
  Object.assign(route, { path, name });
}

beforeEach(() => {
  safeLocalStorage().clear();
  narrow.value = false;
  auth.user = { id: "u1" };
  goTo("/npcs", "npcs");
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

describe("useDmSidebarFold (#1437)", () => {
  // Bug caught: the runner opening with the full sidebar, or the rail leaking onto the page left for.
  it("opens the runner as a rail and the NPC list full", async () => {
    const fold = (await loadDm())();
    expect(fold.folded.value).toBe(false);
    goTo("/encounters/e1/run", "encounter-run");
    expect(fold.folded.value).toBe(true);
  });

  // Bug caught: one fold for the whole app, or a detail page not sharing its list's choice.
  it("folding on NPCs folds NPC pages and leaves Quests open", async () => {
    const fold = (await loadDm())();
    fold.toggle();
    goTo("/npcs/n1", "npc-detail");
    expect(fold.folded.value).toBe(true);
    goTo("/quests", "quests");
    expect(fold.folded.value).toBe(false);
  });

  // Bug caught: the runner's choice forgotten on reload, so every fight opens as a rail again.
  it("remembers an opened runner after a reload", async () => {
    goTo("/encounters/e1/run", "encounter-run");
    (await loadDm())().toggle();
    expect((await loadDm())().folded.value).toBe(false);
  });

  // Bug caught: the choice kept per device, so the next account inherits it.
  it("keeps each account's choice to itself", async () => {
    const fold = (await loadDm())();
    fold.toggle();
    auth.user = { id: "u2" };
    expect(fold.folded.value).toBe(false);
  });

  // Bug caught: the layout's hotkey folding its own copy while the sidebar on screen stays put.
  it("is one value for the sidebar and the hotkey", async () => {
    const useDmSidebarFold = await loadDm();
    const sidebar = useDmSidebarFold();
    expect(sidebar.folded.value).toBe(false);
    useDmSidebarFold().toggle();
    expect(sidebar.folded.value).toBe(true);
  });

  // Bug caught: the DM fold writing over the player's, or the player's key renamed and every saved fold lost.
  it("leaves the player's saved fold alone", async () => {
    safeLocalStorage().setItem("grimoire_player_sidebar_folded", "1");
    (await loadDm())().toggle();
    expect(safeLocalStorage().getItem("grimoire_player_sidebar_folded")).toBe("1");
    expect((await load())().folded.value).toBe(true);
  });
});

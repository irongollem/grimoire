// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, ref } from "vue";
import { useAppUiStore } from "@/stores/ui/app";
import { useAskUiStore } from "@/stores/ui/ask";
import { useLookupUiStore } from "@/stores/ui/lookup";

const wide = ref(false);
const canAsk = ref(true);
vi.mock("@vueuse/core", async (importOriginal) => ({ ...(await importOriginal<object>()), useMediaQuery: () => wide }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useAbove: () => ref(true) }));
const playerCanAsk = ref(true);
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => canAsk, useCanOpenPlayerFamiliar: () => playerCanAsk }));
vi.mock("@/lib/motion", () => ({ railTransition: () => ({}) }));
vi.mock("vue-router", () => ({ useRoute: () => ({ meta: {} }) }));

import SideDock from "./SideDock.vue";

const mountDock = (props: { contained?: boolean; lookupDocked?: boolean } = {}) => mount(SideDock, { props, global: { stubs: { Transition: false } } });

describe("SideDock", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    wide.value = false;
    canAsk.value = true;
    playerCanAsk.value = true;
  });

  // Bug caught: chat and the Familiar open together again, as two columns.
  it("opening the chat closes the Familiar, and the reverse", async () => {
    const appUi = useAppUiStore();
    const ask = useAskUiStore();
    const w = mountDock();
    ask.openPanel();
    await nextTick();
    appUi.chatOpen = true;
    await nextTick();
    expect(ask.open).toBe(false);
    expect(appUi.chatOpen).toBe(true);
    ask.openPanel();
    await nextTick();
    expect(appUi.chatOpen).toBe(false);
    expect(ask.open).toBe(true);
    w.unmount();
  });

  // Bug caught: a tab that opens its own body without closing the other leaves two bodies claiming the dock.
  it("a tab opens its own and closes the other", async () => {
    const appUi = useAppUiStore();
    const ask = useAskUiStore();
    appUi.chatOpen = true;
    const w = mountDock();
    await w.get('[data-testid="side-dock-tab-familiar"]').trigger("click");
    expect(ask.open).toBe(true);
    expect(appUi.chatOpen).toBe(false);
    await w.get('[data-testid="side-dock-tab-chat"]').trigger("click");
    expect(appUi.chatOpen).toBe(true);
    expect(ask.open).toBe(false);
    w.unmount();
  });

  // Bug caught: Look up opening as a second column beside the chat or the Familiar, or one of them over it.
  it.each(["chat", "Familiar"] as const)("Look up and the %s close each other", async (other) => {
    const appUi = useAppUiStore();
    const ask = useAskUiStore();
    const lookup = useLookupUiStore();
    const openOther = () => (other === "chat" ? (appUi.chatOpen = true) : ask.openPanel());
    const otherOpen = () => (other === "chat" ? appUi.chatOpen : ask.open);
    const w = mountDock();
    openOther();
    await nextTick();
    await w.get('[data-testid="side-dock-tab-lookup"]').trigger("click");
    expect([lookup.open, otherOpen()]).toEqual([true, false]);
    openOther();
    await nextTick();
    expect([lookup.open, otherOpen()]).toEqual([false, true]);
    w.unmount();
  });

  // Bug caught: a sheet's Search also putting up an empty column in the player layout, or losing the chat's way into it.
  it("keeps a contained dock out of sight while Search is a sheet, and offers no tab for it", async () => {
    const lookup = useLookupUiStore();
    lookup.openPanel();
    const w = mountDock({ contained: true });
    await nextTick();
    expect(lookup.open).toBe(true);
    const column = () => w.get<HTMLElement>('[data-testid="side-dock"]').element.style.display;
    expect(column()).toBe("none");
    useAppUiStore().chatOpen = true;
    await nextTick();
    expect(column()).toBe("");
    expect(w.find('[data-testid="side-dock-tab-lookup"]').exists()).toBe(false);
    w.unmount();
  });

  // Bug caught: a player with a sidebar given no way back to Search from the chat, or one labelled like the DM's.
  it("gives a contained dock with docked Search a Search tab", async () => {
    useAppUiStore().chatOpen = true;
    const w = mountDock({ contained: true, lookupDocked: true });
    await w.get('[data-testid="side-dock-tab-lookup"]').trigger("click");
    expect(w.get('[data-testid="side-dock-tab-lookup"]').text()).toBe("Search");
    expect([useLookupUiStore().open, useAppUiStore().chatOpen]).toEqual([true, false]);
    expect(w.get<HTMLElement>('[data-testid="side-dock"]').element.style.display).toBe("");
    w.unmount();
  });

  // Bug caught: the unread dot lost with the chat's own column, so a DM in the Familiar never learns a message came.
  it("shows the unread dot on the Chat tab only when there is unread", async () => {
    const appUi = useAppUiStore();
    const ask = useAskUiStore();
    ask.openPanel();
    appUi.chatHasUnread = true;
    const w = mountDock();
    expect(w.find('[data-testid="side-dock-tab-chat"] [data-testid="side-dock-unread"]').exists()).toBe(true);
    appUi.chatHasUnread = false;
    await nextTick();
    expect(w.find('[data-testid="side-dock-unread"]').exists()).toBe(false);
    w.unmount();
  });

  // Bug caught: Close shutting only the chat, leaving the Familiar's column up (or the reverse).
  it("the close button closes whichever is open", async () => {
    const ask = useAskUiStore();
    const appUi = useAppUiStore();
    ask.openPanel();
    const w = mountDock();
    await w.get('[data-testid="side-dock-close"]').trigger("click");
    expect(ask.open).toBe(false);
    appUi.chatOpen = true;
    await nextTick();
    await w.get('[data-testid="side-dock-close"]').trigger("click");
    expect(appUi.chatOpen).toBe(false);
    await nextTick();
    useLookupUiStore().openPanel();
    await nextTick();
    await w.get('[data-testid="side-dock-close"]').trigger("click");
    expect(useLookupUiStore().open).toBe(false);
    await nextTick();
    expect(w.find('[data-testid="side-dock"]').exists()).toBe(false);
    w.unmount();
  });

  // Bug caught: the dock always in the flow (squashing a 1100px page) or always floating (covering it on a wide screen).
  it("pushes the page when there is room and slides over it when there is not", async () => {
    useAppUiStore().chatOpen = true;
    const w = mountDock();
    expect(w.get('[data-testid="side-dock"]').attributes("data-mode")).toBe("overlay");
    expect(w.get('[data-testid="side-dock"]').classes()).toContain("fixed");
    wide.value = true;
    await nextTick();
    expect(w.get('[data-testid="side-dock"]').attributes("data-mode")).toBe("push");
    expect(w.get('[data-testid="side-dock"]').classes()).not.toContain("fixed");
    w.unmount();
  });

  // Bug caught: the player's dock always in the flow, leaving the sheet a third of a laptop screen beside the sidebar
  // and the fight panel (#1437); or floating over the whole window instead of inside the player's content row.
  it("slides over the player's content row when there is no room and joins the flow when there is", async () => {
    useAppUiStore().chatOpen = true;
    const w = mountDock({ contained: true });
    const dock = () => w.get('[data-testid="side-dock"]');
    expect(dock().attributes("data-mode")).toBe("overlay");
    expect(dock().classes()).toContain("absolute");
    expect(dock().classes()).not.toContain("fixed");
    wide.value = true;
    await nextTick();
    expect(dock().attributes("data-mode")).toBe("push");
    expect(dock().classes()).not.toContain("absolute");
    w.unmount();
  });

  // Bugs caught: the player layout's dock following the DM rule (no tab for a player, or one for a DM playing a character,
  // with no panel behind it), or the DM's following the player rule.
  it.each([
    { layout: "player", contained: true, dm: true, player: false, tab: false },
    { layout: "player", contained: true, dm: false, player: true, tab: true },
    { layout: "DM", contained: false, dm: false, player: true, tab: false },
    { layout: "DM", contained: false, dm: true, player: false, tab: true },
  ])("the $layout dock with DM $dm, player $player: Familiar tab $tab", ({ contained, dm, player, tab }) => {
    canAsk.value = dm;
    playerCanAsk.value = player;
    useAppUiStore().chatOpen = true;
    const w = mountDock({ contained });
    expect(w.find('[data-testid="side-dock-tab-familiar"]').exists()).toBe(tab);
    w.unmount();
  });

  // Bug caught: the dock opened from inside a modal sheet sat behind its backdrop, dimmed and unclickable.
  it("publishes its width while it is on screen, so a modal keeps clear of it, and takes it back when it closes", async () => {
    useLookupUiStore().openPanel();
    const lookedUp = mountDock();
    expect(document.documentElement.style.getPropertyValue("--dock-right")).toBe("26rem");
    useLookupUiStore().closePanel();
    await nextTick();
    lookedUp.unmount();
    const ask = useAskUiStore();
    const w = mountDock();
    expect(document.documentElement.style.getPropertyValue("--dock-right")).toBe("");
    ask.openPanel();
    await nextTick();
    expect(document.documentElement.style.getPropertyValue("--dock-right")).toBe("26rem");
    ask.closePanel();
    await nextTick();
    expect(document.documentElement.style.getPropertyValue("--dock-right")).toBe("");
    w.unmount();
  });

  it("a contained dock (the player layout) leaves modals the whole screen", async () => {
    useAskUiStore().openPanel();
    const w = mountDock({ contained: true });
    await nextTick();
    expect(document.documentElement.style.getPropertyValue("--dock-right")).toBe("");
    w.unmount();
  });
});

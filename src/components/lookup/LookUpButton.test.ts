// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";

const h = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return { unread: ref(false), allowed: ref(true), mac: ref(true), openPanel: vi.fn() };
});
vi.mock("@/composables/layout/useCanLookUp", () => ({ useCanLookUp: () => h.allowed }));
vi.mock("@/stores/ui/lookup", () => ({ useLookupUiStore: () => ({ openPanel: h.openPanel }) }));
vi.mock("@/stores/ui/ask", () => ({ useAskUiStore: () => ({ get hasUnread() { return h.unread.value; } }) }));
vi.mock("@/lib/hotkeys", async (orig) => ({ ...(await orig<object>()), isMacPlatform: () => h.mac.value }));

import LookUpButton from "./LookUpButton.vue";

describe("LookUpButton", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    h.allowed.value = true;
    h.unread.value = false;
    h.openPanel.mockReset();
  });

  // Bug: the key was printed as Ctrl+K on a Mac (or the reverse), so the DM never learned the real shortcut.
  it.each([[true, "⌘K"], [false, "Ctrl+K"]])("prints the key for this machine (mac %s)", (mac, printed) => {
    h.mac.value = mac;
    const w = mount(LookUpButton, { props: { labelAlways: true } });
    expect(w.text()).toContain("Look up");
    expect(w.find("kbd").text()).toBe(printed);
  });

  it("opens the lookup panel the hotkey opens", async () => {
    await mount(LookUpButton).get("button").trigger("click");
    expect(h.openPanel).toHaveBeenCalledTimes(1);
  });

  // Bug: a player's portal has no Look up; a button that opened nothing would be a dead control.
  it("is absent for someone who cannot look things up", () => {
    h.allowed.value = false;
    expect(mount(LookUpButton).find("button").exists()).toBe(false);
  });

  // Bug: the unread dot vanished with AskButton, or showed on a button that was not asked to carry it.
  it.each([
    { show: true, unread: true, dot: true },
    { show: true, unread: false, dot: false },
    { show: false, unread: true, dot: false },
  ])("dot with showAskUnread $show and unread $unread is $dot", ({ show, unread, dot }) => {
    h.unread.value = unread;
    expect(mount(LookUpButton, { props: { showAskUnread: show } }).find('[data-testid="ask-unread"]').exists()).toBe(dot);
  });
});

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";

const env = vi.hoisted(() => ({ barNav: false, toggle: vi.fn(), fullscreenMobile: false, mobile: false }));
vi.mock("vue-router", () => ({ useRoute: () => ({ meta: { fullscreenMobile: env.fullscreenMobile }, query: {}, matched: [] }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useIsMobile: () => ref(env.mobile),
  useIsBarNav: () => ref(env.barNav),
}));
vi.mock("@/composables/layout/useSidebarFold", () => ({ useDmSidebarFold: () => ({ folded: ref(true), toggle: env.toggle }) }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ref(false), useCanAskInWords: () => ref(false) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ currentRole: "dm", isChildAccount: false }) }));
vi.mock("@/composables/ai/useBackgroundIndexing", () => ({ useBackgroundIndexing: vi.fn() }));
vi.mock("@/composables/npcs/useCampaignSecrets", () => ({ provideSecretDisclosures: vi.fn() }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({ useCampaignPresence: vi.fn() }));
vi.mock("@/composables/campaign/useCampaignLiveSync", () => ({ useCampaignLiveSync: vi.fn() }));
vi.mock("@/composables/soundboard/useAudioThemeTriggers", () => ({ useAudioThemeTriggers: vi.fn() }));
vi.mock("@/composables/campaign/usePartyAmbience", () => ({ usePartyAmbience: vi.fn() }));
vi.mock("@/composables/billing/useQuota", () => ({ isOverQuota: () => false, useQuota: () => ({ quota: ref(undefined) }) }));
vi.mock("@/lib/afterFirstPaint", () => ({ afterFirstPaint: () => () => undefined }));

import DefaultLayout from "./DefaultLayout.vue";
import AppSidebar from "@/components/layout/AppSidebar.vue";
import AppTopBar from "@/components/layout/AppTopBar.vue";
import DmBottomNav from "@/components/layout/DmBottomNav.vue";
import CampaignChat from "@/components/chat/CampaignChat.vue";
import { isMacPlatform } from "@/lib/hotkeys";
import { useAppUiStore } from "@/stores/ui/app";

afterEach(() => {
  env.barNav = false;
  env.fullscreenMobile = false;
  env.mobile = false;
  env.toggle.mockReset();
  document.body.innerHTML = "";
});

/** The shell as a screen leaves it: `editorFocus` alone is chromeless, with "rail" it is the runner or the book editor. */
function shell(editorFocus: boolean, focusSidebar: "none" | "rail") {
  setActivePinia(createPinia());
  const ui = useAppUiStore();
  ui.editorFocus = editorFocus;
  ui.focusSidebar = focusSidebar;
  return shallowMount(DefaultLayout, { attachTo: document.body });
}

/** mod+\ with the caret in a field, as it is in the book editor. */
function pressFold() {
  const field = document.body.appendChild(document.createElement("input"));
  const mod = isMacPlatform() ? { metaKey: true } : { ctrlKey: true };
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", bubbles: true, ...mod }));
}

describe("DefaultLayout and the sidebar (#1437)", () => {
  // Bug caught: the runner drawn with no sidebar, a chromeless editor keeping one, or a bar returning over either.
  it.each([
    { screen: "an ordinary page", focus: false, keep: "none" as const, sidebar: true, bars: true },
    { screen: "the runner", focus: true, keep: "rail" as const, sidebar: true, bars: false },
    { screen: "a chromeless editor", focus: true, keep: "none" as const, sidebar: false, bars: false },
  ])("$screen has sidebar $sidebar and bars $bars", ({ focus, keep, sidebar, bars }) => {
    const w = shell(focus, keep);
    expect(w.findComponent(AppSidebar).exists()).toBe(sidebar);
    expect(w.findComponent(AppTopBar).exists()).toBe(bars);
    expect(w.findComponent(DmBottomNav).exists()).toBe(bars);
    w.unmount();
  });

  // Bug caught: mod+\ unregistered, swallowed by the book's text, or flipping a saved fold where no sidebar shows.
  it.each([
    { where: "the runner", focus: true, keep: "rail" as const, barNav: false, folds: 1 },
    { where: "a chromeless editor", focus: true, keep: "none" as const, barNav: false, folds: 0 },
    { where: "a bottom-bar device", focus: false, keep: "none" as const, barNav: true, folds: 0 },
  ])("mod+\\ on $where folds $folds time(s)", ({ focus, keep, barNav, folds }) => {
    env.barNav = barNav;
    const w = shell(focus, keep);
    pressFold();
    expect(env.toggle).toHaveBeenCalledTimes(folds);
    w.unmount();
  });
});

describe("DefaultLayout and the edge chat tab (#1437 p2)", () => {
  // Bug caught: two Chat entries on a phone (top bar button plus the edge tab), or the tab vanishing where it is
  // the only way to chat: desktop, a full-screen phone page (no top bar) and a chromeless editor.
  it.each([
    { where: "a phone with the top bar", barNav: true, mobile: true, fullscreen: false, focus: false, hidden: true },
    { where: "a desktop", barNav: false, mobile: false, fullscreen: false, focus: false, hidden: false },
    { where: "a full-screen phone page", barNav: true, mobile: true, fullscreen: true, focus: false, hidden: false },
    { where: "a chromeless editor on a bar device", barNav: true, mobile: false, fullscreen: false, focus: true, hidden: false },
  ])("on $where the edge tab is hidden: $hidden", ({ barNav, mobile, fullscreen, focus, hidden }) => {
    env.barNav = barNav;
    env.mobile = mobile;
    env.fullscreenMobile = fullscreen;
    const w = shell(focus, "none");
    expect(w.findComponent(CampaignChat).props("hideTab")).toBe(hidden);
    w.unmount();
  });
});

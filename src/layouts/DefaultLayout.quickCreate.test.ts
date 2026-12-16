// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";

const auth = vi.hoisted(() => ({ currentRole: "dm", isChildAccount: false }));
vi.mock("vue-router", () => ({ useRoute: () => ({ meta: {}, query: {}, matched: [] }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useIsMobile: () => ref(false) }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ref(false), useCanAskInWords: () => ref(false) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/composables/ai/useBackgroundIndexing", () => ({ useBackgroundIndexing: vi.fn() }));
vi.mock("@/composables/npcs/useCampaignSecrets", () => ({ provideSecretDisclosures: vi.fn() }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({ useCampaignPresence: vi.fn() }));
vi.mock("@/composables/campaign/useCampaignLiveSync", () => ({ useCampaignLiveSync: vi.fn() }));
vi.mock("@/composables/soundboard/useAudioThemeTriggers", () => ({ useAudioThemeTriggers: vi.fn() }));
vi.mock("@/composables/campaign/usePartyAmbience", () => ({ usePartyAmbience: vi.fn() }));
vi.mock("@/composables/billing/useQuota", () => ({ isOverQuota: () => false, useQuota: () => ({ quota: ref(undefined) }) }));
vi.mock("@/lib/afterFirstPaint", () => ({ afterFirstPaint: () => () => undefined }));

import DefaultLayout from "./DefaultLayout.vue";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";

afterEach(() => useQuickCreate().close());

function sheetMounted(role: string): boolean {
  setActivePinia(createPinia());
  auth.currentRole = role;
  useQuickCreate().open("npc");
  const w = shallowMount(DefaultLayout, { global: { stubs: { QuickCreateSheet: true } } });
  const mounted = w.find("quick-create-sheet-stub").exists();
  w.unmount();
  return mounted;
}

describe("DefaultLayout and Quick create", () => {
  // Bug caught: a player who asks for quick create is handed the DM's create sheet, or the DM gets none.
  it("mounts the sheet for a DM who asked, and never for a player", () => {
    expect(sheetMounted("dm")).toBe(true);
    expect(sheetMounted("player")).toBe(false);
  });
});

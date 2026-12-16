// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";

vi.mock("vue-router", () => ({ useRoute: () => ({ meta: {}, query: {}, matched: [] }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useIsMobile: () => ref(false) }));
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
import { useLookupUiStore } from "@/stores/ui/lookup";

const state = () => {
  const lookup = useLookupUiStore();
  return [lookup.open, lookup.subject, lookup.playerSubject];
};

describe("DefaultLayout and the player's Search", () => {
  // Bug caught: the DM's open NPC still standing in the store when the player portal (or back again) draws its search.
  it("forgets what was being read on the way in and on the way out", () => {
    setActivePinia(createPinia());
    const lookup = useLookupUiStore();
    lookup.showRow({ kind: "item", id: "i1", name: "Rope", note: "your inventory" });
    const w = shallowMount(DefaultLayout);
    expect(state()).toEqual([false, null, null]);

    lookup.show({ kind: "npc", id: "n1", name: "The Steward" });
    w.unmount();
    expect(state()).toEqual([false, null, null]);
  });
});

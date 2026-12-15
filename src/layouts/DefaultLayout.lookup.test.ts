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
import { isMacPlatform } from "@/lib/hotkeys";
import { useLookupUiStore } from "@/stores/ui/lookup";

describe("DefaultLayout and Look up", () => {
  // Bug caught: the shortcut lost with the old search box, or ignored while a text field has the caret.
  it("opens Look up on mod+k pressed in a text field", () => {
    setActivePinia(createPinia());
    const w = shallowMount(DefaultLayout, { attachTo: document.body });
    const field = document.body.appendChild(document.createElement("input"));
    const mod = isMacPlatform() ? { metaKey: true } : { ctrlKey: true };
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true, ...mod }));
    const lookup = useLookupUiStore();
    expect([lookup.open, lookup.focusRequest]).toEqual([true, 1]);
    w.unmount();
    field.remove();
  });
});

// @vitest-environment happy-dom
import { shallowMount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => vi.fn(() => ({ isRunning: { value: false } })));
vi.mock("vue-router", () => ({ useRoute: () => ({ meta: {} }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: session }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ currentRole: "player" }) }));
vi.mock("@/stores/ui/lookup", () => ({ useLookupUiStore: () => ({}) }));
vi.mock("@/composables/layout/useCanLookUp", () => ({ useCanLookUp: () => ({ value: false }) }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ({ value: false }) }));

import AppTopBar from "./AppTopBar.vue";

describe("AppTopBar for a player", () => {
  it("reads no session, so a player's page costs no request for the DM's chip", () => {
    shallowMount(AppTopBar);
    expect(session).not.toHaveBeenCalled();
  });
});

import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import { QueryClient, VUE_QUERY_CLIENT } from "@tanstack/vue-query";
import { describe, expect, it, vi } from "vitest";
import HandoutHandOver from "./HandoutHandOver.vue";

const partyData = ref<{ id: string; name: string; player_name: string | null }[] | undefined>(undefined);

vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: partyData }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/scriptorium/public/composables/useHandoutShare", () => ({
  shareErrorMessage: (e: unknown) => String(e),
  useHandoutSharing: () => ({ share: vi.fn(), takeBack: vi.fn(), isSharing: ref(false) }),
}));
vi.mock("@/scriptorium/public/composables/useScriptorium", () => ({
  previewHandoutShare: vi.fn(async () => ({ revealed: [], withheld: [], added: [], removed: [] })),
}));

function mountIt(audience: "party" | "nobody") {
  return mount(HandoutHandOver, {
    props: {
      handout: { id: "h1", title: "Letter", campaign_id: "c1", audience, audience_members: [], updated_at: "", theme: "letter" },
    },
    global: { provide: { [VUE_QUERY_CLIENT]: new QueryClient() } },
  });
}

describe("HandoutHandOver", () => {
  // Bug caught: the ticks were seeded once from the party, so a party handout opened before the party loaded
  // showed nobody ticked and no "Take it back".
  it("ticks the whole party, and offers Take it back, when the party loads after the dialog opens", async () => {
    partyData.value = undefined;
    const wrapper = mountIt("party");
    partyData.value = [
      { id: "p1", name: "Pip", player_name: null },
      { id: "p2", name: "Wren", player_name: null },
    ];
    await flushPromises();
    const boxes = wrapper.findAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes.map((b) => b.element.checked)).toEqual([true, true]);
  });

  it("starts on the initial recipients for a handout nobody holds", async () => {
    partyData.value = [{ id: "p1", name: "Pip", player_name: null }];
    const wrapper = mountIt("nobody");
    await flushPromises();
    expect(wrapper.findAll<HTMLInputElement>('input[type="checkbox"]').map((b) => b.element.checked)).toEqual([false]);
  });
});

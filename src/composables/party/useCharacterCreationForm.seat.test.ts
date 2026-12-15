import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({
  supabase: fake.client,
  getCurrentUser: () => ({ id: "user-1" }),
}));
vi.mock("@/lib/observability/sentry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/observability/sentry")>()),
  reportHandledError: vi.fn(),
}));
// The fake does not mint ids, and the save reads its own row back by id.
vi.mock("@/composables/party/useParty", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/party/useParty")>()),
  useCreatePartyMember: () => ({
    mutateAsync: async (member: Record<string, unknown>) => {
      const row = { ...member, id: "pm-1", user_id: "user-1", level: 1 };
      fake.seed("party_members", [row]);
      return row;
    },
  }),
}));
vi.mock("vue-router", () => ({
  useRouter: () => ({ push: vi.fn(), options: { history: { state: {} } } }),
  useRoute: () => ({ name: "party-member-new", query: {} }),
}));

import { useCharacterCreationForm, type CharacterCreationForm } from "./useCharacterCreationForm";
import { recordStartingGrants } from "./useCharacterEquipmentSeeding";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";

function mountForm() {
  let form!: CharacterCreationForm;
  mount(defineComponent({ setup() { form = useCharacterCreationForm(); return () => null; } }), {
    global: { plugins: [createPinia(), [VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return form;
}

describe("a character saved at Background is whole: its background's equipment is granted by the save", () => {
  beforeEach(() => {
    fake.reset();
    setActivePinia(createPinia());
  });

  it("puts the background's items in the roster character's table inventory without waiting for the class or Done", async () => {
    fake.seed("library_items", [{
      id: "item-rope", name: "Rope", bundle_items: null, ruleset: "2024", source_document_key: "srd-2024",
    }]);
    fake.seed("backgrounds", [{
      id: "00000000-0000-4000-8000-000000000002", name: "Sailor", ruleset: "2024", user_id: "user-1",
      equipment: "Unrelated flavour text", equipment_grants: { a: { items: [{ library_item_id: "item-rope", quantity: 1 }], coins: [] }, b: null }, skill_proficiencies: [], tool_proficiencies: [], languages: [],
    }]);
    const form = mountForm();
    (useAuthStore() as unknown as { user: { id: string } }).user = { id: "user-1" };
    useCampaignStore().activeCampaignId = "camp-1";
    form.chooseRuleset("2024");
    form.f.name = "Ayla";
    await flushPromises();
    form.onBackgroundSelect("00000000-0000-4000-8000-000000000002");
    await flushPromises();

    expect(await form.createCharacter()).toBe(true);

    // Catches the replay living only in finish(): a DM who left mid-class-step had a classless character with no gear.
    expect(fake.rows("party_inventory")).toEqual([
      expect.objectContaining({ name: "Rope", carried_by: "pm-1", campaign_id: "camp-1" }),
    ]);
    expect(fake.rows("party_members")[0]?.class_choices).not.toHaveProperty("starting_grants");
  });
});

describe("the class's equipment is added to the background's, never over it", () => {
  beforeEach(() => fake.reset());

  it("keeps the background items still waiting for a table when the class bundle is recorded", async () => {
    fake.seed("party_members", [{
      id: "pm-1",
      class_choices: { starting_grants: { class_name: null, class_choice: null, background_items: [{ library_item_id: "item-rope", quantity: 1 }] } },
    }]);
    await recordStartingGrants("pm-1", { class_name: "Fighter", class_choice: "b", background_items: [] });
    // Catches a plain overwrite: recording the class's bundle at Done wiped the background's items.
    expect(fake.rows("party_members")[0]?.class_choices).toEqual({
      starting_grants: { class_name: "Fighter", class_choice: "b", background_items: [{ library_item_id: "item-rope", quantity: 1 }] },
    });
  });
});

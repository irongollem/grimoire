import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const mocks = vi.hoisted(() => ({ updateNpc: vi.fn(), updateLocation: vi.fn(), npcs: [] as Record<string, unknown>[], documents: [] as Record<string, unknown>[] }));

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: () => ({ data: ref(mocks.npcs) }),
  useUpdateNpc: () => ({ mutateAsync: mocks.updateNpc }),
}));
vi.mock("@/composables/locations/useLocations", () => ({ useUpdateLocation: () => ({ mutateAsync: mocks.updateLocation }) }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: ref([{ id: "pc-1" }, { id: "pc-2" }]) }) }));
vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({
  useDiscoveredKeys: () => ref(new Set<string>()),
  useToggleMonsterDiscovery: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/monsters/useMonsterIndex", () => ({ useMonsterIndex: () => ({ data: ref([]) }) }));
vi.mock("@/scriptorium/public/composables/useHandoutShare", () => ({ useHandoutSharing: () => ({ share: vi.fn() }) }));
vi.mock("@/scriptorium/public/composables/useScriptorium", () => ({ useScriptoriumDocuments: () => ({ data: ref(mocks.documents) }) }));

import { useShareCandidates, type ShareKind } from "@/composables/sessions/useShareCandidates";

function mountCandidates(kind: ShareKind) {
  let out!: ReturnType<typeof useShareCandidates>;
  mount(defineComponent({ setup() { out = useShareCandidates(ref(kind)); return () => null; } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

describe("useShareCandidates on the audience value (#1292 PR 6b)", () => {
  beforeEach(() => {
    fake.reset();
    mocks.updateNpc.mockReset();
    mocks.updateLocation.mockReset();
    mocks.npcs = [
      { id: "n-hidden", name: "Hidden", campaign_id: "c1", audience: "nobody", audience_members: [], player_visible_fields: [] },
      { id: "n-party", name: "Known to all", campaign_id: "c1", audience: "party", audience_members: [], player_visible_fields: ["name"] },
      { id: "n-one", name: "Known to one", campaign_id: "c1", audience: "members", audience_members: ["pc-1"], player_visible_fields: ["name"] },
    ];
  });

  it("offers only the people nobody has been told about, whoever else holds a stored audience", async () => {
    const { options } = mountCandidates("person");
    expect(options.value.map((o) => o.id)).toEqual(["n-hidden"]);
  });

  it("offers only the places stored as nobody", async () => {
    fake.seed("locations", [
      { id: "l-hidden", name: "Cellar", campaign_id: "c1", audience: "nobody", audience_members: [] },
      { id: "l-party", name: "Square", campaign_id: "c1", audience: "party", audience_members: [] },
      { id: "l-some", name: "Attic", campaign_id: "c1", audience: "members", audience_members: ["pc-1"] },
    ]);
    const { options } = mountCandidates("place");
    await flushPromises();
    expect(options.value.map((o) => o.id)).toEqual(["l-hidden"]);
  });

  // Bug caught: a handout already shown to the party or to some characters offered again as "forgot to share".
  it("offers only the handouts stored as nobody (#1292 PR 6c)", () => {
    mocks.documents = [
      { id: "h-hidden", title: "Map scrap", campaign_id: "c1", audience: "nobody", audience_members: [] },
      { id: "h-party", title: "Notice", campaign_id: "c1", audience: "party", audience_members: [] },
      { id: "h-some", title: "Letter", campaign_id: "c1", audience: "members", audience_members: ["pc-1"] },
    ];
    const { options } = mountCandidates("handout");
    expect(options.value.map((o) => o.id)).toEqual(["h-hidden"]);
  });

  it("shares a person with everyone ticked as the party itself, and with some as those members", async () => {
    const { share } = mountCandidates("person");
    await share("n-hidden", ["pc-1", "pc-2"]);
    expect(mocks.updateNpc.mock.calls[0][0]).toMatchObject({ id: "n-hidden", update: { audience: "party", audience_members: [] } });
    await share("n-hidden", ["pc-2"]);
    expect(mocks.updateNpc.mock.calls[1][0]).toMatchObject({ update: { audience: "members", audience_members: ["pc-2"] } });
  });

  it("shares a place the same way", async () => {
    const { share } = mountCandidates("place");
    await share("l1", ["pc-1", "pc-2"]);
    expect(mocks.updateLocation).toHaveBeenCalledWith({ id: "l1", update: { audience: "party", audience_members: [] } });
  });
});

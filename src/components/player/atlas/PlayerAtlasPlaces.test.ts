// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import PlayerAtlasPlaces from "./PlayerAtlasPlaces.vue";
import { playerAtlasSource } from "@/composables/locations/atlasPlayerSource";
import { ATLAS_SOURCE } from "@/composables/locations/atlasSource";
import { useCampaignStore } from "@/stores/campaign";
import { usePlayerUiStore } from "@/stores/ui/player";
import type { Campaign } from "@/types/campaign.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("vue-router", () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({}) }));

const place = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, parent_id: null, location_type: "town", tags: [], sort_order: null, player_summary: null, description: null,
  era_start: null, era_end: null, is_battle_map: false, map_url: null, map_layer_url: null, grid_calibration: null,
  plan_size: null, ...extra,
});
const text = (words: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: words }] }] });

let favourites: string[] = [];
let unread: string[] = [];
let revealed: ReturnType<typeof place>[] = [];

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  fake.reset();
  favourites = [];
  unread = [];
  revealed = [
    place("m", "Mill", { description: text("a red wheel"), tags: ["smugglers"] }),
    place("i", "Inn", { player_summary: "Warm beds" }),
  ];
  fake.onRpc("get_player_visible_locations", () => revealed);
  fake.onRpc("get_my_unread", () => unread.map((entity_id) => ({ kind: "location", entity_id })));
    const campaign = useCampaignStore();
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = { id: "c1", current_location_id: null } as unknown as Campaign;
});

async function mountCard(open = true) {
  fake.seed("player_favourites", favourites.map((entity_id) => ({ campaign_id: "c1", entity_type: "location", entity_id })));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Host = defineComponent({ props: ["open"], setup: (props) => () => h(PlayerAtlasPlaces, { open: props.open }) });
  const wrapper = mount(Host, {
    props: { open },
    global: { plugins: [[VueQueryPlugin, { queryClient }]], provide: { [ATLAS_SOURCE as symbol]: playerAtlasSource }, directives: { "no-pwm": {} } },
  });
  await flushPromises();
  return wrapper;
}

const rowsFor = async (term: string) => {
  usePlayerUiStore().playerLocationsSearch = term;
  const w = await mountCard();
  return w.findAll("li").map((li) => li.text());
};

describe("PlayerAtlasPlaces", () => {
  // Bugs: the player's search answering from the DM's text search, or losing the summary or the description.
  it("searches the revealed places' own summary and description, and nothing of the DM's", async () => {
    expect((await rowsFor("warm"))[0]).toContain("Inn");
    expect((await rowsFor("red wheel"))[0]).toContain("Mill");
    expect(fake.calls.map((call) => call.target)).not.toContain("search_campaign_location_text");
    expect(fake.calls.map((call) => call.target)).not.toContain("locations");
  });

  // Bug: a DM's tag on a place found, and so confirmed, by a player typing it.
  it("does not answer a search for a tag", async () => {
    expect(await rowsFor("smugglers")).toEqual([]);
  });

  // Bug: the DM's filter state shared with the player's card, or Clear resetting the wrong store.
  it("keeps its filter in the player's store and clears it there", async () => {
    usePlayerUiStore().playerLocationsSearch = "inn";
    const w = await mountCard();
    expect(w.findAll("li")).toHaveLength(1);
    await w.findAll("button").find((b) => b.text() === "Clear")!.trigger("click");
    expect(usePlayerUiStore().playerLocationsSearch).toBe("");
  });

  // Bugs: favourites not pinned, or still pinned over a search's results.
  it("pins the favourites, and hides them while filtering", async () => {
    favourites = ["m"];
    const w = await mountCard();
    expect(w.get('[data-testid="atlas-favourites"]').text()).toContain("Mill");
    usePlayerUiStore().playerLocationsFilterType = "town";
    await flushPromises();
    expect(w.find('[data-testid="atlas-favourites"]').exists()).toBe(false);
  });

  // Bug: the new dot lost on the way from the unread set to a row.
  it("dots the unread place and no other", async () => {
    unread = ["i"];
    const w = await mountCard();
    const dotted = w.findAll("li").filter((li) => li.find('[title="New"]').exists()).map((li) => li.text());
    expect(dotted).toHaveLength(1);
    expect(dotted[0]).toContain("Inn");
  });

  // Bug: the folded slip counting anything but the revealed places.
  it("counts the revealed places on the folded slip", async () => {
    expect((await mountCard(false)).text()).toContain("Places · 2");
  });

  // Bug: a player with nothing revealed offered the DM's "add your first location".
  it("says plainly that nothing is shared", async () => {
    revealed = [];
    const w = await mountCard();
    expect(w.text()).toContain("Your DM hasn't shared any locations with the party.");
    expect(w.text()).not.toContain("Add your first location");
  });
});

// Shared by the tests of the details card's tabs: a place row, the open campaign and the plugins a tab needs.
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createMemoryHistory, createRouter } from "vue-router";
import type { Campaign } from "@/types/campaign.types";
import type { Location, LocationType } from "@/types/location.types";

export const placeRow = (id: string, location_type: LocationType, over: Partial<Location> = {}) =>
  ({
    id, name: id, location_type, campaign_id: "c1", user_id: "dm", parent_id: null, related_location_ids: [], description: null,
    player_summary: null, npc_owner_id: null, is_level: false, is_battle_map: false, sort_order: null, era_start: null, era_end: null,
    map_url: null, map_layer_url: null, map_layer_stand_url: null, plan_size: null, ...over,
  }) as unknown as Location;

export const openCampaign = (current_location_id: string | null = null) =>
  ({ id: "c1", user_id: "dm", current_location_id }) as unknown as Campaign;

export function tabPlugins() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/:p(.*)", component: { template: "<div />" } }] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return [router, [VueQueryPlugin, { queryClient }] as [typeof VueQueryPlugin, { queryClient: QueryClient }]];
}

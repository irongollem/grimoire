/**
 * The places of the active campaign that are a window on an ancestor's map (#1456, #1460): the slim place list leaves
 * `map_recipe` out (a rolled town's recipe is large), so a window cannot be told from it. A window's recipe is only
 * `{ maker, window }`, so reading just those rows is small. `parseWindow` decides what is a window, as the resolver does.
 */
import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { campaignScopeFilter, ownerKnownFor } from "@/composables/campaign/campaignLibraryScope";
import { LOCATIONS_QUERY_KEY } from "@/composables/locations/useLocations";
import { getCurrentUser, supabase } from "@/lib/supabase";
import { parseWindow } from "@/mapwright/public/window";
import { useCampaignStore } from "@/stores/campaign";

const EMPTY: ReadonlySet<string> = new Set();

export function useWindowPlaceIds() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const { data } = useQuery({
    // Under the locations key, so the campaign's doorbell refreshes it when a window is made or moved.
    queryKey: computed(() => [LOCATIONS_QUERY_KEY, campaignId.value, "windows", campaign.activeCampaign?.user_id ?? null] as const),
    enabled: () => campaignId.value !== null && ownerKnownFor(campaign.activeCampaign, campaignId.value),
    queryFn: async () => {
      const user = getCurrentUser();
      if (!user || campaignId.value === null) throw new Error("Windows read without a signed-in user and a campaign");
      const { data: rows, error } = await supabase
        .from("locations")
        .select("id, map_recipe")
        .or(campaignScopeFilter(campaignId.value, user.id, campaign.activeCampaign?.user_id ?? null))
        .filter("map_recipe->>maker", "eq", "window")
        .overrideTypes<{ id: string; map_recipe: unknown }[], { merge: false }>();
      if (error) throw error;
      return new Set(rows.filter((row) => parseWindow(row.map_recipe)).map((row) => row.id));
    },
  });
  return computed(() => data.value ?? EMPTY);
}

/**
 * Ask Grimoire (#1253): restyle or paint a place's map, with the DM's wording filled in.
 *
 * A place with a rolled map (#1456) opens its roll screen on the paint choice; any other opens the Cartographer's
 * styler at `/locations/:id/map` (`useMapExport` takes the hand-over). Either way the render is the DM's own press,
 * which prices it first. Without a place, the Cartographer's list is where maps are chosen.
 */
import type { AskProposal } from "@edge-shared/agent/askContract";
import { useFetchLocation } from "@/composables/locations/useLocations";
import type { AskScreenAdapter } from "@/lib/ask/askAdapter";
import { generateMapRoute } from "@/lib/locations/placeRoute";
import { parseMapRecipe } from "@/mapwright/public/placeRecipe";
import { useAskPrefillStore } from "@/stores/ui/askPrefill";

export function useMapStyleAskScreen(): AskScreenAdapter {
  const prefill = useAskPrefillStore();
  const fetchLocation = useFetchLocation();
  return {
    id: "map_style",
    async route(proposal: AskProposal): Promise<string> {
      const target = proposal.target;
      if (!target || target.type !== "location") return "/cartographer";
      const rolled = parseMapRecipe((await fetchLocation(target.id)).map_recipe) !== null;
      const preset = proposal.inputs.preset;
      // The preset names a Cartographer look, which a painting has no use for. Offered after the read, so its
      // minute starts when the screen is about to open.
      prefill.offer("map_style", proposal.concept.trim(), !rolled && typeof preset === "string" ? { preset } : {});
      return rolled ? `${generateMapRoute(target.id)}?paint=1` : `/locations/${target.id}/map`;
    },
  };
}

export default useMapStyleAskScreen;

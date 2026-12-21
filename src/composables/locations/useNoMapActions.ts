/**
 * The ways to give a place a map of its own (#1125 frame 04, now the offers of #1460 frames 07 to 10): draw one, bring
 * a file, start from a blank grid, roll one, show part of an ancestor's map, or act on a battle map.
 */
import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { useRouter } from "vue-router";
import { useOpenSiteDrawing } from "@/cartographer/public/composables/useOpenSiteDrawing";
import { useUpdateLocation } from "@/composables/locations/useLocations";
import { usePlacePicture } from "@/composables/locations/usePlacePicture";
import { useToast } from "@/composables/useToast";
import { generateMapRoute, mapEditorRoute, type MapEditorLayer } from "@/lib/locations/placeRoute";
import { isSiteType } from "@/lib/locations/tiers";
import { offersGeneratedMap } from "@/mapwright/public/placeRecipe";
import { useWindowHost } from "@/mapwright/public/usePlaceMap";
import { useMapImportStore } from "@/stores/mapImport";
import type { Location } from "@/types/location.types";

/** A blank grid's starting size (#1125, frame 04): big enough to lay out a small dungeon; the editor resizes it. */
const BLANK_GRID = { cols: 30, rows: 20 };

export function useNoMapActions(place: MaybeRefOrGetter<Location | null>) {
  const router = useRouter();
  const toast = useToast();
  const mapImport = useMapImportStore();
  const { openDrawing } = useOpenSiteDrawing();
  const { mutateAsync: updateLocation } = useUpdateLocation();
  // Only ever called for a place that is on screen.
  const picture = usePlacePicture(() => toValue(place)!);

  const isSite = computed(() => {
    const of = toValue(place);
    return !!of && isSiteType(of.location_type);
  });
  const offersRoll = computed(() => {
    const of = toValue(place);
    return !!of && offersGeneratedMap(of);
  });
  /** The ancestor this place could be a window on: a district of a rolled town, or a region of a rolled land. */
  const { host } = useWindowHost(() => (offersRoll.value ? toValue(place) : null));
  const windowHost = computed(() => (toValue(place)?.is_battle_map ? null : host.value));

  const busy = ref(false);

  /** Runs one start action, then opens the editor on the layer it set up. */
  async function startThen(layer: MapEditorLayer, setup?: (of: Location) => Promise<void>): Promise<void> {
    const of = toValue(place);
    if (!of || busy.value) return;
    busy.value = true;
    try {
      await setup?.(of);
      await router.push(mapEditorRoute(of.id, layer));
    } catch (e) {
      toast.error(toast.fromError(e));
    } finally {
      busy.value = false;
    }
  }

  const draw = () => startThen("drawing", (of) => openDrawing(of));
  const blankGrid = () =>
    startThen("zoning", async (of) => {
      await updateLocation({ id: of.id, update: { plan_size: BLANK_GRID } });
    });
  const editBattleMap = () => startThen("base");
  const showInAtlas = () => picture.setBattleMap(false);

  function roll(): void {
    const of = toValue(place);
    if (of) void router.push(generateMapRoute(of.id));
  }

  /** Hands the file to "Bring a map" with this place as where it lives: dropped on a place, it is that place's map. */
  function bring(file: File): void {
    const of = toValue(place);
    if (!of) return;
    mapImport.hold(file, of.id);
    void router.push("/cartographer/bring");
  }

  return {
    busy: computed(() => busy.value || picture.busy.value),
    isSite,
    offersRoll,
    windowHost,
    draw,
    blankGrid,
    editBattleMap,
    showInAtlas,
    roll,
    bring,
  };
}

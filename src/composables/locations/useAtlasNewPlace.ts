/**
 * A new place inside the one on the table, pinned where it stands (#1460, frame 25): click the map, then name it.
 * The New menu's "Place inside" and the Here tab's "add a store" ask through the locations UI store; this walks the
 * two steps and writes the place and, when a spot was picked, its pin. Where there is nothing to click (a borrowed
 * map, the stand-in, a place other than the one on the table) it goes straight to the name.
 */
import { computed, ref, watch, type Ref } from "vue";
import { useRouter } from "vue-router";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { useCreateLocation } from "@/composables/locations/useLocations";
import { useHotkeys } from "@/composables/useHotkeys";
import { useToast } from "@/composables/useToast";
import { defaultChildType } from "@/lib/locations/childType";
import type { Point } from "@/lib/locations/mapPose";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Location, LocationType, MapPin } from "@/types/location.types";

export function useAtlasNewPlace(options: {
  place: Ref<Location | null>;
  /** A map of the place's own that takes pins: the one thing a click can land on. */
  canPin: Ref<boolean>;
  pins: Ref<MapPin[]>;
  /** Show the new place (the screen changes `at`). */
  select: (id: string) => void;
}) {
  const ui = useLocationsUiStore();
  const router = useRouter();
  const toast = useToast();
  const { mutateAsync: createLocation, isPending: creating } = useCreateLocation();
  const { canCreate, showPaywall, gateQuotaError } = useCreateGate("locations", "/locations/new");

  const request = computed(() => ui.atlasNewPlace);
  const step = ref<"aim" | "name" | null>(null);
  /** Where on the map it stands, as fractions; null for "No pin". */
  const at = ref<Point | null>(null);
  /** Where the click was on the table, in px, so the name slip opens there. */
  const anchor = ref<Point | null>(null);

  const parent = computed(() => options.place.value && request.value?.parentId === options.place.value.id ? options.place.value : null);
  const startType = computed<LocationType>(() => request.value?.type ?? (parent.value ? defaultChildType(parent.value.location_type) : "building"));
  const aiming = computed(() => step.value === "aim");

  function cancel(): void {
    ui.atlasNewPlace = null;
  }

  watch(request, (next) => {
    at.value = null;
    anchor.value = null;
    if (!next) {
      step.value = null;
      return;
    }
    if (!canCreate.value) {
      showPaywall.value = true;
      cancel();
      return;
    }
    step.value = parent.value && options.canPin.value ? "aim" : "name";
  }, { immediate: true });
  // Moving to another place drops a half-made one.
  watch(() => options.place.value?.id, () => {
    if (request.value) cancel();
  });

  function pick(point: Point, px: Point): void {
    at.value = point;
    anchor.value = px;
    step.value = "name";
  }
  function skipPin(): void {
    at.value = null;
    anchor.value = null;
    step.value = "name";
  }
  function fullForm(): void {
    const id = request.value?.parentId;
    const type = startType.value;
    cancel();
    if (id) void router.push(`/locations/new?parent=${id}&type=${type}`);
  }

  async function create(name: string, type: LocationType): Promise<void> {
    const parentId = request.value?.parentId;
    const trimmed = name.trim();
    if (!parentId || !trimmed || creating.value) return;
    try {
      const made = await createLocation({ name: trimmed, location_type: type, parent_id: parentId });
      // The pin goes on the map the click was on: the place on the table, which is the parent.
      if (at.value && parent.value) {
        options.pins.value = [
          ...options.pins.value,
          {
            child_location_id: made.id,
            child_name: made.name,
            child_type: made.location_type,
            child_image_url: made.image_url ?? null,
            x: at.value.x,
            y: at.value.y,
            visible_to_players: true,
          },
        ];
      }
      cancel();
      options.select(made.id);
    } catch (e) {
      if (gateQuotaError(e)) return;
      toast.error(toast.fromError(e, "The place could not be created."));
    }
  }

  useHotkeys(
    [{ combo: "escape", description: "Cancel the new place", hidden: true, handler: cancel }],
    { layer: "overlay", enabled: () => step.value !== null },
  );

  return { step, aiming, at, anchor, parent, startType, creating, showPaywall, pick, skipPin, fullForm, create, cancel };
}

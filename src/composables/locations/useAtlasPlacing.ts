/**
 * "Place all" on the Atlas table (#1460, frame 11): ghost pins for every place still off the map, written only on
 * Accept. `AtlasTable` owns the pins and the tray; this holds the ghosts, their drag, and the one write.
 *
 * A place whose name is the lettering of a drawn landmark on a Mapwright town ("Market Hall") is put on that building;
 * the rest are spread. A house has no name (`Building` has none), so only landmarks can match.
 */
import { computed, ref, watch, type Ref } from "vue";
import { useHotkeys } from "@/composables/useHotkeys";
import { placeAll, type Ghost, type LeftOver } from "@/lib/locations/placeAll";
import { matchByName, type NamedSpot } from "@/lib/locations/placeMatch";
import type { PinnableDescendant } from "@/composables/locations/useLocations";
import type { MapPin } from "@/types/location.types";

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function useAtlasPlacing(options: {
  pins: Ref<MapPin[]>;
  /** The places off this map that a pin may be given. */
  unplaced: Ref<readonly PinnableDescendant[]>;
  /** Changes when the table moves to another place or map: the ghosts are dropped. */
  scope: () => unknown;
  /** The landmarks drawn on this map and where they stand; none for a picture Mapwright did not draw. */
  spots?: () => Promise<readonly NamedSpot[]>;
}) {
  const ghosts = ref<Ghost[]>([]);
  const leftOver = ref<LeftOver[]>([]);
  const active = ref(false);

  /** Bumped by every start and cancel, so an answer for a press that was cancelled meanwhile is dropped. */
  let press = 0;
  /** The landmarks are being read: the ghosts are not up yet. */
  const reading = ref(false);

  async function start(): Promise<void> {
    const mine = ++press;
    const children = options.unplaced.value;
    reading.value = true;
    // A map that cannot say where its landmarks are (the worker failed) is spread, as a picture with none is.
    const spots = await (options.spots?.() ?? Promise.resolve([])).catch(() => []);
    if (mine !== press) return;
    reading.value = false;
    const ids = new Set(children.map((c) => c.id));
    const result = placeAll({
      children: children.map((c) => ({ id: c.id, name: c.name, underId: c.parent_id && ids.has(c.parent_id) ? c.parent_id : null })),
      placed: options.pins.value,
      anchors: matchByName(children, spots),
    });
    ghosts.value = result.ghosts;
    leftOver.value = result.leftOver;
    active.value = true;
  }

  function cancel(): void {
    press++;
    reading.value = false;
    active.value = false;
    ghosts.value = [];
    leftOver.value = [];
  }

  function move(id: string, at: { x: number; y: number }): void {
    ghosts.value = ghosts.value.map((g) => (g.id === id ? { ...g, x: clamp01(at.x), y: clamp01(at.y) } : g));
  }

  /** One write of the map's pins, the same one a drag or a single placement makes. */
  function accept(): void {
    const byId = new Map(options.unplaced.value.map((c) => [c.id, c]));
    const added: MapPin[] = ghosts.value.flatMap((g) => {
      const child = byId.get(g.id);
      return child
        ? [{ child_location_id: child.id, child_name: child.name, child_type: child.location_type, child_image_url: child.image_url ?? null, x: g.x, y: g.y, visible_to_players: true }]
        : [];
    });
    cancel();
    if (added.length) options.pins.value = [...options.pins.value, ...added];
  }

  const matched = computed(() => ghosts.value.filter((g) => g.matched).length);
  /** The ghost's place name, for its label. */
  const nameOf = (id: string) => options.unplaced.value.find((c) => c.id === id)?.name ?? "a place that is gone";

  watch(options.scope, cancel);
  useHotkeys(
    [{ combo: "escape", description: "Cancel placing", hidden: true, handler: cancel }],
    { layer: "overlay", enabled: () => active.value },
  );

  return { ghosts, leftOver, active, reading, matched, nameOf, start, cancel, move, accept };
}

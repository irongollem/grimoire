/**
 * "Keep this map" (#1456): upload the sheet, then write it and its recipe to the place, but only over the row the
 * DM was looking at. If anything Keep overwrites changed elsewhere, nothing is written.
 *
 * A painted place keeps its painting while the drawn sheet under it is the same (M3d): the recipe and pins are
 * written, the file is left alone. Otherwise the DM says which of the two the place keeps.
 */
import { ref } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { useSiteCutMaps } from "@/cartographer/public/composables/useSiteCutMaps";
import type { CutRoomShape, SiteCut } from "@/cartographer/public/lib/siteCut.types";
import { upsertLocationMapRegions } from "@/composables/locations/useLocationMapRegions";
import { useConfirm } from "@/composables/useConfirm";
import { useImageUpload } from "@/composables/useImageUpload";
import { LOCATIONS_QUERY_KEY, useCreateLocation, useDeleteLocation } from "@/composables/locations/useLocations";
import { useToast } from "@/composables/useToast";
import { childSpaceType } from "@/lib/locations/tiers";
import { deleteLocalMap } from "@/lib/mapImport/localMedia";
import { MAP_STILL_MAX_PX } from "@/lib/mapImport/mapStill";
import { reportHandledError } from "@/lib/observability/sentry";
import { releaseStoredUrl } from "@/lib/storage";
import { supabase } from "@/lib/supabase";
import type { CutFrame } from "@/mapwright/lib/cut/frame";
import { PlaceChanged, readRow, whatChanged, type GuardedRow } from "@/mapwright/lib/place/guardedRow";
import { keepUpdate, replacesForeignPicture, type KeepUpdate } from "@/mapwright/lib/place/keepUpdate";
import { placesToMake, type MadePlace } from "@/mapwright/lib/place/madePlace";
import type { ChildPlace } from "@/mapwright/lib/place/pins";
import { stableJson } from "@/mapwright/lib/stableJson";
import { planKey, sameView } from "@/mapwright/public/painting";
import {
  fitsStorage,
  parseMapRecipe,
  recipePins,
  stampRecipe,
  type MapRecipe,
} from "@/mapwright/public/placeRecipe";
import type { View } from "@/mapwright/public/types";
import type { Location, MapScale } from "@/types/location.types";

export interface KeepRequest {
  /** The place as it was when the screen opened. */
  place: GuardedRow & Pick<Location, "id" | "name" | "campaign_id">;
  /** The view the place's picture was kept with, which its pins sit on; null when Mapwright did not draw it. */
  oldView: View | null;
  unit: MapScale["unit"];
  /** The place's children, and those of them the DM took off the map. */
  places?: readonly ChildPlace[];
  removed?: ReadonlySet<string>;
  /** Places made on the screen, written with the map and not before (decision 8). */
  made?: readonly MadePlace[];
  draw: () => Promise<{ png: Blob; view: View; recipe: MapRecipe }>;
  /** The ground of a square, for the made places a battle map was cut for; a land has none. */
  cut?: (frame: CutFrame) => Promise<SiteCut>;
  /**
   * Asks what becomes of the place's painting when the sheet to be kept is not the one it was painted from:
   * "changed" (same frame, so either can stay) or "moved" (the pins cannot sit on it, so only "drawn" or back out).
   * Null, or no function at all, keeps nothing.
   */
  painted?: (why: "moved" | "changed") => Promise<"painting" | "drawn" | null>;
}

/** Which picture Keep leaves on a place kept with `held`; null when the DM backs out. */
async function pictureToKeep(
  request: KeepRequest,
  held: MapRecipe | null,
  drawn: { view: View; recipe: MapRecipe },
): Promise<"painting" | "drawn" | null> {
  if (!held?.painted || held.maker !== drawn.recipe.maker || !request.place.map_url) return "drawn";
  const framed = !!held.keptView && sameView(held.keptView, drawn.view);
  // What this Keep letters: the title it draws with, and the units it writes.
  const lettering = { units: request.unit === "km" ? ("metres" as const) : ("feet" as const), title: request.place.name };
  // The same plan can still letter other names: a place beneath made or renamed since is left off, or back on.
  // A painting that does without its small names is compared without them: the drawing letters them all.
  const left = new Set(held.painted.left);
  const names = (of: readonly string[] = []) => JSON.stringify(of.filter((name) => !left.has(name)).sort());
  if (framed && planKey(drawn.recipe, lettering) === held.painted.plan && names(held.printed) === names(drawn.recipe.printed)) return "painting";
  const answer = (await request.painted?.(framed ? "changed" : "moved")) ?? null;
  return answer === "painting" && !framed ? null : answer;
}

/**
 * Which of these places players may see. A pin is shown to all players or to none, so only a place the whole party
 * sees counts: one revealed to named characters would give its name to the others.
 */
async function partyPlaces(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await supabase.from("locations").select("id, audience").in("id", ids);
  if (error) throw error;
  return new Set(data.filter((place) => place.audience === "party").map((place) => place.id));
}

/** As long as an upload's file name, to measure the recipe before there is one. */
const UPLOAD_URL_STAND_IN = "x".repeat(64);

export function useKeepMap() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const { upload, uploadError } = useImageUpload("location-images", { maxPx: MAP_STILL_MAX_PX });
  const queryClient = useQueryClient();
  const keeping = ref(false);
  /** Why the last Keep found a different place from the one opened; null while it has not. */
  const changed = ref<string | null>(null);
  let discarded = false;
  let question: Promise<boolean> | null = null;
  let writing = false;
  let running: Promise<boolean> = Promise.resolve(false);
  const { mutateAsync: createPlace } = useCreateLocation();
  const { mutateAsync: deletePlace } = useDeleteLocation();
  /** Made places that may be on the server already: one not yet on a kept map (its delete failed), or one that is. */
  const remembered = new Map<string, "orphan" | "kept">();
  const siteMaps = useSiteCutMaps();

  /**
   * Writes the made places, so that no pin of the map names a missing row, each cut's battle map before the place
   * that names it, then its rooms. `mine` and `mineMaps` collect what to delete if the map is not written; an id
   * goes in before its insert, which can land and still report a failure. `half` holds the places whose rooms are
   * not all written.
   */
  async function makePlaces(
    making: readonly MadePlace[],
    cuts: ReadonlyMap<string, SiteCut>,
    campaignId: string | null,
    mine: string[],
    mineMaps: string[],
    half: Set<string>,
  ) {
    const known = making
      .filter((made) => remembered.has(made.id))
      .flatMap((made) => [made.id, ...(made.cut?.rooms.map((room) => room.id) ?? [])]);
    const there = new Set<string>();
    if (known.length > 0) {
      const { data, error } = await supabase.from("locations").select("id").in("id", known);
      if (error) throw error;
      for (const found of data) there.add(found.id);
    }
    for (const made of making) {
      // One a kept map may pin is left as it is: its battle map may have been edited since.
      if (there.has(made.id) && remembered.get(made.id) !== "orphan") continue;
      const ground = cuts.get(made.id);
      const rooms = made.cut?.rooms ?? [];
      if (rooms.length > 0) half.add(made.id);
      let shapes: ReadonlyMap<string, CutRoomShape> = new Map();
      if (made.cut && ground) {
        mineMaps.push(made.cut.mapId);
        // By its own id, so a Keep tried again rewrites the map instead of adding one.
        const buildingIds = rooms.map((room) => room.buildingId);
        shapes = await siteMaps.create({ id: made.cut.mapId, name: made.name, campaignId, cut: ground, buildingIds });
      }
      mine.push(made.id);
      if (!there.has(made.id)) {
        const { id, name, parent_id, location_type, era_start } = made;
        const insert = { id, name, parent_id, location_type, era_start, campaign_id: campaignId };
        await createPlace(made.cut ? { ...insert, source_map_id: made.cut.mapId } : insert);
      }
      const location_type = childSpaceType(made.location_type);
      for (const { id, name } of rooms) {
        mine.push(id);
        // Not a literal at the call: the hook's type leaves `id` out, and a room needs the one minted with the cut.
        const room = { id, name, parent_id: made.id, location_type, campaign_id: campaignId };
        if (!there.has(id)) await createPlace(room);
      }
      await upsertLocationMapRegions(
        rooms.map((room) => {
          const shape = shapes.get(room.buildingId)!;
          return {
            id: room.regionId,
            site_location_id: made.id,
            space_location_id: room.id,
            region_role: "space" as const,
            derived_from: "dm" as const,
            label: null,
            cells: shape.cells,
            vertices: shape.vertices,
            cell_signature: shape.signature,
          };
        }),
      );
      half.delete(made.id);
    }
  }

  /**
   * A write can land and still report a failure (the reply was lost); unsure counts as landed. `uploaded` is this
   * Keep's new file. A painting kept in place has the same `map_url` before and after, so then only the recipe in
   * `sent`, the update that went out, tells the two apart.
   */
  async function landed(placeId: string, uploaded: string | null, sent: KeepUpdate | null): Promise<boolean> {
    if (!uploaded && !sent) return false;
    // Sorted keys: the database hands an object's keys back in its own order.
    const recipeOf = (raw: unknown) => stableJson(parseMapRecipe(raw));
    try {
      const row = await readRow(placeId);
      return uploaded ? row?.map_url === uploaded : recipeOf(row?.map_recipe) === recipeOf(sent?.map_recipe);
    } catch {
      return true;
    }
  }

  /** False when it would not go; it is then remembered as left behind. */
  async function unmakePlace(id: string): Promise<boolean> {
    try {
      await deletePlace(id);
      remembered.delete(id);
      return true;
    } catch (error) {
      remembered.set(id, "orphan");
      reportHandledError(error, "mapwright:delete-unkept-place");
      return false;
    }
  }

  /** Each place's rooms before it, and every place before the maps, as each names its map. */
  async function unmake(making: readonly MadePlace[], ids: readonly string[], mapIds: readonly string[]) {
    for (const made of making) {
      if (!ids.includes(made.id)) continue;
      let emptied = true;
      for (const room of made.cut?.rooms ?? []) {
        if (ids.includes(room.id) && !(await unmakePlace(room.id))) emptied = false;
      }
      // A room that would not go keeps the place it is in.
      if (emptied) await unmakePlace(made.id);
      else remembered.set(made.id, "orphan");
    }
    // A place that would not go keeps its map: without it the place would stand with none.
    const needed = new Set(making.flatMap((made) => (made.cut && remembered.has(made.id) ? [made.cut.mapId] : [])));
    for (const id of mapIds) {
      if (needed.has(id)) continue;
      try {
        await siteMaps.remove(id);
      } catch (error) {
        reportHandledError(error, "mapwright:delete-unkept-battle-map");
      }
    }
  }

  /**
   * The DM is leaving mid-Keep. Nothing is written while `ask` is open, and a "yes" means the map is not saved. A
   * write already on its way cannot be taken back, so it is waited for instead of being offered for discarding.
   */
  async function discard(ask: () => Promise<boolean>): Promise<boolean> {
    if (writing && (await running)) return true;
    question = ask().then((yes) => {
      if (yes) discarded = true;
      return yes;
    });
    try {
      return await question;
    } finally {
      question = null;
    }
  }

  /** Writes over the row just read. False when the DM discards; throws when it cannot be written. */
  async function write(
    request: KeepRequest,
    newUrl: string,
    drawn: { view: View; recipe: MapRecipe },
    oldView: View | null,
    making: readonly MadePlace[],
    cuts: ReadonlyMap<string, SiteCut>,
    mine: string[],
    mineMaps: string[],
    half: Set<string>,
    sending: (update: KeepUpdate) => void,
  ) {
    const drafts = new Set(making.map((made) => made.id));
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await readRow(request.place.id);
      const difference = whatChanged(request.place, row);
      if (difference) throw new PlaceChanged(difference);
      if (attempt === 0 && making.length > 0) {
        while (question) await question;
        if (discarded) return null;
        await makePlaces(making, cuts, request.place.campaign_id, mine, mineMaps, half);
      }
      const pinned = new Set(row.map_pins.map((pin) => pin.child_location_id));
      const revealed = await partyPlaces(
        // A draft is never revealed, so it is not asked about.
        recipePins(drawn.recipe).flatMap(({ locationId: id }) => (id && !pinned.has(id) && !drafts.has(id) ? [id] : [])),
      );
      const { update, clamped } = keepUpdate({
        row,
        newUrl,
        recipe: drawn.recipe,
        newView: drawn.view,
        oldView,
        unit: request.unit,
        places: request.places,
        removed: request.removed,
        revealed,
        made: making,
      });
      while (question) await question;
      if (discarded) return null;
      writing = true;
      sending(update);
      const { data, error } = await supabase
        .from("locations")
        .update(update)
        .eq("id", row.id)
        .eq("updated_at", row.updated_at)
        .select("id");
      writing = false;
      if (error) throw error;
      if (data.length > 0) {
        for (const id of drafts) remembered.set(id, "kept");
        return { clamped };
      }
    }
    throw new Error("The place changed while the map was being saved. Try again.");
  }

  /** True once the map is on the place. */
  function keep(request: KeepRequest): Promise<boolean> {
    if (keeping.value) return Promise.resolve(false);
    running = run(request);
    return running;
  }

  async function run(request: KeepRequest): Promise<boolean> {
    keeping.value = true;
    changed.value = null;
    discarded = false;
    /** The file this Keep put in storage, and so the only one it may release. */
    let uploaded: string | null = null;
    let sent: KeepUpdate | null = null;
    let keepsPainting = false;
    let written = false;
    const mine: string[] = [];
    const mineMaps: string[] = [];
    const half = new Set<string>();
    let making: MadePlace[] = [];
    try {
      if (replacesForeignPicture(request.place)) {
        const agreed = await confirm(
          `Replace ${request.place.name}'s picture with this map? Its pins stay where they are on the sheet; its grid goes with the old picture.`,
          { confirmLabel: "Replace", danger: true },
        );
        if (!agreed) return false;
      }
      const drawn = await request.draw();
      // The other maker's recipe is replaced whole, and its view says nothing about where this map's ground is.
      const held = parseMapRecipe(request.place.map_recipe);
      const other = held && held.maker !== drawn.recipe.maker ? held.maker : null;
      if (other) {
        const painting = held?.painted ? " The painting goes; it was paid for." : "";
        const agreed = await confirm(
          `Replace the ${other} map kept on ${request.place.name} with this ${drawn.recipe.maker} map? Its settings are lost.${painting}`,
          { confirmLabel: "Replace", danger: true },
        );
        if (!agreed) return false;
      }
      const picture = await pictureToKeep(request, held, drawn);
      if (!picture) return false;
      keepsPainting = picture === "painting";
      // The screen's recipe still carries the `painted` it was opened with, which a new drawing must not.
      const { painted: _opened, ...plain } = drawn.recipe;
      // With the painting goes what is lettered on it: the drawing's names are on no picture.
      const recipe: MapRecipe = keepsPainting
        ? { ...drawn.recipe, painted: held?.painted, printed: held?.printed ?? [] }
        : plain;
      if (!fitsStorage(stampRecipe(recipe, UPLOAD_URL_STAND_IN, drawn.view))) {
        throw new Error("This map holds too much to be saved. Unlock a part of it, then keep it again.");
      }
      making = placesToMake(request.made ?? [], recipePins(drawn.recipe));
      // Cut before anything is uploaded or written, so a cut that fails leaves nothing behind.
      const cuts = new Map<string, SiteCut>();
      for (const made of making) {
        if (!made.cut) continue;
        if (!request.cut) throw new Error("This map cannot cut a battle map.");
        const [cx, cy] = made.target.at;
        const ground = await request.cut({ cx, cy, squares: made.cut.squares });
        const built = new Set(ground.buildings.map((building) => building.id));
        const gone = made.cut.rooms.find((room) => !built.has(room.buildingId));
        if (gone) throw new Error(`${gone.name} no longer stands on this battle map. Cut it again.`);
        cuts.set(made.id, ground);
      }
      let url = request.place.map_url;
      if (!keepsPainting) {
        uploaded = await upload(new File([drawn.png], "map.png", { type: "image/png" }));
        url = uploaded;
      }
      if (!url) throw new Error(uploadError.value ?? "The map could not be uploaded.");
      const kept = { view: drawn.view, recipe };
      const oldView = other ? null : request.oldView;
      const outcome = await write(request, url, kept, oldView, making, cuts, mine, mineMaps, half, (update) => (sent = update));
      if (!outcome) return false;
      written = true;
      // The old picture is released by the server once the row stops naming it (#1422).
      // A painting kept in place is still the same picture, and so is what this device holds of it.
      if (!keepsPainting) await deleteLocalMap(request.place.id);
      void queryClient.invalidateQueries({ queryKey: [LOCATIONS_QUERY_KEY] });
      if (outcome.clamped > 0) {
        const pins = outcome.clamped === 1 ? "1 pin was" : `${outcome.clamped} pins were`;
        toast.info(`${pins} moved to the edge of the new map.`);
      }
      return true;
    } catch (error) {
      if (error instanceof PlaceChanged) changed.value = error.message;
      else toast.error(toast.fromError(error));
      // What is cached is what led here, so read the place again.
      void queryClient.invalidateQueries({ queryKey: [LOCATIONS_QUERY_KEY] });
      return false;
    } finally {
      // No row names the upload, so nothing would ever release it; the server refuses if the write did land.
      if (uploaded && !written) {
        void releaseStoredUrl(uploaded).catch((err: unknown) => reportHandledError(err, "mapwright:release-unkept"));
      }
      writing = false;
      // A place a kept map may pin stays: a spare place is a smaller harm than a pin naming none.
      if (!written && (mine.length > 0 || mineMaps.length > 0)) {
        // A place still short of a room is not done with, whatever became of the map: a Keep tried again finishes it.
        if (await landed(request.place.id, uploaded, keepsPainting ? sent : null)) for (const id of mine) remembered.set(id, half.has(id) ? "orphan" : "kept");
        else await unmake(making, mine, mineMaps);
      }
      keeping.value = false;
    }
  }

  return { keeping, changed, keep, discard };
}

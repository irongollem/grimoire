// Publish to Atlas — the write path (#868, epic #868, S10, frame 05).
//
// "It is a diff, not an import" (frame 05): `planPublish` (cartographer/lib/publish.ts)
// already computed the reconciliation; this composable owns the reactive
// inputs that feed it, the review modal's open/close and site-picker state,
// and `publish()`, which applies the plan in the order frame 05's footer
// describes and never deletes anything.
//
// The modal only exists once the map has been saved at least once — `map()`
// mirrors `useMapExport`'s `buildMap` convention (a getter merging the
// editor's in-progress layers/metadata into the loaded row) precisely
// because a re-publish must bake whatever is on the canvas right now, not
// only what was last saved. A brand-new, never-saved map has no id to set
// `source_map_id` to, so `map()` returning null there is what keeps the
// button meaningfully disabled rather than a special case.

import { computed, ref, watch } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { bakeMaps, computeBakedDimensions } from "@/cartographer/lib/bake";
import { buildMapLive } from "@/cartographer/lib/mapLive";
import type { CellBounds, DressingCatalog } from "@/cartographer/lib/dressing";
import type { TilePackRuntime } from "@/cartographer/lib/packLoader";
import type { PackCategory } from "@/cartographer/public/lib/packSchema";
import { placementColumnFor, placementTargetId } from "@/lib/dungeon-features/library";
import { releaseStoredUrl, uploadToBucket, contentAddressedName } from "@/lib/storage";
import { getCurrentUser } from "@/lib/supabase";
import { reportHandledError } from "@/lib/observability/sentry";
import { isQuotaExceeded } from "@/lib/quotaError";
import { bindableSpaces, childSpaceType, isSiteType } from "@/lib/locations/tiers";
import {
  planPublish,
  isCreatedRef,
  createdRefKey,
  type PublishInputs,
  type PublishPlan,
  type SpaceRef,
} from "@/cartographer/lib/publish";
import type { DerivedSpace, DerivedStructure } from "@/cartographer/public/lib/structure.types";
import type { CellKey, DungeonMap } from "@/types/dungeonMap.types";
import type { Location, LocationInsert } from "@/types/location.types";
import { isGridEdgeKey } from "@/types/locationDoor.types";
import type { LocationDoorInsert, LocationDoorUpdate } from "@/types/locationDoor.types";
import type { LocationMapRegionInsert, LocationMapRegionUpdate } from "@/types/locationMapRegion.types";
import type { LocationPlacementInsert, LocationPlacementUpdate } from "@/types/locationPlacement.types";
import {
  useAllLocations,
  useLocations,
  useLocation,
  useUpdateLocation,
  useUpdateLocationDrawing,
  insertLocations,
} from "@/composables/locations/useLocations";
import {
  useLocationMapRegions,
  insertLocationMapRegions,
  updateLocationMapRegions,
  reconcileSiteDoorEndpoints,
} from "@/composables/locations/useLocationMapRegions";
import { useSiteDoors } from "@/composables/locations/useSiteDoors";
import { insertLocationDoors, updateLocationDoors } from "@/composables/locations/useLocationDoors";
import { useSitePlacements } from "@/composables/locations/useSitePlacements";
import { insertLocationPlacements, updateLocationPlacements } from "@/composables/locations/useLocationPlacements";
import { queueEmbeddingsInBackground } from "@/lib/queueEmbeddings";
import { pictureCellBounds } from "@/cartographer/composables/useWorkbenchPicture";
import { measureImage } from "@/lib/measureImage";
import { usePublishedSites } from "@/cartographer/composables/usePublishedSites";
import type { LocationPlacement } from "@/types/locationPlacement.types";

/** "Who am I publishing to" — the modal's header chip + site picker. */
export interface PublishSiteContext {
  options: { id: string; name: string }[];
  target: Location | null;
  spaceNameById: Map<string, string>;
  stairTargetOptions: { id: string; name: string }[];
}

/** "What will happen" — the modal's plan + write-in-progress state. */
export interface PublishReview {
  plan: PublishPlan | null;
  bakedDims: { cols: number; rows: number; originCellX: number; originCellY: number } | null;
  mapRev: number;
  publishing: boolean;
  error: string | null;
  /** A room create hit the free-plan location quota — the modal owns the
   *  paywall (it is the component that shows the error), this composable
   *  only tells it which failure this was. */
  quotaExceeded: boolean;
}

// A placement with no cell yet (added from the room sheet) that a re-publish
// can finally anchor — publish.ts's "reanchor, of the cell not the room"
// branch. It doesn't carry the resolved cell forward on the change object
// (the plan only decides *that* a write is due, not the value), so the write
// step re-derives it here with the identical matching rule: same entity,
// landing in the same room the placement is already in.
function findReanchorCellKey(
  placement: LocationPlacement,
  derived: DerivedStructure,
  spaceKeyToLocationId: ReadonlyMap<string, string>,
  siteId: string,
): CellKey | null {
  const entityId = placementTargetId(placement);
  if (!entityId) return null;
  const roomOf = (spaceKey: string | null): string =>
    spaceKey === null ? siteId : (spaceKeyToLocationId.get(spaceKey) ?? siteId);
  const link = derived.links.find((l) => {
    if (l.metadata.trap_id !== entityId && l.metadata.feature_id !== entityId) return false;
    return roomOf(l.spaceKey) === placement.location_id;
  });
  return link?.cellKey ?? null;
}

/** The region row that binds a derived space to its room — the same row for a
 *  freshly created room and for an existing room being bound. */
function spaceRegionRow(
  siteId: string,
  roomId: string,
  space: DerivedSpace,
): LocationMapRegionInsert {
  return {
    site_location_id: siteId,
    space_location_id: roomId,
    cells: space.cells,
    vertices: space.outline,
    cell_signature: space.signature,
    region_role: "space",
    derived_from: space.nameSource === "annotation" ? "annotation" : "floodfill",
  };
}

/**
 * Every mutation here rethrows Supabase's raw `{ code, message, details,
 * hint }` response body (`if (error) throw error;`, not `.throwOnError()`),
 * which is never actually an `Error` instance even though the client's own
 * `PostgrestError` class extends one — so `e instanceof Error` misses it and
 * a real, actionable failure (a quota trigger's "Upgrade to Pro DM to create
 * more locations", an RLS denial, a check-constraint violation) reads to the
 * DM as a bare "Something went wrong". `useToast`'s `fromError` has the same
 * gap; this is scoped to this file rather than widened there.
 */
function publishErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") {
    return (e as { message: string }).message;
  }
  return "Something went wrong";
}

/**
 * The cells the site's Picture covers, or null when it has no calibrated picture (or the picture cannot be read: a
 * publish is never held up by it, it just frames the drawing alone as before). The frame the grid, fog and tokens
 * play in is the bake's image, so it has to be at least the picture it sits over.
 */
/**
 * Files this publish uploaded that no row names (the set was half uploaded, or the write failed). The server refuses
 * when a row does name one, so a write that landed but reported a failure keeps its images. Never fails the publish.
 */
function releaseUnused(urls: readonly (string | null)[]): void {
  for (const url of urls) {
    if (url) void releaseStoredUrl(url).catch((err: unknown) => reportHandledError(err, "mapPublish:release-unused"));
  }
}

async function pictureCover(site: Location | null): Promise<CellBounds | null> {
  if (!site?.map_url || !site.grid_calibration) return null;
  try {
    return pictureCellBounds(site.grid_calibration, await measureImage(site.map_url));
  } catch (e) {
    console.warn("Publish: the picture could not be measured, so the bake covers the drawing only:", e instanceof Error ? e.message : e);
    return null;
  }
}

export function useMapPublish(opts: {
  /** The current map, merged with in-progress layers/metadata edits, or null while unloaded — same contract as useMapExport's buildMap. */
  map: () => DungeonMap | null;
  runtimes: () => Map<string, TilePackRuntime>;
  /** Dressing props by id with the art loaded so far: the review's live size estimate. */
  dressing: () => DressingCatalog;
  /** The same once every placed prop's footprint and art is in: what the bake reads,
   *  so a publish never uploads 1x1 stand-ins or placeholder boxes. */
  loadDressing: () => Promise<DressingCatalog>;
  glyphs: () => Record<CellKey, PackCategory>;
  structure: () => DerivedStructure;
}) {
  const queryClient = useQueryClient();

  const open = ref(false);
  const targetSiteId = ref("");
  /** DM-resolved far ends for stairs the drawing left unresolved — cellKey → target space id.
   *  Scoped to whichever site `targetSiteId` currently names: a stair target is a room id
   *  from the site being published, so it has no meaning once the picker rebinds
   *  `targetSiteId` to a different one. See the watches below that clear it on a site
   *  change or an unpublished close, so a resolution never carries into a plan for
   *  another site (which `createDoor` would then fail against the door-endpoint guard). */
  const stairTargets = ref<Record<CellKey, string>>({});
  const publishing = ref(false);
  const error = ref<string | null>(null);
  const quotaExceeded = ref(false);

  const mapId = computed(() => opts.map()?.id ?? null);
  const { data: publishedSitesData } = usePublishedSites(computed(() => mapId.value ?? ""));

  // Every site-tier location, for the picker shown when nothing has been
  // published yet, and for the header's "Change place…".
  const { data: allLocationsData } = useAllLocations();
  const siteOptions = computed(() =>
    (allLocationsData.value ?? [])
      .filter((l) => isSiteType(l.location_type))
      .map((l) => ({ id: l.id, name: l.name })),
  );

  // Preselect the first place this map already publishes to, once loaded.
  watch(
    () => [mapId.value, publishedSitesData.value] as const,
    ([id, published]) => {
      if (!id) return;
      if (!targetSiteId.value && published && published.length > 0) {
        targetSiteId.value = published[0]!.id;
      }
    },
    { immediate: true },
  );

  // Changing target site invalidates any stair resolutions the DM already
  // made — they name rooms in the *old* site. Closing the modal without
  // publishing clears them too (a successful publish already does, below;
  // this covers Cancel/Escape so a stale resolution can't survive to the
  // next time the modal opens).
  watch(targetSiteId, () => {
    stairTargets.value = {};
  });
  watch(open, (isOpen) => {
    if (!isOpen) {
      stairTargets.value = {};
      quotaExceeded.value = false;
    }
  });

  const { data: targetSiteData } = useLocation(computed(() => targetSiteId.value));
  const targetSite = computed(() => targetSiteData.value ?? null);

  const { data: siteChildrenData } = useLocations(computed(() => targetSiteId.value || null));
  const siteChildren = computed(() => siteChildrenData.value ?? []);
  const bindableChildren = computed(() => bindableSpaces(siteChildren.value));
  const spaceNameById = computed(() => new Map(siteChildren.value.map((c) => [c.id, c.name])));
  /** Nested sites among this site's children — the only valid far end for a stair. */
  const stairTargetOptions = computed(() =>
    bindableChildren.value.filter((c) => isSiteType(c.location_type)).map((c) => ({ id: c.id, name: c.name })),
  );

  const spaceIds = computed(() => bindableChildren.value.map((c) => c.id));
  const { data: regionsData } = useLocationMapRegions(computed(() => targetSiteId.value));
  const { data: doorsData } = useSiteDoors(spaceIds);
  // A thing on a cell outside every room is prepared on the site itself. Those rows have to be read back, or every
  // publish would prepare them again.
  const placementHolderIds = computed(() => (targetSiteId.value ? [...spaceIds.value, targetSiteId.value] : spaceIds.value));
  const { data: placementsData } = useSitePlacements(placementHolderIds);

  const inputs = computed<PublishInputs | null>(() => {
    // No map yet (the host's editor may not have mounted) means no structure to read either.
    if (!targetSiteId.value || !opts.map()) return null;
    return {
      siteId: targetSiteId.value,
      derived: opts.structure(),
      spaces: bindableChildren.value.map((c) => ({ id: c.id, name: c.name, location_type: c.location_type })),
      regions: regionsData.value ?? [],
      doors: doorsData.value ?? [],
      placements: placementsData.value ?? [],
      stairTargets: stairTargets.value,
      roomsOnAsk: opts.map()?.layers.roomsOnAsk,
    };
  });

  const plan = computed<PublishPlan | null>(() => (inputs.value ? planPublish(inputs.value) : null));

  // The review shows the size the publish will bake, so it reads the same cover. Null while the picture loads;
  // publish() measures again itself rather than trust this.
  const cover = ref<CellBounds | null>(null);
  watch(
    () => [targetSite.value?.map_url, JSON.stringify(targetSite.value?.grid_calibration)],
    async () => {
      const site = targetSite.value;
      cover.value = null;
      const measured = await pictureCover(site);
      if (site === targetSite.value) cover.value = measured;
    },
    { immediate: true },
  );

  const bakedDims = computed(() => {
    const map = opts.map();
    return map ? computeBakedDimensions(map, opts.dressing(), undefined, cover.value) : null;
  });

  // ── Mutations ─────────────────────────────────────────────────────────
  const updateLocationDrawing = useUpdateLocationDrawing();
  const updateLocation = useUpdateLocation();
  function resolveWayEndpoint(id: string, spaceKeyToLocationId: ReadonlyMap<string, string>): string {
    if (!isCreatedRef(id)) return id;
    const key = createdRefKey(id);
    const real = spaceKeyToLocationId.get(key);
    if (!real) throw new Error(`Publish: no room resolved for created space "${key}"`);
    return real;
  }

  function resolveSpaceRef(spaceRef: SpaceRef, spaceKeyToLocationId: ReadonlyMap<string, string>): string {
    if (spaceRef.kind === "existing") return spaceRef.spaceId;
    const real = spaceKeyToLocationId.get(spaceRef.spaceKey);
    if (!real) throw new Error(`Publish: no room resolved for created space "${spaceRef.spaceKey}"`);
    return real;
  }

  function invalidatePublished(): Promise<unknown> {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ["location-map-regions"] }),
      queryClient.invalidateQueries({ queryKey: ["location-doors"] }),
      queryClient.invalidateQueries({ queryKey: ["site-doors"] }),
      queryClient.invalidateQueries({ queryKey: ["location-placements"] }),
      queryClient.invalidateQueries({ queryKey: ["locations"] }),
      queryClient.invalidateQueries({ queryKey: ["published-sites"] }),
    ]);
  }

  async function publish(): Promise<void> {
    if (publishing.value) return;
    const map = opts.map();
    const currentPlan = plan.value;
    if (!map || !targetSiteId.value || !currentPlan) return;

    publishing.value = true;
    error.value = null;
    quotaExceeded.value = false;
    let wrote = false;
    try {
      // (a) Bake the Drawing — transparent, so the Picture beneath shows
      // through wherever nothing is painted — and write it + its own
      // calibration + the rev the DM is publishing. The Picture (map_url) is
      // a separate layer and Publish never touches it.
      const dressing = await opts.loadDressing();
      // Two images, the same size and origin: the ground (floor, shadows, rock) the battle map's grid draws over,
      // and the standing half (props, walls, doors, labels) that draws over the grid. When the live layer draws
      // something itself, a third: the standing half without it, which the battle map shows only while the live layer
      // runs. It leaves out the swaying props and the leaf of every door the snapshot carries art for (the battle map
      // swings those open or shut), so a still copy of either would double them.
      const pictureBox = await pictureCover(targetSite.value);
      const dims = computeBakedDimensions(map, dressing, undefined, pictureBox);
      const mapLive = buildMapLive(map, opts.runtimes(), dressing, dims.originCellX, dims.originCellY);
      // Baked as one set, so all of them come out at one size even where a big map has to be coarser.
      const needsLive = mapLive.sprites.length > 0 || mapLive.doors.some((door) => door.leaf !== null);
      const layer = { transparent: true, cover: pictureBox };
      const [groundBlob, standBlob, standLiveBlob = null] = await bakeMaps(
        map,
        opts.runtimes(),
        dressing,
        [
          { ...layer, pass: "ground" },
          { ...layer, pass: "standing" },
          ...(needsLive ? [{ ...layer, pass: "standing" as const, omitLive: true }] : []),
        ],
        opts.glyphs(),
      );
      const user = getCurrentUser();
      if (!user) throw new Error("Not authenticated");
      // Named before the uploads start, so all three go up at once rather than after a hash each.
      const standName = await contentAddressedName(standBlob);
      const standLiveName = standLiveBlob ? await contentAddressedName(standLiveBlob) : null;
      const uploads = await Promise.allSettled([
        uploadToBucket({ bucket: "locationImages", blob: groundBlob, userId: user.id, contentType: "image/webp" }),
        uploadToBucket({
          bucket: "locationImages",
          blob: standBlob,
          userId: user.id,
          path: `${user.id}/${standName}-stand.webp`,
          contentAddressed: true,
          contentType: "image/webp",
        }),
        standLiveBlob
          ? uploadToBucket({
              bucket: "locationImages",
              blob: standLiveBlob,
              userId: user.id,
              path: `${user.id}/${standLiveName}-stand-live.webp`,
              contentAddressed: true,
              contentType: "image/webp",
            })
          : null,
      ]);
      const uploaded = uploads.map((u) => (u.status === "fulfilled" ? u.value : null));
      const [url, standUrl, standLiveUrl] = uploaded;
      if (uploads.some((u) => u.status === "rejected") || !url || !standUrl || (standLiveBlob && !standLiveUrl)) {
        // Nothing points at a half-published set yet, so whatever did upload is removed rather than stranded.
        releaseUnused(uploaded);
        const rejected = uploads.find((u): u is PromiseRejectedResult => u.status === "rejected");
        throw rejected ? rejected.reason : new Error("Upload failed");
      }
      // The images this publish replaces are released by the server once the site stops naming them (#1422).
      wrote = true;
      try {
        await updateLocationDrawing.mutateAsync({
          id: targetSiteId.value,
          mapLayerUrl: url,
          mapLayerStandUrl: standUrl,
          mapLayerStandLiveUrl: standLiveUrl,
          mapLayerCalibration: {
            cells_per_image_width: dims.cols,
            origin_x_pct: 0,
            origin_y_pct: 0,
            origin_cell_x: dims.originCellX,
            origin_cell_y: dims.originCellY,
            // The bake is `cols` by `rows` cells of one size, so its shape is exactly that.
            image_height_over_width: dims.rows / dims.cols,
          },
          mapLive,
          sourceMapId: map.id,
        });
      } catch (e) {
        // A write that failed leaves the new images unused; one that landed but reported a failure leaves the site
        // holding them, and the server refuses to release those.
        releaseUnused(uploaded);
        throw e;
      }
      // (b) Spaces — create rooms + bind fresh regions; reshape existing ones;
      // clear an orphan's geometry without touching the room it still names.
      // Room ids are minted here, so every region, way and placement below
      // can name its room before any row exists, and each table is written
      // in one request (#972). Table order still matters: the guards on
      // regions, doors and placements look their rooms up.
      const spaceKeyToLocationId = new Map<string, string>();
      const roomRows: (LocationInsert & { id: string })[] = [];
      const regionRows: LocationMapRegionInsert[] = [];
      const regionUpdates: { id: string; update: LocationMapRegionUpdate }[] = [];
      for (const change of currentPlan.spaces) {
        if (change.kind === "create") {
          const roomId = crypto.randomUUID();
          roomRows.push({
            id: roomId,
            name: change.proposedName,
            // The created space follows the site's own nature — see
            // `childSpaceType`'s docstring for the rule (#886). Same rule as
            // `SiteRoomsPanel`'s add row, so a space arrives with the same
            // type however it was created; the type stays editable on the
            // child afterwards either way.
            location_type: childSpaceType(targetSite.value?.location_type),
            parent_id: targetSiteId.value,
            campaign_id: targetSite.value?.campaign_id ?? null,
            description: null,
            notes: null,
            tags: [],
            image_url: null,
            map_url: null,
            map_pins: [],
            is_map_shared: false,
            audience: "nobody",
            audience_members: [],
            player_summary: null,
            is_description_shared: false,
            is_npcs_shared: false,
            is_inventory_shared: false,
            npc_owner_id: null,
            related_location_ids: [],
            source_map_id: null,
            is_battle_map: false,
            grid_calibration: null,
            era_start: null,
            era_end: null,
          });
          spaceKeyToLocationId.set(change.space.key, roomId);
          regionRows.push(spaceRegionRow(targetSiteId.value, roomId, change.space));
        } else if (change.kind === "bind") {
          spaceKeyToLocationId.set(change.space.key, change.spaceId);
          regionRows.push(spaceRegionRow(targetSiteId.value, change.spaceId, change.space));
        } else if (change.kind === "update") {
          spaceKeyToLocationId.set(change.space.key, change.region.space_location_id!);
          regionUpdates.push({
            id: change.region.id,
            update: { cells: change.space.cells, vertices: change.space.outline, cell_signature: change.space.signature },
          });
        } else if (change.kind === "skip" || change.kind === "held") {
          spaceKeyToLocationId.set(change.space.key, change.region.space_location_id!);
        } else if (change.kind === "orphan") {
          regionUpdates.push({ id: change.region.id, update: { cells: [], vertices: null, cell_signature: null } });
        }
      }

      await insertLocations(roomRows);
      // The rooms are committed from here on, whatever happens next, so they
      // are queued for embedding now rather than after the last write.
      queueEmbeddingsInBackground("location", roomRows.map((row) => row.id));
      await Promise.all([insertLocationMapRegions(regionRows), updateLocationMapRegions(regionUpdates)]);
      // Door endpoints derive from the regions, so re-derive once for the
      // whole batch instead of after every region (the hooks did).
      if (regionRows.length > 0 || regionUpdates.length > 0) {
        await reconcileSiteDoorEndpoints(targetSiteId.value);
      }

      // (c) Ways — doors, arches and newly-resolved stairs. Held and skipped
      // rows, no-room ways and stairs still unresolved write nothing.
      const doorRows: LocationDoorInsert[] = [];
      const doorUpdates: { id: string; update: LocationDoorUpdate }[] = [];
      for (const change of currentPlan.ways) {
        if (change.kind === "create") {
          doorRows.push({
            from_location_id: resolveWayEndpoint(change.fromSpaceId, spaceKeyToLocationId),
            to_location_id: change.toSpaceId === null ? null : resolveWayEndpoint(change.toSpaceId, spaceKeyToLocationId),
            leads_out: change.leadsOut === true,
            door_kind: change.way.kind,
            edge_key: change.way.edgeKey,
            // A grid edge implies its line; the database refuses a segment beside one, and requires it beside a wall uuid.
            segment: isGridEdgeKey(change.way.edgeKey) ? null : change.way.segment,
            derived_from: "publish",
          });
        } else if (change.kind === "update") {
          doorUpdates.push({ id: change.door.id, update: { door_kind: change.after, derived_from: "publish" } });
        } else if (change.kind === "create-stair") {
          // A stair is never re-matched by edge key on a later publish — it
          // has none — so this is a one-time write, same as a hand-made door.
          doorRows.push({
            from_location_id: resolveWayEndpoint(change.fromSpaceId, spaceKeyToLocationId),
            to_location_id: resolveWayEndpoint(change.toSpaceId, spaceKeyToLocationId),
            door_kind: "stair",
            edge_key: null,
            derived_from: "publish",
          });
        }
      }
      await Promise.all([insertLocationDoors(doorRows), updateLocationDoors(doorUpdates)]);

      // (d) Placements — new trap/feature links, and re-anchors to whichever
      // room now holds their cell.
      const placementRows: LocationPlacementInsert[] = [];
      const placementUpdates: { id: string; update: LocationPlacementUpdate }[] = [];
      for (const change of currentPlan.placements) {
        if (change.kind === "create") {
          placementRows.push({
            location_id: resolveSpaceRef(change.spaceRef, spaceKeyToLocationId),
            // A library slug goes in the library column, an own uuid in the uuid one.
            [placementColumnFor(change.target.kind, change.target.id)]: change.target.id,
            source_cell_key: change.link.cellKey,
          });
        } else if (change.kind === "reanchor") {
          const locationId = resolveSpaceRef(change.spaceRef, spaceKeyToLocationId);
          const cellKey =
            change.placement.source_cell_key ??
            findReanchorCellKey(change.placement, opts.structure(), spaceKeyToLocationId, targetSiteId.value);
          placementUpdates.push({
            id: change.placement.id,
            update: { location_id: locationId, source_cell_key: cellKey },
          });
        }
      }
      await Promise.all([insertLocationPlacements(placementRows), updateLocationPlacements(placementUpdates)]);

      // (e) Only now does the site claim this rev. Writing it with the bake
      // said "published rev N" before the rooms, ways and placements behind
      // it existed — so a failure partway through (a quota trigger on the
      // third room, an RLS denial, a dropped connection) left a site that
      // read as fully published, which also hid the map menu's "Review
      // changes" entry, since that renders only while there is staleness to
      // report. The DM was left with a half-applied plan and no way back to
      // it from Build. Last write, after everything it claims. Found by the
      // #884 review pass.
      await updateLocation.mutateAsync({ id: targetSiteId.value, update: { map_published_rev: map.rev } });

      await invalidatePublished();

      open.value = false;
      stairTargets.value = {};
    } catch (e) {
      // The bulk writers bypass the hooks that used to refresh as each row
      // landed, so a partial publish must refresh here or the screen would
      // keep showing the world from before it.
      if (wrote) await invalidatePublished();
      if (isQuotaExceeded(e)) {
        quotaExceeded.value = true;
      } else {
        error.value = publishErrorMessage(e);
      }
    } finally {
      publishing.value = false;
    }
  }

  // Bundled for the modal, which is a pure display of these two groups —
  // "who am I publishing to" and "what will happen" — rather than 8 loose
  // props the view would otherwise have to wire one at a time.
  const siteContext = computed<PublishSiteContext>(() => ({
    options: siteOptions.value,
    target: targetSite.value,
    spaceNameById: spaceNameById.value,
    stairTargetOptions: stairTargetOptions.value,
  }));
  const review = computed<PublishReview>(() => ({
    plan: plan.value,
    bakedDims: bakedDims.value,
    mapRev: opts.map()?.rev ?? 0,
    publishing: publishing.value,
    error: error.value,
    quotaExceeded: quotaExceeded.value,
  }));

  return { open, targetSiteId, stairTargets, siteContext, review, publish };
}

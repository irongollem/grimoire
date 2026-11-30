import { computed, isRef, ref } from "vue";
import type { Ref } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { placementKind } from "@/types/locationPlacement.types";
import { isLibraryId, placementColumnFor, placementTargetId } from "@/lib/dungeon-features/library";
import type {
  LocationPlacement,
  LocationPlacementInsert,
  LocationPlacementKind,
  LocationPlacementUpdate,
} from "@/types/locationPlacement.types";
import type { LocationType } from "@/types/location.types";

/**
 * A placement row joined to the one referenced entity's display name — never
 * more than one of the five is non-null, mirroring the exclusive-arc FKs on
 * the row itself (see `placementKind` in the types file).
 *
 * Resolving the name via an embedded select rather than cross-referencing
 * `useTraps()` / `useDungeonFeatures()` / etc. means a placement still
 * displays correctly even when its target has since been scoped out of the
 * active campaign (traps and roll/loot tables can be re-scoped after the
 * fact) — RLS on the joined tables is owner-scoped, not campaign-scoped, so
 * the join always resolves for a row this DM can see at all.
 */
export interface LocationPlacementWithEntity extends LocationPlacement {
  trap: { id: string; name: string } | null;
  dungeon_feature: { id: string; name: string } | null;
  roll_table: { id: string; name: string } | null;
  loot_table: { id: string; name: string } | null;
  notice_board: { id: string; name: string } | null;
}

/**
 * A placement row joined to the location it sits in — the reverse of
 * `LocationPlacementWithEntity`, read from a trap/feature/table's own page
 * (#802). `location` is nullable for the same reason the forward join's four
 * entity columns are: `locations` SELECT is owner-scoped, so a row can in
 * principle outlive the caller's ability to read its location (never expected
 * in practice, since placing something requires owning the location at
 * insert time — but the type stays honest about it rather than assuming).
 */
export interface LocationPlacementWithLocation extends LocationPlacement {
  location: { id: string; name: string; location_type: LocationType } | null;
}

const QUERY_KEY = "location-placements";

/**
 * Resolves the (kind, id) of an insert/update/delete payload's exclusive-arc
 * target without re-deriving `placementKind`'s own logic: the four fields are
 * simply defaulted to `null` for the ones an insert never set (they're
 * `undefined`, not `null`, on `LocationPlacementInsert`), then handed to the
 * one function that actually interprets them.
 */
function targetOf(row: {
  trap_id?: string | null;
  dungeon_feature_id?: string | null;
  roll_table_id?: string | null;
  loot_table_id?: string | null;
  library_trap_id?: string | null;
  library_dungeon_feature_id?: string | null;
  notice_board_id?: string | null;
}): { kind: LocationPlacementKind; id: string } {
  const normalized = {
    trap_id: row.trap_id ?? null,
    dungeon_feature_id: row.dungeon_feature_id ?? null,
    roll_table_id: row.roll_table_id ?? null,
    loot_table_id: row.loot_table_id ?? null,
    library_trap_id: row.library_trap_id ?? null,
    library_dungeon_feature_id: row.library_dungeon_feature_id ?? null,
    notice_board_id: row.notice_board_id ?? null,
  };
  const kind = placementKind(normalized);
  const id =
    kind === "trap" || kind === "dungeon_feature"
      ? placementTargetId(normalized)
      : normalized[`${kind}_id`];
  return { kind, id: id as string };
}

/** The placement column a (kind, id) pair lives in: a library trap or feature
 *  has its own column beside the uuid one, the two table kinds have only one. */
function columnForEntity(kind: LocationPlacementKind, id: string): string {
  return kind === "trap" || kind === "dungeon_feature" ? placementColumnFor(kind, id) : `${kind}_id`;
}

async function fetchLocationPlacements(locationId: string): Promise<LocationPlacementWithEntity[]> {
  const { data, error } = await supabase
    .from("location_placements")
    .select(
      "*, trap:traps(id, name), library_trap:library_traps(id, name), dungeon_feature:dungeon_features(id, name), library_dungeon_feature:library_dungeon_features(id, name), roll_table:roll_tables(id, name), loot_table:loot_tables(id, name), notice_board:notice_boards(id, name)",
    )
    .eq("location_id", locationId)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });
  if (error) throw error;
  // A placement names one target, so exactly one of each own/library pair is
  // non-null: fold the library embed into `trap` / `dungeon_feature` so a
  // reader never has to know which table the name came from.
  return (data as Array<LocationPlacementWithEntity & {
    library_trap: { id: string; name: string } | null;
    library_dungeon_feature: { id: string; name: string } | null;
  }>).map(({ library_trap, library_dungeon_feature, ...row }) => ({
    ...row,
    trap: row.trap ?? library_trap,
    dungeon_feature: row.dungeon_feature ?? library_dungeon_feature,
  }));
}

/** Everywhere one entity (a trap, feature, roll table or loot table) has been
 *  placed — the reverse of `fetchLocationPlacements`, keyed on the exclusive-
 *  arc column that names `kind` rather than on `location_id`. */
async function fetchEntityPlacements(
  kind: LocationPlacementKind,
  entityId: string,
): Promise<LocationPlacementWithLocation[]> {
  const { data, error } = await supabase
    .from("location_placements")
    .select("*, location:locations(id, name, location_type)")
    .eq(columnForEntity(kind, entityId), entityId)
    .order("created_at", { ascending: true })
    .overrideTypes<LocationPlacementWithLocation[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** The batched form of `fetchEntityPlacements` — every placement for a set of
 *  entities of one kind, in one query. Returns rows for whichever ids are
 *  actually placed; a grid card with no rows here is "not placed —
 *  catalogue only". */
async function fetchEntityPlacementsFor(
  kind: LocationPlacementKind,
  entityIds: readonly string[],
): Promise<LocationPlacementWithLocation[]> {
  if (!entityIds.length) return [];
  let query = supabase.from("location_placements").select("*, location:locations(id, name, location_type)");
  if (kind === "trap" || kind === "dungeon_feature") {
    // Own ids and library slugs sit in different columns; one OR filter reads both.
    const own = entityIds.filter((id) => !isLibraryId(id));
    const library = entityIds.filter(isLibraryId);
    const clauses: string[] = [];
    if (own.length) clauses.push(`${placementColumnFor(kind, own[0])}.in.(${own.join(",")})`);
    if (library.length) clauses.push(`${placementColumnFor(kind, library[0])}.in.(${library.join(",")})`);
    query = query.or(clauses.join(","));
  } else {
    query = query.in(`${kind}_id`, entityIds);
  }
  const { data, error } = await query.order("created_at", { ascending: true })
    .overrideTypes<LocationPlacementWithLocation[], { merge: false }>();
  if (error) throw error;
  return data;
}

async function createLocationPlacement(insert: LocationPlacementInsert): Promise<LocationPlacement> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("location_placements")
    .insert({ ...insert, user_id: user!.id })
    .select()
    .single()
    .overrideTypes<LocationPlacement, { merge: false }>();
  if (error) throw error;
  return data;
}

/** Many placements in ONE request (#972); see `insertLocationMapRegions` for
 *  why `defaultToNull` is off. No invalidation: the caller does it once. */
export async function insertLocationPlacements(rows: readonly LocationPlacementInsert[]): Promise<void> {
  if (!rows.length) return;
  const user = getCurrentUser();
  if (!user) throw new Error("Not authenticated");
  const { error } = await supabase
    .from("location_placements")
    .insert(rows.map((row) => ({ ...row, user_id: user.id })), { defaultToNull: false });
  if (error) throw error;
}

/** Several existing placements with their own values, in ONE request and all
 *  or nothing (`update_location_placements`, 20261008200423), without the hook's
 *  per-row invalidation. */
export async function updateLocationPlacements(
  updates: readonly { id: string; update: LocationPlacementUpdate }[],
): Promise<void> {
  if (!updates.length) return;
  const { error } = await supabase.rpc("update_location_placements", { p_updates: [...updates] });
  if (error) throw error;
}

async function updateLocationPlacement(id: string, update: LocationPlacementUpdate): Promise<LocationPlacement> {
  const { data, error } = await supabase
    .from("location_placements")
    .update(update)
    .eq("id", id)
    .select()
    .single()
    .overrideTypes<LocationPlacement, { merge: false }>();
  if (error) throw error;
  return data;
}

/** Deletes and returns the removed row — the caller needs its exclusive-arc
 *  columns and `location_id` to invalidate both the forward and reverse
 *  queries, and a plain `.delete()` with no `.select()` returns nothing. */
async function deleteLocationPlacement(id: string): Promise<LocationPlacement> {
  const { data, error } = await supabase.from("location_placements").delete().eq("id", id).select().single()
    .overrideTypes<LocationPlacement, { merge: false }>();
  if (error) throw error;
  return data;
}

/**
 * `useSitePlacements` (`useSitePlacements.ts`) keys its query on
 * `[QUERY_KEY, "site", ...spaceIds]` and `useEntityPlacementsFor` above on
 * `[QUERY_KEY, "entity", kind, "many", ...ids]` — both broader than the
 * single-location / single-entity keys the five mutations below already
 * invalidate. TanStack matches a partial key as a prefix, so invalidating
 * just these two prefixes reaches every batched site view and every Dungeon
 * Craft grid watching this kind, without needing to know which sites or
 * which id sets are currently mounted (#868, S8).
 */
function invalidateBroadPlacementQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  kind: LocationPlacementKind,
): void {
  queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "site"] });
  queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "entity", kind] });
}

// ── Public composables ─────────────────────────────────────────────────────────

/** Everything prepared in one location, joined to each target's display name. */
export function useLocationPlacements(locationId: string | Ref<string>) {
  const idRef = isRef(locationId) ? locationId : ref(locationId);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, idRef.value] as const),
    queryFn: ({ queryKey: [, locationId] }) => fetchLocationPlacements(locationId),
    enabled: () => !!idRef.value,
  });
}

/** Everywhere one trap / feature / roll table / loot table has been placed,
 *  joined to each location's display name (#802 — the reverse of
 *  `useLocationPlacements`, read from the entity's own page). `kind` is not
 *  reactive: every call site mounts one `EntityPlacements` per fixed kind. */
export function useEntityPlacements(kind: LocationPlacementKind, entityId: string | Ref<string>) {
  const idRef = isRef(entityId) ? entityId : ref(entityId);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, "entity", kind, idRef.value] as const),
    queryFn: ({ queryKey: [, , entityKind, entityId] }) => fetchEntityPlacements(entityKind, entityId),
    enabled: () => !!idRef.value,
  });
}

/** Same reverse join as `useEntityPlacements`, but for a whole grid of one
 *  kind at once (#868, S8) — Dungeon Craft's Traps/Features/Puzzles tabs need
 *  a "Placed in" line per card, and one `.in()` query beats mounting one
 *  `useEntityPlacements` per card (which is what a `v-for` would otherwise
 *  reach for). `ids` is a `Ref` because the tab's own filtering/search narrows
 *  the visible set as the DM types. */
export function useEntityPlacementsFor(kind: LocationPlacementKind, ids: Ref<string[]>) {
  const sortedIds = computed(() => [...ids.value].sort());
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, "entity", kind, "many", sortedIds.value] as const),
    queryFn: ({ queryKey: [, , entityKind, , entityIds] }) => fetchEntityPlacementsFor(entityKind, entityIds),
    enabled: () => ids.value.length > 0,
  });
}

export function useCreateLocationPlacement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createLocationPlacement,
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, vars.location_id] });
      const { kind, id } = targetOf(vars);
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "entity", kind, id] });
      invalidateBroadPlacementQueries(queryClient, kind);
    },
  });
}

/** Updates the DM note on a placement — the only field a DM edits after the
 *  fact. Called from the forward panel (`LocationPlacements`), which is
 *  always looking at one fixed location; invalidation still also reaches the
 *  entity side (derived from the row TanStack gets back), since the same note
 *  is what `EntityPlacements` shows on the entity's own page. */
export function useUpdateLocationPlacement(locationId: Ref<string>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: LocationPlacementUpdate }) =>
      updateLocationPlacement(id, update),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, locationId.value] });
      const { kind, id } = targetOf(data);
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "entity", kind, id] });
      invalidateBroadPlacementQueries(queryClient, kind);
    },
  });
}

/** Same update, called from the entity's own page (`EntityPlacements`). That
 *  panel spans placements across many different locations at once, so there
 *  is no single fixed `locationId` to close over — both invalidation targets
 *  are derived from the row the mutation gets back instead. */
export function useUpdateEntityPlacement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: LocationPlacementUpdate }) =>
      updateLocationPlacement(id, update),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, data.location_id] });
      const { kind, id } = targetOf(data);
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "entity", kind, id] });
      invalidateBroadPlacementQueries(queryClient, kind);
    },
  });
}

/** Removes a placement — unlinks the entity from this room, does not delete the
 *  trap / feature / table itself. Called from the forward panel. */
export function useDeleteLocationPlacement(locationId: Ref<string>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteLocationPlacement,
    onSuccess: (deleted) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, locationId.value] });
      const { kind, id } = targetOf(deleted);
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "entity", kind, id] });
      invalidateBroadPlacementQueries(queryClient, kind);
    },
  });
}

/** Same removal, called from the entity's own page — see `useUpdateEntityPlacement`
 *  for why this can't close over one fixed `locationId` the way the forward
 *  panel's version can. */
export function useDeleteEntityPlacement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteLocationPlacement,
    onSuccess: (deleted) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, deleted.location_id] });
      const { kind, id } = targetOf(deleted);
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, "entity", kind, id] });
      invalidateBroadPlacementQueries(queryClient, kind);
    },
  });
}

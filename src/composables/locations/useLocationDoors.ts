import { computed, isRef, ref } from "vue";
import type { DoorOrigin } from "@/lib/locations/doors";
import type { Ref } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import type { LocationDoor, LocationDoorInsert, LocationDoorUpdate } from "@/types/locationDoor.types";
import { doorsFromRoomPerspective } from "@/lib/locations/doors";

/**
 * A door joined to both endpoints' names — needed because a door is read from
 * whichever room's "Ways out" panel is open, and that room may be either the
 * `from` or the `to` side (see `doorsFromRoomPerspective` below).
 */
export interface LocationDoorWithRooms extends LocationDoor {
  from_location: DoorOrigin | null;
  to_location: { id: string; name: string } | null;
}

/** Re-exported from `lib/locations/doors.ts` (#868), which now owns the one
 *  implementation this composable and the site-wide "Ways out" panel both
 *  read from — see that module for the merge rule. */
export { doorsFromRoomPerspective };

const QUERY_KEY = "location-doors";

async function fetchRoomDoors(roomId: string): Promise<LocationDoorWithRooms[]> {
  const { data, error } = await supabase
    .from("location_doors")
    .select(
      "*, from_location:locations!from_location_id(id, name, parent:parent_id(id, name)), to_location:locations!to_location_id(id, name)",
    )
    // A room's ways out are its own outgoing doors, plus any door leading IN
    // from another room that isn't one-way — a one-way door into this room is
    // not a way out of it, so it's excluded here rather than filtered later.
    .or(`from_location_id.eq.${roomId},and(to_location_id.eq.${roomId},is_one_way.eq.false)`)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true })
    .overrideTypes<LocationDoorWithRooms[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** Accepts `door_kind` and `dungeon_feature_id` (#868) through `LocationDoorInsert`
 *  like every other field here — nothing about the create path is kind-specific,
 *  so a stair or a feature-governed secret door is created exactly like a plain
 *  one. */
async function createLocationDoor(insert: LocationDoorInsert): Promise<LocationDoor> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("location_doors")
    .insert({ ...insert, user_id: user!.id })
    .select()
    .single()
    .overrideTypes<LocationDoor, { merge: false }>();
  if (error) throw error;
  return data;
}

/** Many doors in ONE request (#972); see `insertLocationMapRegions` for why
 *  `defaultToNull` is off. No invalidation: the caller does it once. */
export async function insertLocationDoors(rows: readonly LocationDoorInsert[]): Promise<void> {
  if (!rows.length) return;
  const user = getCurrentUser();
  if (!user) throw new Error("Not authenticated");
  const { error } = await supabase
    .from("location_doors")
    .insert(rows.map((row) => ({ ...row, user_id: user.id })), { defaultToNull: false });
  if (error) throw error;
}

/** Several existing doors with their own values, in ONE request and all or
 *  nothing (`update_location_doors`, 20261008200423), without the hook's per-row
 *  invalidation. */
export async function updateLocationDoors(
  updates: readonly { id: string; update: LocationDoorUpdate }[],
): Promise<void> {
  if (!updates.length) return;
  const { error } = await supabase.rpc("update_location_doors", { p_updates: [...updates] });
  if (error) throw error;
}

async function updateLocationDoor(id: string, update: LocationDoorUpdate): Promise<LocationDoor> {
  const { data, error } = await supabase
    .from("location_doors")
    .update(update)
    .eq("id", id)
    .select()
    .single()
    .overrideTypes<LocationDoor, { merge: false }>();
  if (error) throw error;
  return data;
}

async function deleteLocationDoor(id: string): Promise<void> {
  const { error } = await supabase.from("location_doors").delete().eq("id", id);
  if (error) throw error;
}

// ── Public composables ─────────────────────────────────────────────────────────

/** A room's ways out, merged from this room's point of view. See
 *  `doorsFromRoomPerspective` for the merge rule. */
export function useLocationDoors(roomId: string | Ref<string>) {
  const idRef = isRef(roomId) ? roomId : ref(roomId);
  const query = useQuery({
    queryKey: computed(() => [QUERY_KEY, idRef.value] as const),
    queryFn: ({ queryKey: [, roomId] }) => fetchRoomDoors(roomId),
    enabled: () => !!idRef.value,
  });
  const doors = computed(() => doorsFromRoomPerspective(query.data.value ?? [], idRef.value));
  return { ...query, doors };
}

// A door change also invalidates `site-doors` (`useSiteDoors`, and the
// batched query `useSiteBeatGaps` keys under it) — that composable reads the
// same `location_doors` rows batched across a whole site's spaces, and it
// has no other invalidation path back to a single-room mutation like these.
function invalidateDoorQueries(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
    queryClient.invalidateQueries({ queryKey: ["site-doors"] }),
  ]);
}

export function useCreateLocationDoor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createLocationDoor,
    // A door touches two rooms at once; invalidating the whole key rather
    // than just the room this panel is mounted on also refreshes the other
    // endpoint's panel if it happens to be mounted too (the Atlas details card keeps
    // one instance alive across selections).
    onSuccess: () => invalidateDoorQueries(queryClient),
  });
}

export function useUpdateLocationDoor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: LocationDoorUpdate }) => updateLocationDoor(id, update),
    onSuccess: () => invalidateDoorQueries(queryClient),
  });
}

export function useDeleteLocationDoor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteLocationDoor,
    onSuccess: () => invalidateDoorQueries(queryClient),
  });
}

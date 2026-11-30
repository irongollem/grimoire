import { computed, type Ref } from "vue";
import { usePlayerBookNook } from "@/composables/bookNook/usePlayerBookNook";
import type { BookNook } from "@/types/bookNook.types";

/** The two fields of a place that decide whether it shows a nook. */
export interface NookPlace {
  id: string;
  book_nook_id?: string | null;
}

/**
 * The nook a place shows to the viewer, or null. A player reads it through `get_player_book_nook`, which answers
 * only for a place the reader may see; a DM playing a character names that character (`usePlayerBookNook` does) and
 * reads exactly what that character's player reads. A place with no `book_nook_id` asks nothing at all.
 */
export function usePlaceNook(place: Ref<NookPlace | null | undefined>) {
  const hasNook = computed(() => !!place.value?.book_nook_id);
  const placeId = computed(() => (hasNook.value ? (place.value?.id ?? null) : null));

  const asPlayer = usePlayerBookNook(
    placeId,
    computed(() => place.value?.book_nook_id ?? null),
  );

  const nook = computed<BookNook | null>(() => (hasNook.value ? (asPlayer.data.value ?? null) : null));
  return { nook };
}

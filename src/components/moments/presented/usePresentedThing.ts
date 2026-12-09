import { computed } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { useSharedLocations } from "@/composables/locations/useLocations";
import { useSharedNpcs } from "@/composables/npcs/useNpcs";
import { usePlayerNoticeBoards } from "@/composables/noticeBoards/usePlayerNoticeBoards";
import { faceOfLocation, faceOfNpc, type PresentedFace } from "@/lib/moments/presentedCard";
import type { PresentationRef } from "@/lib/moments/presented";
import type { Resolution } from "@/lib/moments/presentedHold";
import { usePlayerHandout } from "@/scriptorium/public/composables/usePlayerHandouts";
import type { PlayerHandout } from "@/scriptorium/public/types";
import type { PlayerNoticeBoard } from "@/types/noticeBoard.types";

/** What a player's screen holds of a presentation once it has been read through their own projection. */
type FaceThing = { id: string; face: PresentedFace; to: RouteLocationRaw };
export type PresentedThing =
  | ({ kind: "npc" } & FaceThing)
  | ({ kind: "location" } & FaceThing)
  | { kind: "handout"; id: string; name: string; handout: PlayerHandout }
  | { kind: "noticeBoard"; id: string; name: string; board: PlayerNoticeBoard };

/**
 * Reads the presentation through the player's own projections (the shared people and places, `get_player_handout`,
 * `get_player_notice_boards`), as the character they play or the one a DM plays at the table. A thing the player does
 * not have is `missing`, and nothing shows: a presentation decides nobody's access.
 */
export function usePresentedThing(live: () => PresentationRef | null) {
  const kindIs = (kind: PresentationRef["kind"]) => computed(() => live()?.kind === kind);
  const isNpc = kindIs("npc");
  const isLocation = kindIs("location");
  const isHandout = kindIs("handout");

  const npcs = useSharedNpcs(() => isNpc.value);
  const locations = useSharedLocations(() => isLocation.value);
  const handout = usePlayerHandout(() => (isHandout.value ? (live()?.id ?? "") : ""));
  const boards = usePlayerNoticeBoards();

  return computed<Resolution<PresentedThing>>(() => {
    const ref = live();
    if (!ref) return { state: "missing" };
    switch (ref.kind) {
      case "npc": {
        if (npcs.data.value === undefined) return npcs.isError.value ? { state: "missing" } : { state: "pending" };
        const npc = npcs.data.value.find((n) => n.id === ref.id);
        return npc ? { state: "ready", thing: { kind: "npc", id: ref.id, face: faceOfNpc(npc), to: { path: "/play/party", query: { npc: ref.id } } } } : { state: "missing" };
      }
      case "location": {
        if (locations.data.value === undefined) return locations.isError.value ? { state: "missing" } : { state: "pending" };
        const place = locations.data.value.find((l) => l.id === ref.id);
        return place ? { state: "ready", thing: { kind: "location", id: ref.id, face: faceOfLocation(place), to: { path: "/play/atlas", query: { open: ref.id } } } } : { state: "missing" };
      }
      case "handout": {
        if (handout.data.value === undefined) return handout.isError.value ? { state: "missing" } : { state: "pending" };
        const book = handout.data.value;
        return book ? { state: "ready", thing: { kind: "handout", id: ref.id, name: book.title, handout: book } } : { state: "missing" };
      }
      case "noticeBoard": {
        if (boards.data.value === undefined) return boards.isError.value ? { state: "missing" } : { state: "pending" };
        const board = boards.data.value.find((b) => b.id === ref.id);
        return board ? { state: "ready", thing: { kind: "noticeBoard", id: ref.id, name: board.name, board } } : { state: "missing" };
      }
    }
  });
}

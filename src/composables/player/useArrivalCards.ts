import { computed } from "vue";
import type { RouteLocationRaw } from "vue-router";
import type { UnreadKind, UnreadRow } from "@/composables/player/useMyUnread";
import { collectUnreadItems } from "@/composables/player/usePlayerUnread";
import { usePlayerVisibleNotes } from "@/composables/notes/useNotes";
import { usePlayerRecapNoteIds } from "@/composables/sessions/useRecapNote";
import { useSharedNpcs } from "@/composables/npcs/useNpcs";
import { useSharedLocations } from "@/composables/locations/useLocations";
import { getNpcDisplayFocalPoint, getNpcDisplayPortrait } from "@/lib/npcDisplay";
import { ARRIVAL_EYEBROW, linkLabel } from "@/lib/moments/arrivalCopy";
import { arrivalKey } from "@/lib/moments/arrivals";
import type { Location } from "@/types/location.types";
import type { Note } from "@/types/notes.types";
import type { PlayerNpc } from "@/types/npc.types";

/** One thing that arrived, ready for a card: what to call it, one line, a picture, and where reading about it goes. */
export interface ArrivalCardItem {
  key: string;
  kind: UnreadKind;
  entityId: string;
  eyebrow: string;
  name: string;
  line: string | null;
  imageUrl: string | null;
  focalPoint: { x: number; y: number } | null;
  linkLabel: string;
  to: RouteLocationRaw;
}

interface DescribeContext {
  notes: readonly Pick<Note, "id">[] | undefined;
  recapIds: ReadonlySet<string> | undefined;
  npcs: readonly PlayerNpc[] | undefined;
  places: readonly Location[] | undefined;
}

/**
 * Words and a destination for one arrival, from the player's own projections: a person or place has no title in the
 * unread set, so it is named from the lists the player may read (a disguised person under their cover). A note the
 * player cannot open yet, or a person nobody has named, still gets a card ("Someone new", "A new place"); only a note
 * missing from the list is left out, as the Hearth leaves it.
 */
export function describeArrival(row: UnreadRow, ctx: DescribeContext): ArrivalCardItem | null {
  const base = { key: arrivalKey(row), kind: row.kind, entityId: row.entity_id, eyebrow: ARRIVAL_EYEBROW[row.kind], line: null, imageUrl: null, focalPoint: null };
  const done = (name: string, to: RouteLocationRaw, extra: Partial<ArrivalCardItem> = {}): ArrivalCardItem => ({
    ...base,
    name,
    to,
    linkLabel: linkLabel(row.kind, name),
    ...extra,
  });
  if (row.kind === "notice_board") return done(row.title ?? "A notice board", { name: "play-notice-board", params: { id: row.entity_id } });
  if (row.kind === "discovery") return done("A new creature", { name: "play-bestiary" });

  const item = collectUnreadItems({ notes: ctx.notes, recapIds: ctx.recapIds, unread: [row] })[0];
  if (!item) return null;
  if (row.kind === "npc") {
    const npc = ctx.npcs?.find((n) => n.id === row.entity_id);
    if (!npc) return done(item.title, item.to, { linkLabel: linkLabel("npc", null) });
    const visible = (field: string) => npc.player_visible_fields.includes(field);
    return done(npc.name || item.title, item.to, {
      linkLabel: linkLabel("npc", npc.name || null),
      line: visible("occupation") ? npc.occupation || null : null,
      imageUrl: visible("portrait") ? getNpcDisplayPortrait(npc) : null,
      focalPoint: visible("portrait") ? (getNpcDisplayFocalPoint(npc) ?? null) : null,
    });
  }
  if (row.kind === "location") {
    const place = ctx.places?.find((l) => l.id === row.entity_id);
    if (!place) return done(item.title, item.to);
    return done(place.name || item.title, item.to, { line: place.player_summary || null, imageUrl: place.image_url });
  }
  return done(item.title, item.to);
}

/** The cards for what arrived (`useArrivals().queue`), named from the player's own lists. Read only once something has arrived. */
export function useArrivalCards(rows: () => readonly UnreadRow[]) {
  const { data: notes } = usePlayerVisibleNotes();
  const { recapIds } = usePlayerRecapNoteIds(() => rows().some((r) => r.kind === "note"));
  const wantsNpcs = computed(() => rows().some((r) => r.kind === "npc"));
  const wantsPlaces = computed(() => rows().some((r) => r.kind === "location"));
  const { data: npcs, isFetching: npcsFetching } = useSharedNpcs(() => wantsNpcs.value);
  const { data: places, isFetching: placesFetching } = useSharedLocations(() => wantsPlaces.value);

  // A card waits for the lists that name it, so a new person is not announced as "Someone new" and then renamed.
  const holding = computed(() => (wantsNpcs.value && npcsFetching.value) || (wantsPlaces.value && placesFetching.value));
  return computed<ArrivalCardItem[]>(() =>
    holding.value
      ? []
      : rows().flatMap((row) => {
          const card = describeArrival(row, { notes: notes.value, recapIds: recapIds.value, npcs: npcs.value, places: places.value });
          return card ? [card] : [];
        }),
  );
}

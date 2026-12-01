import { computed, shallowRef, watch } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { useMyUnread, type UnreadKind, type UnreadRow } from "@/composables/player/useMyUnread";
import { collectUnreadItems } from "@/composables/player/usePlayerUnread";
import { usePlayableCharacters } from "@/composables/party/usePlayableCharacters";
import { usePlayerVisibleNotes } from "@/composables/notes/useNotes";
import { useSharedNpcs } from "@/composables/npcs/useNpcs";
import { useSharedLocations } from "@/composables/locations/useLocations";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import { getNpcDisplayFocalPoint, getNpcDisplayPortrait } from "@/lib/npcDisplay";
import { ARRIVAL_EYEBROW, linkLabel } from "@/lib/moments/arrivalCopy";
import {
  arrivalKey,
  dismissArrivals,
  dismissLevel,
  emptyArrivals,
  emptyLevels,
  trackArrivals,
  trackLevels,
  type ArrivalsState,
  type LevelMoment,
  type LevelsState,
} from "@/lib/moments/arrivals";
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
  notes: readonly Pick<Note, "id" | "session_id">[] | undefined;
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

  const item = collectUnreadItems({ notes: ctx.notes, unread: [row] })[0];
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

/**
 * What the player is told about as it happens (#1299): reveals that arrive while they look, and levels gained. Both
 * follow the unread set and the party the app already reads, so nothing new polls and nothing new subscribes; the
 * host decides when and how to show them. Nothing is stored: a dismissed card stays unread on the Hearth.
 *
 * Silent while the DM plays a character: they just revealed those things themselves, and a preview is not a player.
 */
export function useArrivals() {
  const campaign = useCampaignStore();
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  const { data: unread, isFetching, dataUpdatedAt } = useMyUnread();
  const { data: notes } = usePlayerVisibleNotes();
  const { characters } = usePlayableCharacters();

  // The character is in the scope because the unread set is the seat's: another character is another baseline.
  const scope = computed(() => `${campaign.activeCampaignId}:${auth.linkedPartyMemberId}:${tableUi.playingAsMemberId}`);
  const preview = computed(() => tableUi.playingAs);

  // Data read before the scope changed may be the previous character's; wait for an answer newer than the change.
  let scopeSince = 0;
  watch(scope, () => (scopeSince = Date.now()), { flush: "sync" });

  const arrivals = shallowRef<ArrivalsState<UnreadRow>>(emptyArrivals());
  const levels = shallowRef<LevelsState>(emptyLevels());

  watch(
    [scope, unread, isFetching, dataUpdatedAt, preview],
    () => {
      const settled = !isFetching.value && !preview.value && dataUpdatedAt.value >= scopeSince;
      arrivals.value = trackArrivals(arrivals.value, scope.value, settled ? unread.value : undefined);
    },
    { immediate: true },
  );

  const members = computed(() =>
    preview.value || characters.value.length === 0
      ? undefined
      : characters.value.filter((c) => c.kind === "own").map((c) => ({ id: c.member.id, name: c.member.name, level: c.member.level, unspent_levels: c.member.unspent_levels })),
  );
  watch(
    [scope, members],
    () => (levels.value = trackLevels(levels.value, scope.value, members.value)),
    { immediate: true },
  );

  const queued = computed(() => arrivals.value.queue);
  const wantsNpcs = computed(() => queued.value.some((r) => r.kind === "npc"));
  const wantsPlaces = computed(() => queued.value.some((r) => r.kind === "location"));
  const { data: npcs, isFetching: npcsFetching } = useSharedNpcs(() => wantsNpcs.value);
  const { data: places, isFetching: placesFetching } = useSharedLocations(() => wantsPlaces.value);

  // A card waits for the lists that name it, so a new person is not announced as "Someone new" and then renamed.
  const holding = computed(() => (wantsNpcs.value && npcsFetching.value) || (wantsPlaces.value && placesFetching.value));
  const cards = computed<ArrivalCardItem[]>(() =>
    holding.value
      ? []
      : queued.value.flatMap((row) => {
          const card = describeArrival(row, { notes: notes.value, npcs: npcs.value, places: places.value });
          return card ? [card] : [];
        }),
  );
  const levelMoment = computed<LevelMoment | null>(() => levels.value.queue[0] ?? null);

  function dismissCards(keys: readonly string[]) {
    arrivals.value = dismissArrivals(arrivals.value, keys);
  }
  function dismissLevelMoment(memberId: string) {
    levels.value = dismissLevel(levels.value, memberId);
  }
  return { cards, levelMoment, dismissCards, dismissLevelMoment };
}

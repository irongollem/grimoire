import { computed, shallowRef, watch } from "vue";
import { useMyUnread, type UnreadRow } from "@/composables/player/useMyUnread";
import { useParty } from "@/composables/party/useParty";
import { usePlayableCharacters } from "@/composables/party/usePlayableCharacters";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import {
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

/**
 * What the player is told about as it happens (#1299): reveals that arrive while they look, and levels gained. Both
 * follow the unread set and the party the app already reads, so nothing new polls and nothing new subscribes; the
 * host decides when and how to show them, and only then loads what a card needs (`useArrivalCards`). Nothing is stored: a dismissed card stays unread on the Hearth.
 *
 * Silent while the DM plays a character: they just revealed those things themselves, and a preview is not a player.
 */
export function useArrivals() {
  const campaign = useCampaignStore();
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  const { data: unread, isFetching, dataUpdatedAt } = useMyUnread();
  const { characters } = usePlayableCharacters();
  const { dataUpdatedAt: partyReadAt } = useParty();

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
    // The party saved by the last visit is not a baseline: a level given since would read as given just now.
    preview.value || characters.value.length === 0 || partyReadAt.value < performance.timeOrigin
      ? undefined
      : characters.value.filter((c) => c.kind === "own").map((c) => ({ id: c.member.id, name: c.member.name, level: c.member.level, unspent_levels: c.member.unspent_levels })),
  );
  watch(
    [scope, members],
    () => (levels.value = trackLevels(levels.value, scope.value, members.value)),
    { immediate: true },
  );

  const queue = computed(() => arrivals.value.queue);
  const levelMoment = computed<LevelMoment | null>(() => levels.value.queue[0] ?? null);

  function dismissCards(keys: readonly string[]) {
    arrivals.value = dismissArrivals(arrivals.value, keys);
  }
  function dismissLevelMoment(memberId: string) {
    levels.value = dismissLevel(levels.value, memberId);
  }
  return { queue, levelMoment, dismissCards, dismissLevelMoment };
}

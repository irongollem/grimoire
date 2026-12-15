import { computed, ref, watch } from "vue";
import { FOLLOWING, onRoster, onTurnChange, pick, shownId as shownOf, statusOf, togglePin as toggle, type PanelFollow } from "@/lib/encounters/panelFollow";

/**
 * The runner side panel's selection (`panelFollow`). With `follow` false (the phone, where the panel is a sheet the DM
 * opens) nothing follows: `shownId` is just the pick, and there is no status. `activeId` is null before the fight starts.
 */
export function useRunnerPanelFollow(sources: {
  activeId: () => string | null;
  presentIds: () => readonly string[];
  follow: () => boolean;
}) {
  const state = ref<PanelFollow>(FOLLOWING);
  const followedId = computed(() => (sources.follow() ? sources.activeId() : null));

  watch(sources.activeId, () => {
    if (sources.follow()) state.value = onTurnChange(state.value);
  });
  watch(sources.presentIds, (ids) => {
    state.value = onRoster(state.value, ids);
  });

  const selectedId = computed({
    get: () => state.value.pickedId,
    set: (id: string | null) => {
      state.value = pick(state.value, id);
    },
  });

  return {
    selectedId,
    shownId: computed(() => shownOf(state.value, followedId.value)),
    pinned: computed(() => state.value.pinned),
    status: computed(() => statusOf(state.value, followedId.value)),
    togglePin() {
      state.value = toggle(state.value, followedId.value);
    },
    backToTurn() {
      state.value = FOLLOWING;
    },
  };
}

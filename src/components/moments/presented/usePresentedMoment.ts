import { computed, ref, shallowRef, watch } from "vue";
import { usePresented } from "@/composables/campaign/usePresentation";
import { nextHeld, isHeldOpen, type Held } from "@/lib/moments/presentedHold";
import { readClosedPresentation, writeClosedPresentation } from "@/lib/moments/presentedClosed";
import { useCampaignStore } from "@/stores/campaign";
import { usePresentedThing, type PresentedThing } from "./usePresentedThing";

/**
 * A player's presentation, as a screen holds it (#1299). What the DM presents is read from the campaign row and
 * resolved through the player's own projections; once shown it is held, so it stays when the DM stops (it then says
 * "Your DM has moved on") until this player closes it. A different presentation replaces it, the same one presented
 * again (a new moment) opens it again, and a close is remembered on this device so a reload does not bring it back.
 */
export function usePresentedMoment() {
  const campaign = useCampaignStore();
  const live = usePresented();
  const resolution = usePresentedThing(() => live.value);
  const held = shallowRef<Held<PresentedThing> | null>(null);
  const closedAt = ref<string | null>(null);

  watch(
    () => campaign.activeCampaignId,
    (id) => {
      closedAt.value = id ? readClosedPresentation(id) : null;
      held.value = null;
    },
    { immediate: true },
  );

  watch(
    [live, resolution],
    () => {
      held.value = nextHeld(held.value, live.value, resolution.value);
    },
    { immediate: true },
  );

  const open = computed(() => isHeldOpen(held.value, closedAt.value));

  function close() {
    const current = held.value;
    const id = campaign.activeCampaignId;
    if (!current || !id) return;
    writeClosedPresentation(id, current.ref.at);
    closedAt.value = current.ref.at;
    // What the DM has already moved on from has nothing left to wait for.
    if (current.ended) held.value = null;
  }

  return { held, open, close };
}

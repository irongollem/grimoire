<template>
  <!-- The card a room's click opens on the Atlas map (#1125, frame 03): what the
       party has done here, the fight staged in it, and the way into the room
       itself. Clicking a room used to dive straight into it; now the dive is
       one deliberate button. -->
  <section
    class="flex w-64 max-w-full flex-col gap-2 text-left"
    :aria-label="`${room.name}`"
    data-testid="room-card"
  >
    <div class="flex items-start gap-2">
      <h3 class="min-w-0 flex-1 break-words text-heading-sm font-bold text-foreground">{{ room.name }}</h3>
      <AppButton variant="ghost" size="icon-xs" :icon="IconClose" tooltip="Close" aria-label="Close room card" @click="emit('close')" />
    </div>

    <ul v-if="chips.length" class="flex flex-wrap items-center gap-1.5" aria-label="Room state">
      <li v-for="chip in chips" :key="chip.fact">
        <TagChip class="flex items-center gap-1">
          <component :is="chip.icon" v-if="chip.icon" class="h-3 w-3 shrink-0" aria-hidden="true" />
          {{ chip.label }}
        </TagChip>
      </li>
    </ul>

    <div class="flex flex-wrap items-center gap-1.5">
      <AppButton
        v-if="stagedFight"
        variant="live"
        size="sm"
        :icon="IconEncounter"
        label="Fight here"
        :tooltip="`Run ${stagedFight.name}`"
        @click="setupFightId = stagedFight.id"
      />
      <AppButton :variant="stagedFight ? 'outline' : 'primary'" size="sm" label="Open the room" @click="emit('open', room.id)" />
    </div>
    <FightSetupDialog :encounter-id="setupFightId" @close="setupFightId = null" />
  </section>
</template>

<script setup lang="ts">
import TagChip from "@/components/common/TagChip.vue";
import { computed, type Component } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import FightSetupDialog from "@/components/encounters/FightSetupDialog.vue";
import { useLocationStateForRooms } from "@/composables/locations/useLocationState";
import { useRoomFight } from "@/composables/locations/useRoomFight";
import { IconClose, IconEncounter, IconLoot, IconScan, IconShieldCheck } from "@/lib/icons";
import { isNotCleared } from "@/lib/locations/placeSubtitle";
import { LOCATION_STATE_FACT_LABELS, LOCATION_STATE_FACTS, type LocationStateFact } from "@/types/locationState.types";

const { room } = defineProps<{ room: { id: string; name: string } }>();

const emit = defineEmits<{ open: [id: string]; close: [] }>();

const ICONS: Record<LocationStateFact, Component> = {
  explored: IconScan,
  cleared: IconShieldCheck,
  looted: IconLoot,
};

const roomIds = computed(() => [room.id]);
const { stateOf } = useLocationStateForRooms(roomIds);

// Only a positive assertion draws a chip: "unknown" and an explicit false read the same here, as in the Rooms list.
// "Not cleared" is said once the room is explored (frame 06); an unexplored room has not been looked at.
const chips = computed(() => {
  const asserted = LOCATION_STATE_FACTS.filter((fact) => stateOf(room.id, fact)?.value).map((fact) => ({
    fact: fact as string,
    label: LOCATION_STATE_FACT_LABELS[fact].toLowerCase(),
    icon: ICONS[fact] as Component | null,
  }));
  const explored = stateOf(room.id, "explored")?.value === true;
  const cleared = stateOf(room.id, "cleared")?.value === true;
  if (isNotCleared({ explored, cleared })) {
    const at = asserted.findIndex((c) => c.fact === "explored") + 1;
    asserted.splice(at, 0, { fact: "not-cleared", label: "not cleared", icon: null });
  }
  return asserted;
});

const { stagedFight, setupFightId } = useRoomFight(() => room.id);
</script>

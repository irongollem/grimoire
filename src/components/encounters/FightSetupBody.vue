<template>
  <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
    <DraftConflictNotice :fields="conflictLabels" :on-discard="reset" />
    <EncounterCombatants
      v-model:combatants="form.combatants"
      :factions="form.factions"
      :monsters="monsters"
      :pickable-monsters="pickableMonsters"
      :npcs="npcs ?? []"
      :excluded-monster-ids="excludedMonsterIds"
      :difficulty="difficulty"
      @hide-monster="toggleHideMonster"
    >
      <template #party>
        <EncounterPartyLine
          :party="party"
          :party-loading="partyLoading"
          :companions="fieldableCompanions"
          :party-member-ids="form.party_member_ids"
          :companion-ids="form.companion_ids"
          :party-member-factions="form.party_member_factions"
          :factions="form.factions"
          @toggle-party-member="togglePartyMember"
          @toggle-companion="toggleCompanion"
          @set-member-faction="setMemberFaction"
        />
      </template>
    </EncounterCombatants>
  </div>

  <footer class="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
    <AutosaveStatus
      v-if="autosave"
      class="mr-auto"
      :status="autosave.status.value"
      :error="autosave.saveError.value"
      paused-label="Name the encounter to save"
    />
    <AppButton variant="subtle" size="sm" label="Done" @click="emit('done')" />
    <!-- Not offered until the heroes are known: a quick click would start a fight without them. -->
    <StartFightButton v-if="rosterReady" :encounter-id="encounter.id" :encounter-name="form.name" size="sm" :prepare="save" />
    <AppButton v-else variant="live" size="sm" label="Start fight" loading />
  </footer>

  <PaywallModal v-model="showPaywall" resource="encounters" />
</template>

<script setup lang="ts">
/**
 * The inside of `FightSetupDialog`: the builder's creature list and picker over one saved encounter, which saves
 * itself. Mounted per encounter, since the editor takes its record at setup.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import DraftConflictNotice from "@/components/common/feedback/DraftConflictNotice.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import EncounterCombatants from "@/components/encounters/EncounterCombatants.vue";
import EncounterPartyLine from "@/components/encounters/EncounterPartyLine.vue";
import StartFightButton from "@/components/encounters/StartFightButton.vue";
import { useEncounterEditor } from "@/composables/encounters/useEncounterEditor";
import { useEncounterRoster } from "@/composables/encounters/useEncounterRoster";
import type { Encounter } from "@/types/encounter.types";

const props = defineProps<{ encounter: Encounter }>();
const emit = defineEmits<{ done: [] }>();

const { form, conflictLabels, fillDefault, reset, autosave, save, showPaywall } = useEncounterEditor(() => props.encounter);

// An encounter made a moment ago by "Start a fight" holds nobody; one the DM set up keeps who it has.
const blank = !props.encounter.combatants.length && !props.encounter.party_member_ids.length && !props.encounter.companion_ids.length;
const {
  party, partyLoading, rosterReady, fieldableCompanions, npcs, pickableMonsters, monsters, excludedMonsterIds,
  toggleHideMonster, togglePartyMember, toggleCompanion, setMemberFaction, difficulty,
} = useEncounterRoster(form, { fillParty: blank, fill: fillDefault });

defineExpose({
  /** No creatures; the party is filled in by itself, so it does not count. */
  empty: computed(() => form.combatants.length === 0),
  flush: () => autosave?.saveNow(),
});
</script>

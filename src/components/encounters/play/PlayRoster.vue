<template>
  <div ref="rootEl" class="play-roster" aria-label="Initiative order">
    <template v-for="c in combatants" :key="c.instance_id">
      <PlayRosterRow
        :combatant="c"
        :factions="factions"
        :active="c.instance_id === activeId"
        :selected="c.instance_id === selectedId"
        :picked="selection.selection.isSelected(c.instance_id)"
        @select="emit('select', $event)"
        @pick="selection.selection.toggle($event)"
      />
      <RunnerFallenOffer
        v-if="offered(c)"
        :combatant="c"
        @dismiss="dismissed.add(c.instance_id)"
        @mark="markFor(c)"
      />
    </template>
    <p v-if="!combatants.length" class="play-roster-empty">
      No combatants. Go back to the builder to add monsters and party members.
    </p>
    <SetDownDialog :open="marking !== null" mode="fallen" :member="marking" @close="marking = null" />
  </div>
</template>

<script setup lang="ts">
import { nextTick, reactive, ref, watch } from "vue";
import SetDownDialog from "@/components/memorials/SetDownDialog.vue";
import RunnerFallenOffer from "@/components/encounters/RunnerFallenOffer.vue";
import { useInjectedRunnerGroupActions } from "@/composables/encounters/useRunnerGroupActions";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { useCampaignMemorials } from "@/composables/memorials/useMemorials";
import { useParty } from "@/composables/party/useParty";
import { prefersReducedMotion } from "@/lib/motion";
import type { FactionColor, RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import PlayRosterRow from "./PlayRosterRow.vue";

/**
 * The one combatant list of the run screen (#1437), at every width: each row sizes itself by its own container.
 * `combatants` arrive already in initiative order. Rows are keyed by instance id, never by position, so a doorbell
 * ring that re-sorts or re-renders the list leaves a half-typed HP or initiative where it is.
 */
const { combatants, factions, selectedId, activeId } = defineProps<{
  combatants: readonly RunCombatant[];
  factions: readonly FactionColor[];
  /** The creature whose card is open. */
  selectedId: string | null;
  /** Whose turn it is; null before the fight starts. */
  activeId: string | null;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const selection = useInjectedRunnerGroupActions();
const { data: party } = useParty();
const { data: memorials } = useCampaignMemorials();
const testRun = useTestRun();

/** "Not yet" lasts for this run: the offer is not remembered anywhere else. */
const dismissed = reactive(new Set<string>());
const marking = ref<PartyMember | null>(null);

function memberOf(c: RunCombatant): PartyMember | null {
  const id = c.party_member_id;
  if (c.type !== "player" || !id || !party.value) return null;
  return party.value.find((m) => m.id === id) ?? null;
}

/** Three failed saves on a party member with no memorial in effect, not waved off yet. Nobody is set down in a test run. */
function offered(c: RunCombatant): boolean {
  if (testRun.active() || c.death_saves.failures < 3 || dismissed.has(c.instance_id) || !memorials.value) return false;
  const member = memberOf(c);
  if (!member) return false;
  return !memorials.value.some((m) => m.party_member_id === member.id && m.restored_at === null);
}

function markFor(c: RunCombatant) {
  marking.value = memberOf(c);
}

// The turn moves down the list; keep the active row on screen.
const rootEl = ref<HTMLElement | null>(null);
watch(
  () => activeId,
  async (id) => {
    if (!id) return;
    await nextTick();
    const row = rootEl.value?.querySelector(`[data-row-id="${CSS.escape(id)}"]`);
    row?.scrollIntoView?.({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  },
  { immediate: true, flush: "post" },
);
</script>

<style scoped>
@reference "@/assets/main.css";

.play-roster-empty {
  @apply py-16 text-center text-body italic text-muted-foreground;
}
</style>

<template>
  <!--
    A monster's reveal, in the app's one reveal control.

    Monsters are the second storage model: there is no `audience` column on
    the monster, but a discovery row whose absence means "not discovered" and whose
    `audience` (party, members or nobody) says who. `useMonsterVisibility` already
    exposes exactly the four `RevealAdapter` operations, so the control never
    learns which model it is talking to.

    The "what" is a single gate — whether players get the full stat block or
    just name, art and CR. Revealing the numbers is a real decision at the
    table, and it was previously reachable only from a phone.
  -->
  <RevealControl :adapter="adapter" :entity-name="monster.name" :form="form">
    <template #what>
      <p class="mb-2 text-label font-semibold text-muted-foreground">
        THEY ALSO SEE
      </p>
      <RevealOption
        label="Full stat block"
        :checked="!!currentDiscovery?.reveal_stats"
        @toggle="toggleStats"
      />
    </template>
  </RevealControl>
</template>

<script setup lang="ts">
import { toRef } from "vue";
import RevealControl from "@/components/common/reveal/RevealControl.vue";
import RevealOption from "@/components/common/reveal/RevealOption.vue";
import { useMonsterVisibility } from "@/composables/monsters/useMonsterVisibility";
import type { RevealAdapter, RevealForm } from "@/lib/reveal";
import type { Monster } from "@/types/monster.types";

const { monster, form = "button" } = defineProps<{
  monster: Pick<Monster, "id" | "name" | "is_shared">;
  form?: RevealForm;
}>();

const { currentDiscovery, isMemberVisible, setWholeParty, toggleMember, unshare, updateStats } =
  useMonsterVisibility(toRef(() => monster));

// Named explicitly rather than spread, so that the composable growing a method
// cannot silently change what the control is handed.
const adapter: RevealAdapter = { isMemberVisible, toggleMember, setWholeParty, unshare };

function toggleStats() {
  const discovery = currentDiscovery.value;
  // No discovery row means nobody can see this monster at all, so there is
  // nothing to gate. RevealBody already dims "what" in that state.
  if (!discovery) return;
  updateStats({ id: discovery.id, revealStats: !discovery.reveal_stats });
}
</script>

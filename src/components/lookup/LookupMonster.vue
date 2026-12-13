<template>
  <LookupShell
    :kind-line="kindLine"
    :title="monster?.name ?? subject.name ?? LOOKUP_KIND_LABELS.monster"
    :to="lookupPageRoute(subject)"
    :loading="!monster && isLoading"
    :missing="monster ? null : 'This monster could not be found.'"
    @back="emit('back')"
    @navigate="emit('navigate')"
  >
    <MonsterSheet v-if="monster" :monster="monster" reader />
  </LookupShell>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import LookupShell from "@/components/lookup/LookupShell.vue";
import { lookupSheetLoading } from "@/components/lookup/lookupSheetLoading";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { useMonsterWithArt } from "@/composables/monsters/useMonsters";
import { monsterIdentityLine } from "@/lib/monsterDisplay";
import { LOOKUP_KIND_LABELS, lookupPageRoute, type LookupSubject } from "@/lib/search/lookupSubject";

const MonsterSheet = defineAsyncComponent({ loader: () => import("@/components/monsters/MonsterSheet.vue"), loadingComponent: lookupSheetLoading });

const { subject } = defineProps<{ subject: Extract<LookupSubject, { id: string }> }>();
const emit = defineEmits<{ back: []; navigate: [] }>();

const { monster, isLoading } = useMonsterWithArt(computed(() => subject.id));
const { labelFor } = useSourceTitles();

const kindLine = computed(() => {
  const m = monster.value;
  if (!m) return LOOKUP_KIND_LABELS.monster;
  return [LOOKUP_KIND_LABELS.monster, monsterIdentityLine(m), `CR ${m.stat_block.challenge_rating}`, labelFor(m.source, m.source_title)]
    .filter(Boolean)
    .join(" · ");
});
</script>

<template>
  <LookupShell
    :kind-line="kindLine"
    :title="spell?.name ?? subject.name ?? LOOKUP_KIND_LABELS.spell"
    :to="to ?? lookupPageRoute(subject)"
    :loading="!spell && isPending && !error"
    :missing="spell ? null : error ? 'This spell could not be loaded.' : 'This spell could not be found.'"
    @back="emit('back')"
    @navigate="emit('navigate')"
  >
    <SpellSheet v-if="spell" :spell="spell" compact />
  </LookupShell>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import LookupShell from "@/components/lookup/LookupShell.vue";
import { lookupSheetLoading } from "@/components/lookup/lookupSheetLoading";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { useSpellWithArt } from "@/composables/spells/useSpellWithArt";
import { LOOKUP_KIND_LABELS, lookupPageRoute, type LookupSubject } from "@/lib/search/lookupSubject";
import { spellLevelLabel } from "@/types/spell.types";

const SpellSheet = defineAsyncComponent({ loader: () => import("@/components/spells/SpellSheet.vue"), loadingComponent: lookupSheetLoading });

const { subject, to = undefined } = defineProps<{
  subject: Extract<LookupSubject, { id: string }>;
  /** Where "Open page" goes, where it is not the DM's spell page. */
  to?: string;
}>();
const emit = defineEmits<{ back: []; navigate: [] }>();

const { spell, isPending, error } = useSpellWithArt(computed(() => subject.id));
const { labelFor } = useSourceTitles();

const kindLine = computed(() => {
  const s = spell.value;
  if (!s) return LOOKUP_KIND_LABELS.spell;
  return [LOOKUP_KIND_LABELS.spell, `${spellLevelLabel(s.level)} ${s.school}${s.ritual ? " (ritual)" : ""}`, labelFor(s.source, s.source_title)]
    .filter(Boolean)
    .join(" · ");
});
</script>

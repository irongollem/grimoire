<template>
  <section v-if="show" class="rounded-lg border border-border bg-card overflow-hidden" aria-label="Optional class features">
    <h3 class="px-4 py-2.5 border-b border-border text-eyebrow text-muted-foreground">Optional class features</h3>
    <ul class="divide-y divide-border">
      <li v-for="offer in available" :key="`take-${offer.replacedKey}`" class="px-4 py-2.5 flex items-center justify-between gap-3">
        <span class="text-body">{{ offer.replacementName }} <span class="text-muted-foreground">instead of {{ offer.replacedFeatureName }}</span></span>
        <AppButton variant="outline" size="sm" :label="`Take ${offer.replacementName} instead of ${offer.replacedFeatureName}`" :loading="pending" @click="apply(offer.replacedKey, offer.replacementId)" />
      </li>
      <li v-for="offer in taken" :key="`undo-${offer.replacedKey}`" class="px-4 py-2.5 flex items-center justify-between gap-3">
        <span class="text-body">{{ offer.replacementName }} <span class="text-muted-foreground">in place of {{ offer.replacedFeatureName }}</span></span>
        <AppButton variant="outline" size="sm" :label="`Back to ${offer.replacedFeatureName}`" :loading="pending" @click="apply(offer.replacedKey, null)" />
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { useAllFeatures } from "@/composables/rules/useFeatures";
import { useToast } from "@/composables/useToast";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import { parseMechanics } from "@/rules/features/mechanics";
import { swapsAvailableOnSheet, swapsTakenOnSheet, withSwap } from "@/rules/features/levelUpChoices";
import type { PartyMember } from "@/types/party.types";

/**
 * Tasha's optional class features, adopted or given back from the sheet (#1286).
 * Shown only to someone who may edit the character, when the table's rule is on
 * and the character plays the 2014 rules. Writes the same
 * `class_choices.feature_swaps` entry level-up writes.
 */
const { member, granted, canWrite } = defineProps<{
  member: PartyMember;
  granted: GrantedFeature[];
  canWrite: boolean;
}>();

const toast = useToast();
const ruleOn = useIsRuleEnabled("tashas_optional_features");
const { data: allFeatures } = useAllFeatures();
const { mutate: updateMember, isPending: pending } = useUpdatePartyMember();

const features = computed(() => allFeatures.value ?? []);
const candidates = computed(() =>
  features.value
    .map((f) => ({ ...f, mechanics: parseMechanics(f.mechanics).mechanics }))
    .filter((f) => f.mechanics.replaces !== undefined),
);

const available = computed(() =>
  swapsAvailableOnSheet({
    candidates: candidates.value,
    granted,
    classChoices: member.class_choices,
    optionalRuleOn: ruleOn.value,
    ruleset: member.ruleset,
  }),
);
const taken = computed(() => swapsTakenOnSheet({ features: features.value, classChoices: member.class_choices }));

const show = computed(() => canWrite && ruleOn.value && member.ruleset === "2014" && (available.value.length > 0 || taken.value.length > 0));

function apply(replacedKey: string, replacementId: string | null) {
  updateMember(
    { id: member.id, update: { class_choices: withSwap(member.class_choices, replacedKey, replacementId) } },
    { onError: (e) => toast.error(toast.fromError(e, "Couldn't change that feature.")) },
  );
}
</script>

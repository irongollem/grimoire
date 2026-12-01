<template>
  <div class="space-y-4 pb-8">
    <!-- No character linked -->
    <div v-if="!linkedMemberId" class="flex flex-col items-center gap-4 py-16 text-center">
      <p class="font-fell text-base text-muted-foreground italic">No character linked to your account.</p>
      <RouterLink to="/play/character" class="text-label-lg text-primary hover:underline">← Back</RouterLink>
    </div>

    <div v-else-if="isLoading" class="flex justify-center py-16">
      <LoadingSpinner />
    </div>

    <div v-else-if="!member" class="flex flex-col items-center gap-4 py-16 text-center">
      <p class="font-fell text-base text-muted-foreground italic">Character not found.</p>
      <RouterLink to="/play/character" class="text-label-lg text-primary hover:underline">← Back</RouterLink>
    </div>

    <template v-else>
      <!-- Keyed on the member so the panel reloads its per-character prefs when DM
           playing a character switches to a different party member (PlayerLayout.vue's
           preview-member picker changes this without a route navigation). -->
      <CharacterSheetExportPanel
        :key="member.id"
        :member="member"
        :inventory="inventory"
        :storage-key="member.id"
        :species-name="speciesName"
        :senses-text="sensesText"
        :background-name="backgroundName"
        :items="items"
      >
        <template #back>
          <RouterLink
            to="/play/character"
            class="text-label-lg text-muted-foreground hover:text-foreground transition-colors"
          >← Back</RouterLink>
        </template>
      </CharacterSheetExportPanel>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { useParty } from "@/composables/party/useParty";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import { usePartyInventory } from "@/composables/items/usePartyInventory";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { inventoryItemRef } from "@/lib/itemRef";
import { characterSenses, formatSenses } from "@/rules/characterSenses";
import { ruleExtrasOf } from "@/rules/ruleEffects";
import { useMemberSpeciesGrants } from "@/composables/features/useSpeciesGrants";
import { useSpeciesByIds } from "@/composables/rules/useSpecies";
import { useBackgroundNameMap } from "@/composables/rules/useBackgrounds";
import CharacterSheetExportPanel from "@/components/character-sheet/CharacterSheetExportPanel.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";

const auth = useAuthStore();
const tableUi = useTableUiStore();

// Derive the member ID from auth — never trust URL params for this
// (issue #419: players can only export their own sheet).
// A DM playing a character at the AI table reads playingAsMemberId, so the sheet is that character's.
const linkedMemberId = computed(() =>
  tableUi.playingAsMemberId ?? auth.linkedPartyMemberId,
);

const { data: partyMembers, isLoading } = useParty();
const member = computed(() =>
  partyMembers.value?.find((m) => m.id === linkedMemberId.value) ?? null,
);
// Anything below that reads through useRuleset reads the character's edition, not the table's (useRuleset.ts).
provideCharacterRuleset(() => member.value);
const { data: inventoryItems } = usePartyInventory();
const { data: speciesById } = useSpeciesByIds(() => [member.value?.species_id]);
const backgroundMap = useBackgroundNameMap(() => [member.value?.background_id]);

const inventory = computed(() =>
  (inventoryItems.value ?? []).filter((i) => i.carried_by === linkedMemberId.value),
);
// Carried rows resolve in the player projection, plus library ids read by id (#961, #972).
const { data: projection } = usePlayerItemProjection();
const { items } = useStoredItemRefs(() => inventory.value.map(inventoryItemRef), projection);

const { features: speciesFeatures } = useMemberSpeciesGrants(member);
const sensesText = computed(() => {
  const m = member.value;
  return m ? formatSenses(characterSenses({ features: speciesFeatures.value, ruleset: m.ruleset, senses: m.senses, rules: ruleExtrasOf(m.rule_effects).rules })) : null;
});
const speciesName = computed(() =>
  member.value?.species_id ? (speciesById.value.get(member.value.species_id)?.name ?? null) : null,
);
const backgroundName = computed(() =>
  member.value?.background_id ? (backgroundMap.value.get(member.value.background_id) ?? null) : null,
);
</script>

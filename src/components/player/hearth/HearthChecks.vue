<template>
  <HearthSection title="Checks">
    <!-- Folded by default, never remembered: at the table the turn's attacks and features come first. -->
    <AppButton
      variant="ghost"
      size="body"
      block
      class="min-h-11 justify-start rounded-lg border border-border bg-card text-left"
      :aria-expanded="open"
      :aria-controls="panelId"
      @click="open = !open"
    >
      <IconChevronRight class="h-4 w-4 shrink-0 transition-transform" :class="open ? 'rotate-90' : ''" aria-hidden="true" />
      <span>
        <span class="font-semibold text-foreground">Checks, saves and skills</span>
        <span class="text-muted-foreground"> tap to roll, hold for advantage</span>
      </span>
    </AppButton>
    <Transition v-bind="drawerTransition()">
      <div v-show="open" :id="panelId" class="overflow-hidden">
        <AbilityScoreTable
          layout="sheet"
          :scores="effectiveScores"
          :saves="saves"
          :roll-mode-picker="true"
          :check-bonus="abilityCheckBonus"
          @roll-ability="sheet.rollAbility"
          @roll-save="sheet.rollSave"
        />
        <div class="border-t border-border px-3 pt-2.5 pb-2">
          <p class="hearth-skills-label">Skills</p>
          <SkillRollList
            density="compact"
            :member="member"
            :rolls="sheet.rolls"
            @roll="sheet.onChildRoll"
          />
        </div>
      </div>
    </Transition>
  </HearthSection>
</template>

<script setup lang="ts">
import { ref, useId } from "vue";
import HearthSection from "./HearthSection.vue";
import AbilityScoreTable from "@/components/common/statblock/AbilityScoreTable.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SkillRollList from "@/components/player/SkillRollList.vue";
import { IconChevronRight } from "@/lib/icons";
import { drawerTransition } from "@/lib/motion";
import type { useCharacterRolls } from "@/composables/party/useCharacterRolls";
import type { PartyMember } from "@/types/party.types";

/**
 * Ability checks, saves and the eighteen skills at the table. Every roll goes
 * through `useCharacterRolls` and `SkillRollList`, the character sheet's own
 * paths, so Wild Shape scores, conditions, Exhaustion, roll modes and immersive
 * whispered rolls behave exactly as they do there.
 */
const { member, sheet } = defineProps<{
  member: PartyMember;
  /** The turn's rolls, owned by the Hearth, which shows their toast. */
  sheet: ReturnType<typeof useCharacterRolls>;
}>();
const { effectiveScores, saves, abilityCheckBonus } = sheet;

const open = ref(false);
const panelId = useId();
</script>

<style scoped>
/* The same small-capital voice as the section rubric, quieter. */
.hearth-skills-label {
  margin: 0 0 0.25rem;
  font-family: "Cinzel", Georgia, serif;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--muted-foreground);
}
</style>

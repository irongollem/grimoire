<template>
  <div class="max-w-2xl mx-auto pb-8 space-y-6">

    <!-- Step indicator. The player's top bar names the page; the DM's shell
         (/party/new) has no bar from md up, so the DM's heading stays. -->
    <div>
      <h1 v-if="isDmCreate" class="mb-3 text-heading-lg font-bold text-foreground">Create Character</h1>
      <div ref="stepBar" class="flex items-center gap-1 overflow-x-auto pb-1">
        <template v-for="(step, idx) in WIZARD_STEPS" :key="step.id">
          <AppButton
            variant="ghost"
            size="xs"
            class="shrink-0"
            :active="wizardStep === idx"
            :data-current-step="wizardStep === idx ? 'true' : undefined"
            :disabled="idx > wizardStep || idx < firstOpenStep"
            :class="idx < wizardStep ? 'text-primary/70 hover:text-primary' : ''"
            @click="idx < wizardStep && idx >= firstOpenStep && (wizardStep = idx)"
          >
            <span class="w-4 h-4 rounded-full text-2xs flex items-center justify-center shrink-0"
              :class="wizardStep === idx ? 'bg-white/20' : idx < wizardStep ? 'bg-primary/20' : 'bg-muted'">
              {{ idx + 1 }}
            </span>
            {{ step.label }}
          </AppButton>
          <div v-if="idx < WIZARD_STEPS.length - 1" class="shrink-0 w-3 h-px bg-border" />
        </template>
      </div>
    </div>

    <!-- Step: Edition (new characters only; every later step is filtered by it) -->
    <CharacterCreateEditionStep v-if="currentStepId === 'edition'" :form="form" />

    <!-- Step: Basics -->
    <CharacterCreateBasicsStep v-else-if="currentStepId === 'basics'" :form="form" />

    <!-- Step: Abilities -->
    <CharacterCreateAbilitiesStep v-else-if="currentStepId === 'abilities'" :form="form" />

    <!-- Step: Background & Identity -->
    <CharacterCreateBackgroundStep v-else-if="currentStepId === 'background'" :form="form" />

    <!-- Step: Class. The saved character takes it through the level-up wizard, as it takes every later level. -->
    <LevelUpWizard
      v-else-if="currentStepId === 'class' && savedMember"
      creation
      :member="savedMember"
      @done="takeClass"
    />

    <!-- Step: Equipment -->
    <CharacterCreateEquipmentStep v-else-if="currentStepId === 'equipment'" :form="form" />

    <!-- Step: Done -->
    <CharacterCreateDoneStep v-else-if="currentStepId === 'done' && savedMember" :form="form" />

    <!-- Footer nav (not shown on Done step — actions are inline there) -->
    <p v-if="blockedByNoName" class="text-caption text-ink-caution italic text-right">
      Give your character a name on the Basics step to continue.
    </p>
    <p v-else-if="blockedByAsiChoice" class="text-caption text-ink-caution  italic text-right">
      Finish the ability score choice above, or clear it, before continuing.
    </p>
    <p v-else-if="blockedByOriginFeat" class="text-caption text-ink-caution italic text-right">
      {{ originFeatMessage }} Pick another background to continue.
    </p>
    <p v-else-if="blockedByOriginFeatChoicesNow" class="text-caption text-ink-caution italic text-right">
      Finish the origin feat's choices above before creating the character.
    </p>
    <div class="flex items-center justify-between pt-2 border-t border-border">
      <!-- Back / Cancel -->
      <AppButton v-if="wizardStep > firstOpenStep" variant="subtle" size="md" label="← Back" @click="wizardStep--" />
      <AppButton v-else-if="wizardStep === 0" variant="subtle" size="md" label="Cancel" @click="router.push(backRoute)" />
      <span v-else />

      <!-- Next / Skip (hidden on Done step) -->
      <div v-if="wizardStep < WIZARD_STEPS.length - 1" class="flex items-center gap-2">
        <!-- The class is taken inside its own wizard, which moves on when it is confirmed: Skip leaves the character classless. -->
        <AppButton v-if="currentStepId === 'class'" variant="ghost" size="md" label="Skip" @click="wizardStep++" />
        <AppButton v-else-if="currentStepId !== 'edition' && currentStepId !== 'background'" variant="ghost" size="md" label="Skip" :disabled="blockedByAsiChoice || blockedByOriginFeat || (currentStepId === 'basics' && (!hasName || speciesNeedsVariant))" @click="wizardStep++" />
        <AppButton
          v-if="currentStepId !== 'class'"
          variant="primary"
          size="md"
          :label="currentStepId === 'background' ? 'Create character →' : 'Next →'"
          :loading="saving"
          :disabled="nextBlocked"
          @click="next"
        />
      </div>
    </div>

  </div>
</template>

<script setup lang="ts">
import { inject, computed, ref, watch, onMounted, nextTick } from "vue";
import { CHARACTER_FORM_KEY } from "@/composables/party/useCharacterCreationForm";
import { editionStepBlocked } from "@/composables/party/characterCreationEdition";
import { WIZARD_STEPS } from "@/rules/characterCreation";
import { walkSpeedFromSubrace } from "@/rules/speciesStats";
import { useConfirm } from "@/composables/useConfirm";
import { useUnsavedGuard } from "@/composables/useUnsavedGuard";
import { prefersReducedMotion } from "@/lib/motion";
import AppButton from "@/components/common/controls/AppButton.vue";
import CharacterCreateEditionStep from "@/components/player/CharacterCreateEditionStep.vue";
import CharacterCreateBasicsStep from "@/components/player/CharacterCreateBasicsStep.vue";
import CharacterCreateAbilitiesStep from "@/components/player/CharacterCreateAbilitiesStep.vue";
import CharacterCreateBackgroundStep from "@/components/player/CharacterCreateBackgroundStep.vue";
import LevelUpWizard from "@/levelup/LevelUpWizard.vue";
import CharacterCreateEquipmentStep from "@/components/player/CharacterCreateEquipmentStep.vue";
import CharacterCreateDoneStep from "@/components/player/CharacterCreateDoneStep.vue";

const form = inject(CHARACTER_FORM_KEY)!;
const {
  router, f, wizardStep, isDmCreate, backRoute, backgroundAsiIncomplete, chosenRuleset, landingCampaign,
  finished, originFeatMessage, originFeatPending, blockedByOriginFeatChoices, selectedSpecies, saving, savedMember, firstOpenStep,
  createCharacter, classTaken,
} = form;
const confirm = useConfirm();

// Everything made so far lives only in this form: one tap on the bottom nav, a
// back gesture or Cancel would throw it away. Past the first step, or once a name
// is typed, leaving asks first; a character that has been saved (at the end of
// Background) is a usable one, so leaving it is no loss.
useUnsavedGuard({
  isDirty: () => !savedMember.value && !finished.value && (wizardStep.value > 0 || !!f.name.trim()),
  ask: () => confirm.confirm("Your character isn't saved yet. Leave and lose what you've entered?", {
    title: "Leave character creation?",
    confirmLabel: "Leave",
  }),
});

const currentStepId = computed(() => WIZARD_STEPS[wizardStep.value]?.id ?? "done");

// Nothing is saved without a name, and Basics (where it is typed) can be skipped.
const hasName = computed(() => !!f.name.trim());
const blockedByNoName = computed(() => currentStepId.value === "background" && !hasName.value);

// A half-made 2024 background ASI choice blocks leaving the background step —
// it must be finished or explicitly cleared (empty is a valid skip).
const blockedByAsiChoice = computed(() => currentStepId.value === "background" && backgroundAsiIncomplete.value);
// A background whose origin feat is not in this table's books cannot be taken.
const blockedByOriginFeat = computed(() => currentStepId.value === "background" && originFeatMessage.value !== null);

// A character is saved with its origin feat's choices answered, so the step cannot be left before they are.
const blockedByOriginFeatChoicesNow = computed(() => currentStepId.value === "background" && blockedByOriginFeatChoices.value);

// A species that leaves its walking speed to the variant has none until one is
// chosen, the same rule the player species picker applies.
const speciesNeedsVariant = computed(
  () => !!selectedSpecies.value && walkSpeedFromSubrace(selectedSpecies.value) && !f.subrace,
);

// Each step says what it needs before Next: an edition the table can take, a name.
const nextBlocked = computed(() => {
  if (blockedByNoName.value || blockedByAsiChoice.value || blockedByOriginFeat.value || blockedByOriginFeatChoicesNow.value) return true;
  // Leaving Background saves the character, and the feats it grants must have loaded to be saved with it.
  if (currentStepId.value === "background" && (originFeatPending.value || saving.value)) return true;
  if (currentStepId.value === "edition") {
    return editionStepBlocked({ chosen: chosenRuleset.value, landing: landingCampaign.value, isDmCreate: isDmCreate.value });
  }
  return currentStepId.value === "basics" && (!hasName.value || speciesNeedsVariant.value);
});

/** Leaving Background saves the character as a classless level 1; every other step just moves on. */
async function next() {
  if (currentStepId.value === "background" && !(await createCharacter())) return;
  wizardStep.value++;
}

/** The level-up wizard gave the character its class: read it back and go on to the equipment. */
async function takeClass() {
  await classTaken();
  wizardStep.value++;
}

// The bar scrolls sideways on a phone, so the step the player is on has to be
// brought into view whenever it changes, or from step 5 on it sits off-screen.
const stepBar = ref<HTMLElement | null>(null);
async function revealCurrentStep() {
  await nextTick();
  const el = stepBar.value?.querySelector<HTMLElement>("[data-current-step='true']");
  el?.scrollIntoView?.({
    inline: "center",
    block: "nearest",
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}
watch(wizardStep, revealCurrentStep);
onMounted(revealCurrentStep);
</script>

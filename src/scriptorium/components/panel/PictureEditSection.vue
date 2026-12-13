<template>
  <PanelSection title="Edit picture" data-testid="panel-picture-edit">
    <RecipeQuickEdits :settings="settings" @change="change" />

    <div class="flex flex-col items-start gap-2 border-t border-border pt-3">
      <AppButton variant="subtle" size="sm" :icon="IconSettings" label="More tools: open the Illuminator…" data-testid="panel-open-workbench" @click="emit('workbench')" />
      <AppButton
        v-if="treated"
        variant="ghost"
        size="sm"
        :icon="IconUndo"
        label="Reset to the original picture"
        data-testid="panel-reset-picture"
        @click="reset"
      />
    </div>
  </PanelSection>
</template>

<script setup lang="ts">
/**
 * The quick edits for a picture, in the panel where it sits (#1176 frame 11).
 * Edges, colour, vignette and the paper wash (`RecipeQuickEdits`) are all the picture's recipe (`illuminate`): a
 * choice there reads the recipe, changes one step and this hands back the write for
 * the picture (`treatmentPatch`), which the parent applies to the image node
 * or the art item. Nothing is kept here, so the workbench opened from "More
 * tools" shows exactly what was set and the other way round.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import PanelSection from "@/scriptorium/components/panel/PanelSection.vue";
import RecipeQuickEdits from "@/illuminator/public/components/RecipeQuickEdits.vue";
import { aiStepOf, parseSettings, type IlluminateSettings } from "@/illuminator/public/lib/treatment";
import { resetPatch, treatmentPatch, type TreatmentPatch } from "@/scriptorium/lib/panel/pictureTreatment";
import { useConfirm } from "@/composables/useConfirm";
import { IconSettings, IconUndo } from "@/lib/icons";

const { values } = defineProps<{
  /** The picture's own values: an image node's attrs, or art props. */
  values: Record<string, unknown>;
}>();

const emit = defineEmits<{
  patch: [patch: TreatmentPatch];
  workbench: [];
}>();

const settings = computed(() => parseSettings(values.illuminate));
const treated = computed(() => typeof values.original === "string" && values.original !== "");

const { confirm } = useConfirm();

/** Back to the original file. An AI result cannot be made again for free, so it asks first. */
async function reset() {
  if (aiStepOf(settings.value) && !(await confirm("This drops the AI result you paid for.", { title: "Use the original picture?", confirmLabel: "Drop it", danger: true }))) return;
  emit("patch", resetPatch(values));
}

function change(next: IlluminateSettings) {
  emit("patch", treatmentPatch(values, next));
}
</script>

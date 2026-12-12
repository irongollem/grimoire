<template>
  <IlluminatorWorkbench
    :original="src"
    :settings="null"
    :name="name"
    :done-label="doneLabel"
    :user-id="userId"
    :document-id="null"
    :campaign-id="campaignId"
    :art-look="null"
    :start-tool="startTool"
    :saving="baking"
    @done="onDone"
    @flatten="(url) => emit('done', url)"
    @cancel="emit('cancel')"
  />
</template>

<script setup lang="ts">
/**
 * The Illuminator on a picture of its own, outside any book: an entity's portrait, or an uploaded picture. It opens
 * the full-screen workbench on `src`, and Done bakes the recipe into one stored flat picture and hands its URL up,
 * so the caller writes it back wherever the picture lives. A recipe with no steps changes nothing, so it cancels
 * instead of storing a copy. Only pictures `canIlluminate` accepts can be opened. The workbench shows its own
 * finishing state while `done` waits on the bake.
 */
import { ref } from "vue";
import IlluminatorWorkbench from "@/scriptorium/illuminator/components/IlluminatorWorkbench.vue";
import { bakeAndUpload } from "@/scriptorium/illuminator/lib/bakeUpload";
import { hasSteps, type IlluminateSettings } from "@/scriptorium/illuminator/lib/treatment";
import type { WorkbenchTool } from "@/scriptorium/illuminator/useIlluminateWorkbench";
import { useToast } from "@/composables/useToast";
import { getCurrentUser } from "@/lib/supabase";

const { src, name, campaignId, startTool, doneLabel = "Done" } = defineProps<{
  /** The stored picture to edit. */
  src: string;
  /** What the picture is called in the title. */
  name: string;
  /** The campaign its AI actions are paid for in; null where there is none (the actions are then not offered). */
  campaignId: string | null;
  startTool?: WorkbenchTool;
  /** The whole text of the Done button. */
  doneLabel?: string;
}>();

const emit = defineEmits<{
  /** The edited picture, stored: its URL replaces `src`. */
  done: [url: string];
  cancel: [];
}>();

const toast = useToast();
const userId = getCurrentUser()?.id;
const baking = ref(false);

async function onDone(settings: IlluminateSettings) {
  if (!hasSteps(settings)) {
    emit("cancel");
    return;
  }
  if (!userId) {
    toast.error("Sign in again to save your edits.");
    return;
  }
  baking.value = true;
  try {
    const { url } = await bakeAndUpload(src, settings, userId);
    emit("done", url);
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Could not save your edits.");
  } finally {
    baking.value = false;
  }
}
</script>

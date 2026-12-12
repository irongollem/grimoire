<template>
  <ListPageLayout title="Illuminator" description="Edit a picture: crop, tear its edges, grade, paint, or ask the AI">
    <div class="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <!-- The result: the baked picture is already in the user's pictures (asset-images), so there is nothing more to save. -->
      <section v-if="result" class="flex flex-col items-center gap-3 rounded-lg border border-border bg-card p-4">
        <img :src="result" alt="The edited picture" class="max-h-[28rem] max-w-full rounded-md object-contain" />
        <p class="text-body text-muted-foreground">Saved to your pictures.</p>
        <div class="flex gap-2">
          <AppButton variant="outline" size="sm" label="Edit it again" @click="open(result)" />
          <AppButton variant="primary" size="sm" label="Start another" @click="startAnother" />
        </div>
      </section>

      <template v-else>
        <p v-if="refusal" class="rounded-md border border-border bg-muted p-3 text-body" role="alert">{{ refusal }}</p>
        <div class="grid gap-4 md:grid-cols-2">
          <section class="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
            <h2 class="text-title">Upload a picture</h2>
            <p class="text-caption text-muted-foreground">Drop in a file from your device.</p>
            <ImageUpload
              :model-value="null"
              bucket="asset-images"
              placeholder="Drop a picture or click to upload"
              @update:model-value="onUploaded"
            />
          </section>
          <section class="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
            <h2 class="text-title">Your pictures</h2>
            <p class="text-caption text-muted-foreground">Portraits, places, handouts and earlier edits.</p>
            <!-- The same well as the upload's drop zone beside it, so the two choices read as a pair. -->
            <div class="flex flex-1 flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border p-6">
              <IconLibrary class="size-6 text-muted-foreground" aria-hidden="true" />
              <AppButton variant="outline" label="Browse pictures" @click="pickerOpen = true" />
            </div>
          </section>
        </div>
      </template>
    </div>
  </ListPageLayout>

  <ArtPickerModal :show="pickerOpen" @select="onPicked" @close="pickerOpen = false" />

  <PictureIlluminator
    v-if="editing"
    :src="editing"
    name="this picture"
    :campaign-id="campaign.activeCampaignId"
    done-label="Done, save to my pictures"
    @done="onDone"
    @cancel="editing = null"
  />
</template>

<script setup lang="ts">
/**
 * The Illuminator as a tool of its own (#1435): pick or upload a picture, edit it, and the baked result lands in the
 * user's pictures. There is no record here, so Post-Mutation Navigation does not apply: the result on this page is
 * the success feedback.
 */
import { ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ListPageLayout from "@/components/common/list/ListPageLayout.vue";
import ImageUpload from "@/components/common/media/ImageUpload.vue";
import ArtPickerModal from "@/components/common/overlays/ArtPickerModal.vue";
import PictureIlluminator from "@/illuminator/public/components/PictureIlluminator.vue";
import { canIlluminate } from "@/illuminator/public/lib/canIlluminate";
import { useToast } from "@/composables/useToast";
import { IconLibrary } from "@/lib/icons";
import { useCampaignStore } from "@/stores/campaign";

const campaign = useCampaignStore();
const toast = useToast();

const pickerOpen = ref(false);
const editing = ref<string | null>(null);
const result = ref<string | null>(null);
const refusal = ref<string | null>(null);

function open(url: string | null) {
  if (!url) return;
  if (!canIlluminate(url)) {
    refusal.value = "That picture is linked from another website, so it cannot be edited here. Upload it instead.";
    return;
  }
  refusal.value = null;
  editing.value = url;
}

function onUploaded(url: string | null) {
  open(url);
}

function onPicked(url: string) {
  pickerOpen.value = false;
  open(url);
}

function onDone(url: string) {
  editing.value = null;
  result.value = url;
  toast.success("Saved to your pictures.");
}

function startAnother() {
  result.value = null;
  refusal.value = null;
}
</script>

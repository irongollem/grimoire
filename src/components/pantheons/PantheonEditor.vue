<template>
  <div class="grid grid-cols-1 lg:grid-cols-[15rem_1fr] gap-5">
    <!-- Left: emblem + meta -->
    <div class="flex flex-col gap-4">
      <!-- Emblem image -->
      <div>
        <p class="text-eyebrow font-semibold text-muted-foreground mb-1.5">Emblem</p>
        <div
          class="relative aspect-square rounded-lg border border-border overflow-hidden bg-muted cursor-pointer group"
          @click="fileInput?.click()"
        >
          <FocalImage
            v-if="form.emblem_url"
            :src="form.emblem_url"
            alt="Pantheon emblem"
            format="square"
          />
          <div
            v-else
            class="w-full h-full flex flex-col items-center justify-center gap-2 text-muted-foreground"
          >
            <IconFire class="h-10 w-10" />
            <span class="text-body italic">Upload emblem</span>
          </div>
          <div
            class="absolute inset-0 bg-black/50 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
          >
            <span class="text-body text-white italic">{{
              form.emblem_url ? "Change" : "Upload"
            }}</span>
          </div>
          <div v-if="uploading" class="absolute inset-0 bg-black/60 flex items-center justify-center">
            <LoadingSpinner />
          </div>
          <AiImageBadge :src="form.emblem_url" />
        </div>
        <input ref="fileInput" type="file" accept="image/*" class="sr-only" @change="onFileSelected" />
        <AppButton
          v-if="form.emblem_url"
          variant="link"
          tone="danger"
          size="inline-xs"
          class="mt-1"
          @click.stop="form.emblem_url = ''"
        >
          Remove emblem
        </AppButton>
      </div>

      <!-- Visibility -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Visible to Players</label>
        <AudienceValueRevealControl
          :name="form.name"
          :audience="form.audience"
          :audience-members="form.audience_members"
          :book-entry="pantheon ? { type: 'pantheon', id: pantheon.id } : undefined"
          @change="(next) => Object.assign(form, next)"
        />
      </div>

      <!-- Tags -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Tags</label>
        <TagInput v-model="tags" />
      </div>
    </div>

    <!-- Right: name + description -->
    <div class="flex flex-col gap-4">
      <!-- Name -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Name</label>
        <input
          v-model="form.name"
          placeholder="Pantheon name…"
          required
          class="w-full bg-card border border-border rounded-md px-3 py-2 text-heading font-bold text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      <!-- Description -->
      <div class="flex-1 space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Description &amp; History</label>
        <RichTextEditor
          v-model="form.description"
          placeholder="Origins, major deities, holy wars, theological schisms…"
          size="md"
        />
      </div>

    </div>
  </div>

  <PaywallModal v-model="showPaywall" resource="pantheons" />
</template>

<script setup lang="ts">
import AiImageBadge from "@/components/common/ai/AiImageBadge.vue";
import { ref, watch } from "vue";
import { useRouter } from "vue-router";
import { IconFire } from '@/lib/icons';
import { useConfirm } from "@/composables/useConfirm";
import { useImageUpload } from "@/composables/useImageUpload";
import { useToast } from "@/composables/useToast";
import { isQuotaExceeded } from "@/lib/quotaError";
import { useCreatePantheon, useUpdatePantheon, useDeletePantheon } from "@/composables/deities/useDeities";
import type { Pantheon } from "@/types/deity.types";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import TagInput from "@/components/common/controls/TagInput.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import AudienceValueRevealControl from "@/components/common/reveal/AudienceValueRevealControl.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import type { Audience } from "@/types/audience.types";

const { pantheon, isNew } = defineProps<{ pantheon: Pantheon | null; isNew: boolean }>();

const router = useRouter();
const { confirm } = useConfirm();

const createPantheon = useCreatePantheon();
const updatePantheon = useUpdatePantheon();
const deletePantheon = useDeletePantheon();
const toast = useToast();
const showPaywall = ref(false);
const saving = ref(false);
const uploading = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const tags = ref<string[]>([]);

const form = ref({
  name: "",
  description: null as string | null,
  emblem_url: "" as string,
  audience: "nobody" as Audience,
  audience_members: [] as string[],
});

watch(
  () => pantheon,
  (p) => {
    if (!p) return;
    form.value.name = p.name;
    form.value.description = p.description;
    form.value.emblem_url = p.emblem_url ?? "";
    form.value.audience = p.audience;
    form.value.audience_members = [...p.audience_members];
    tags.value = [...p.tags];
  },
  { immediate: true },
);

async function handleSave() {
  if (!form.value.name.trim()) return;
  saving.value = true;
  try {
    const payload = {
      name: form.value.name.trim(),
      description: form.value.description,
      emblem_url: form.value.emblem_url || null,
      audience: form.value.audience,
      audience_members: form.value.audience_members,
      tags: tags.value,
    };
    if (isNew) {
      await createPantheon.mutateAsync(payload);
    } else if (pantheon) {
      await updatePantheon.mutateAsync({ id: pantheon.id, update: payload });
    }
    router.push("/pantheons");
  } catch (e: unknown) {
    if (isQuotaExceeded(e)) { showPaywall.value = true; return; }
    toast.error(toast.fromError(e));
  } finally {
    saving.value = false;
  }
}

async function handleDelete() {
  if (!pantheon) return;
  if (!(await confirm(`Delete "${pantheon.name}"? Deities assigned to this pantheon will be unlinked.`))) return;
  await deletePantheon.mutateAsync(pantheon.id);
  router.push("/pantheons");
}

const { upload: uploadEmblem } = useImageUpload("pantheon-emblems");

async function onFileSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  (e.target as HTMLInputElement).value = "";
  uploading.value = true;
  try {
    const url = await uploadEmblem(file);
    if (url) form.value.emblem_url = url;
  } finally {
    uploading.value = false;
  }
}

defineExpose({ handleSave, handleDelete, isSaving: saving });
</script>

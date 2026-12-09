<template>
  <div class="grid grid-cols-1 lg:grid-cols-[15rem_1fr] gap-5">
    <!-- Left: portrait + meta -->
    <div class="flex flex-col gap-4">
      <!-- Divine portrait / avatar -->
      <div>
        <p class="text-eyebrow font-semibold text-muted-foreground mb-1.5">Divine Form</p>
        <EntityImageBlock
          :model-value="form.portrait_url || null"
          :focal-point="form.portrait_focal_point"
          bucket="pantheon-emblems"
          show-focal-point
          ai-kind="deity"
          :ai-context="aiContext"
          :ai-target-id="deity?.id ?? null"
          @update:model-value="form.portrait_url = $event ?? ''"
          @update:focal-point="form.portrait_focal_point = $event"
        />
      </div>

      <!-- Holy symbol image -->
      <div>
        <p class="text-eyebrow font-semibold text-muted-foreground mb-1.5">Holy Symbol</p>
        <div
          class="relative aspect-square rounded-lg border border-border overflow-hidden bg-muted cursor-pointer group"
          @click="fileInput?.click()"
        >
          <img
            v-if="shownArt(form.symbol_image_url)"
            :src="shownArt(form.symbol_image_url) ?? undefined"
            alt="Holy symbol"
            class="w-full h-full object-contain p-2"
          />
          <div
            v-else
            class="w-full h-full flex flex-col items-center justify-center gap-2 text-muted-foreground"
          >
            <IconSun class="h-8 w-8" />
            <span class="text-caption italic">Upload symbol</span>
          </div>
          <div
            class="absolute inset-0 bg-black/50 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
          >
            <span class="text-caption text-white italic">{{
              form.symbol_image_url ? "Change" : "Upload"
            }}</span>
          </div>
          <div v-if="uploading" class="absolute inset-0 bg-black/60 flex items-center justify-center">
            <LoadingSpinner />
          </div>
          <AiImageBadge :src="form.symbol_image_url" />
        </div>
        <input ref="fileInput" type="file" accept="image/*" class="sr-only" @change="onFileSelected" />
        <AppButton
          v-if="form.symbol_image_url"
          variant="link"
          tone="danger"
          size="inline-xs"
          class="mt-1"
          @click.stop="form.symbol_image_url = ''"
        >
          Remove symbol image
        </AppButton>
      </div>

      <!-- Pantheon -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Pantheon</label>
        <EntityCombobox
          :model-value="form.pantheon_id ?? ''"
          :options="pantheonOptions"
          placeholder="Select pantheon…"
          @update:model-value="form.pantheon_id = $event || null"
        />
      </div>

      <!-- Alignment -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Alignment</label>
        <EntityCombobox
          v-model="alignmentStr"
          :options="DEITY_ALIGNMENT_OPTIONS"
          placeholder="Select alignment…"
        />
      </div>

      <!-- Symbol description -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Symbol Description</label>
        <AppInput
          v-model="form.symbol"
          tone="card"
          size="body"
          placeholder="Describe the holy symbol…"
        />
      </div>

      <!-- Visibility -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Visible to Players</label>
        <AudienceValueRevealControl
          :name="form.name"
          :audience="form.audience"
          :audience-members="form.audience_members"
          :book-entry="deity ? { type: 'deity', id: deity.id } : undefined"
          @change="(next) => Object.assign(form, next)"
        />
      </div>

      <!-- Tags -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Tags</label>
        <TagInput v-model="tags" />
      </div>
    </div>

    <!-- Right: name + fields -->
    <div class="flex flex-col gap-4">
      <!-- Name -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Name</label>
        <AppInput
          v-model="form.name"
          tone="card"
          size="heading"
          required
          placeholder="Deity name…"
        />
      </div>

      <!-- Titles / epithets -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Titles &amp; Epithets</label>
        <AppInput
          v-model="form.titles"
          tone="card"
          size="body"
          placeholder="e.g. The Morninglord, Lord of Dawn…"
        />
      </div>

      <!-- Alternate names -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Alternate Names</label>
        <TagInput v-model="alternateNames" placeholder="Add name…" />
        <p class="text-caption italic text-muted-foreground">Known by different names in different cultures or regions.</p>
      </div>

      <!-- Cleric domains -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Cleric Domains</label>
        <div class="flex flex-wrap gap-1.5">
          <AppButton
            v-for="domain in CLERIC_DOMAINS"
            :key="domain"
            variant="subtle"
            size="xs"
            :active="selectedDomains.includes(domain)"
            :label="domain"
            @click="toggleDomain(domain)"
          />
        </div>
      </div>

      <!-- Portfolio -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Portfolio</label>
        <AppInput
          v-model="form.portfolio"
          tone="card"
          size="body"
          placeholder="What does this deity govern? (war, harvest, death…)"
        />
      </div>

      <!-- Description / Lore -->
      <div class="space-y-1.5">
        <label class="text-eyebrow font-semibold text-muted-foreground">Lore &amp; Description</label>
        <RichTextEditor
          v-model="form.description"
          placeholder="Origin myth, appearance, worshippers, holy sites…"
          size="md"
        />
      </div>

    </div>
  </div>

  <PaywallModal v-model="showPaywall" resource="deities" />
</template>

<script setup lang="ts">
import AiImageBadge from "@/components/common/ai/AiImageBadge.vue";
import { ref, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { IconSun } from '@/lib/icons';
import { useConfirm } from "@/composables/useConfirm";
import { useImageUpload } from "@/composables/useImageUpload";
import { useToast } from "@/composables/useToast";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { isQuotaExceeded } from "@/lib/quotaError";
import { useCreateDeity, useUpdateDeity, useDeleteDeity, useAllPantheons } from "@/composables/deities/useDeities";
import { CLERIC_DOMAINS, DEITY_ALIGNMENTS, type Deity } from "@/types/deity.types";
import { markEdited, type AiProvenance } from "@/ai/provenance";
import { buildEntityContext } from "@/ai/utils";
import { deityImageContextParts } from "@/lib/deities/deityAi";
import { deepEqual } from "@/lib/utils";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import TagInput from "@/components/common/controls/TagInput.vue";
import RichTextEditor from "@/components/common/richtext/RichTextEditor.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import EntityImageBlock from "@/components/common/entity/EntityImageBlock.vue";
import AudienceValueRevealControl from "@/components/common/reveal/AudienceValueRevealControl.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import type { Audience } from "@/types/audience.types";

const { deity, isNew } = defineProps<{ deity: Deity | null; isNew: boolean }>();

const router = useRouter();
const { confirm } = useConfirm();

const { data: pantheons } = useAllPantheons();
const pantheonOptions = computed(() =>
  (pantheons.value ?? []).map((p) => ({ id: p.id, name: p.name })),
);

const DEITY_ALIGNMENT_OPTIONS = DEITY_ALIGNMENTS.map((a) => ({ id: a, name: a }));

const alignmentStr = computed({
  get: () => form.value.alignment ?? "",
  set: (v) => { form.value.alignment = v || null; },
});

const createDeity = useCreateDeity();
const updateDeity = useUpdateDeity();
const deleteDeity = useDeleteDeity();
const toast = useToast();
const showPaywall = ref(false);
const saving = ref(false);
const uploading = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const tags = ref<string[]>([]);
const alternateNames = ref<string[]>([]);
const selectedDomains = ref<string[]>([]);

const form = ref({
  name: "",
  titles: null as string | null,
  pantheon_id: null as string | null,
  alignment: null as string | null,
  symbol: null as string | null,
  symbol_image_url: "" as string,
  portrait_url: "" as string,
  portrait_focal_point: null as { x: number; y: number } | null,
  portfolio: null as string | null,
  description: null as string | null,
  audience: "nobody" as Audience,
  audience_members: [] as string[],
  ai_provenance: null as AiProvenance | null,
});

// Entity facts the portrait author works from, built from the live form so
// unsaved edits count and an existing deity can get a portrait.
const aiContext = computed(() =>
  buildEntityContext(
    deityImageContextParts({
      name: form.value.name,
      titles: form.value.titles,
      alignment: form.value.alignment,
      domains: selectedDomains.value,
      portfolio: form.value.portfolio,
      symbol: form.value.symbol,
    }),
  ),
);

watch(
  () => deity,
  (d) => {
    if (!d) return;
    form.value.name = d.name;
    form.value.titles = d.titles;
    form.value.pantheon_id = d.pantheon_id;
    form.value.alignment = d.alignment;
    form.value.symbol = d.symbol;
    form.value.symbol_image_url = d.symbol_image_url ?? "";
    form.value.portrait_url = d.portrait_url ?? "";
    form.value.portrait_focal_point = d.portrait_focal_point;
    form.value.portfolio = d.portfolio;
    form.value.description = d.description;
    form.value.audience = d.audience;
    form.value.audience_members = [...d.audience_members];
    form.value.ai_provenance = d.ai_provenance ?? null;
    tags.value = [...d.tags];
    alternateNames.value = [...d.alternate_names];
    selectedDomains.value = [...d.domains];
  },
  { immediate: true },
);

function toggleDomain(domain: string) {
  const idx = selectedDomains.value.indexOf(domain);
  if (idx === -1) {
    selectedDomains.value = [...selectedDomains.value, domain];
  } else {
    selectedDomains.value = selectedDomains.value.filter((d) => d !== domain);
  }
}

async function handleSave() {
  if (!form.value.name.trim()) return;
  saving.value = true;
  try {
    // Material edit detection (#606): portrait, symbol art, tags and player
    // visibility are excluded per the "moves/tags/image/visibility" carve-outs.
    const contentChanged = !!deity && (
      form.value.name.trim() !== deity.name ||
      (form.value.titles || null) !== deity.titles ||
      form.value.alignment !== deity.alignment ||
      (form.value.symbol || null) !== deity.symbol ||
      (form.value.portfolio || null) !== deity.portfolio ||
      !deepEqual(selectedDomains.value, deity.domains) ||
      !deepEqual(alternateNames.value, deity.alternate_names) ||
      !deepEqual(form.value.description, deity.description)
    );
    if (contentChanged) form.value.ai_provenance = markEdited(form.value.ai_provenance);

    const payload = {
      name: form.value.name.trim(),
      titles: form.value.titles || null,
      alternate_names: alternateNames.value,
      pantheon_id: form.value.pantheon_id,
      alignment: form.value.alignment,
      symbol: form.value.symbol || null,
      symbol_image_url: form.value.symbol_image_url || null,
      portrait_url: form.value.portrait_url || null,
      portrait_focal_point: form.value.portrait_focal_point,
      domains: selectedDomains.value,
      portfolio: form.value.portfolio || null,
      description: form.value.description,
      audience: form.value.audience,
      audience_members: form.value.audience_members,
      tags: tags.value,
      ai_provenance: form.value.ai_provenance,
    };
    if (isNew) {
      await createDeity.mutateAsync(payload);
    } else if (deity) {
      await updateDeity.mutateAsync({ id: deity.id, update: payload });
    }
    router.push("/deities");
  } catch (e: unknown) {
    if (isQuotaExceeded(e)) { showPaywall.value = true; return; }
    toast.error(toast.fromError(e));
  } finally {
    saving.value = false;
  }
}

async function handleDelete() {
  if (!deity) return;
  if (!(await confirm(`Delete "${deity.name}"? This cannot be undone.`))) return;
  await deleteDeity.mutateAsync(deity.id);
  router.push("/deities");
}

const { upload: uploadSymbol } = useImageUpload("pantheon-emblems");
// Hide AI art (#1178): an AI symbol previews as no symbol; the stored URL, Change and Remove are untouched.
const { shownArt } = useHideAiArt();

async function onFileSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  (e.target as HTMLInputElement).value = "";
  uploading.value = true;
  try {
    const url = await uploadSymbol(file);
    if (url) form.value.symbol_image_url = url;
  } finally {
    uploading.value = false;
  }
}

defineExpose({ handleSave, handleDelete, isSaving: saving });
</script>

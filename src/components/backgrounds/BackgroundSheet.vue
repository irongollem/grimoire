<template>
  <div class="flex flex-col gap-5 max-w-2xl">
    <!-- Action bar. A library background belongs to its book: it is read, never edited or deleted. -->
    <div v-if="!isLibrary" class="flex items-center justify-end gap-2">
      <AppButton
        variant="destructive"
        size="md"
        :icon="IconDelete"
        label="Delete"
        @click="handleDelete"
      />
      <AppButton
        variant="primary"
        size="md"
        :icon="IconEdit"
        label="Edit"
        @click="router.push({ query: { ...route.query, edit: 'true' } })"
      />
    </div>

    <!-- Identity card -->
    <div class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="p-4 flex gap-4">
        <SheetThumb
          :src="background.image_url"
          :alt="background.name"
          :focal-point="background.focal_point ?? null"
          :placeholder="placeholderUrl('background')"
        />
        <div class="flex-1 flex flex-col gap-2">
          <h1 class="text-heading-lg font-bold text-foreground leading-tight">{{ background.name }}</h1>
          <div class="flex flex-wrap gap-1.5">
            <SourceBadge :source="backgroundSourceKey(background)" :title="background.source_title" />
            <PortraitOnRequest v-if="lowArt" :src="background.image_url" :alt="background.name" />
          </div>
        </div>
      </div>
    </div>

    <!-- Proficiencies card -->
    <div
      v-if="background.skill_proficiencies.length || background.tool_proficiencies.length || background.languages.length"
      class="rounded-lg border border-border bg-card overflow-hidden"
    >
      <div class="px-3 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Proficiencies</span>
      </div>
      <div class="p-4 flex flex-col gap-3">
        <div v-if="background.skill_proficiencies.length">
          <span class="text-eyebrow text-muted-foreground block mb-1.5">Skills</span>
          <div class="flex flex-wrap gap-1">
            <span
              v-for="s in background.skill_proficiencies"
              :key="s"
              class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
            >{{ s }}</span>
          </div>
        </div>
        <div v-if="background.tool_proficiencies.length">
          <span class="text-eyebrow text-muted-foreground block mb-1.5">Tools</span>
          <div class="flex flex-wrap gap-1">
            <span
              v-for="t in background.tool_proficiencies"
              :key="t"
              class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
            >{{ t }}</span>
          </div>
        </div>
        <div v-if="background.languages.length">
          <span class="text-eyebrow text-muted-foreground block mb-1.5">Languages</span>
          <div class="flex flex-wrap gap-1">
            <span
              v-for="l in background.languages"
              :key="l"
              class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
            >{{ l }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Ability score trio card (2024 PHB) -->
    <div v-if="background.asi_ability_trio" class="rounded-lg border border-primary/30 bg-primary/5 overflow-hidden">
      <div class="px-3 py-2 border-b border-primary/20 bg-primary/10 flex items-center gap-2">
        <span class="text-label-lg font-semibold text-primary">Ability Score Increase</span>
        <span class="text-eyebrow text-primary/60">2024 PHB</span>
      </div>
      <div class="p-4 flex flex-col gap-2">
        <div class="flex flex-wrap gap-1.5">
          <span
            v-for="key in background.asi_ability_trio"
            :key="key"
            class="text-label bg-primary/10 border border-primary/20 text-primary rounded px-2 py-0.5 capitalize"
          >{{ key }}</span>
        </div>
        <p class="text-caption text-muted-foreground italic">
          A character with this background chooses +2 to one of these and +1 to another, or +1 to all three.
        </p>
      </div>
    </div>

    <!-- Origin feat card (2024 PHB): the feat row the background points at -->
    <BackgroundOriginFeatBadge v-if="background.origin_feat || background.origin_feat_unresolved" :origin-feat="background.origin_feat" :unresolved="background.origin_feat_unresolved" />

    <!-- Tags card -->
    <div v-if="background.tags.length" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-3 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Tags</span>
      </div>
      <div class="p-4 flex flex-wrap gap-1">
        <span
          v-for="tag in background.tags"
          :key="tag"
          class="text-label bg-muted/40 text-muted-foreground rounded px-2 py-0.5"
        >{{ tag }}</span>
      </div>
    </div>

    <!-- Description card -->
    <div v-if="hasDescription" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-3 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Description</span>
      </div>
      <div class="p-4">
        <RichTextViewer :content="background.description" />
      </div>
    </div>

    <!-- Equipment card -->
    <div v-if="hasEquipment" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-3 py-2 border-b border-border bg-muted/20 flex items-center justify-between">
        <span class="text-label-lg font-semibold text-muted-foreground">Starting Equipment</span>
        <span v-if="grantDone" class="text-label text-ink-success">Added!</span>
      </div>
      <div class="p-4 flex flex-col gap-3">
        <RichTextViewer v-if="background.equipment" :content="background.equipment" />
        <div v-for="(choice, i) of choices" :key="i" class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-eyebrow text-muted-foreground">{{ choices.length > 1 ? (i === 0 ? 'Choice A' : 'Choice B') : 'Items and coins' }}</span>
            <AppButton
              v-if="campaign.activeCampaignId && choice.items.length && openChoice === null"
              variant="link"
              size="inline-xs"
              :icon="IconAddItem"
              label="Grant items"
              @click="openLootbox(i, choice.items)"
            />
          </div>
          <p v-if="choice.coins.length" class="text-body">{{ choice.coins.join(", ") }}</p>
          <LibraryGearList v-if="openChoice !== i" :items="choice.items" />
          <div v-else class="flex flex-col gap-3 border-t border-border pt-3">
            <label class="flex flex-col gap-1">
              <span class="text-eyebrow text-muted-foreground">Grant items to</span>
              <EntityCombobox
                v-model="selectedMemberId"
                :options="memberOptions"
                placeholder="Party stash (unassigned)"
              />
            </label>
            <LibraryGearList v-model:items="lootboxItems" editable />
            <p v-if="choice.coins.length" class="text-caption text-muted-foreground">Coins are granted at character creation only.</p>
            <div class="flex justify-end gap-2">
              <AppButton
                variant="subtle"
                size="sm"
                fill="muted"
                label="Cancel"
                :disabled="granting"
                @click="openChoice = null"
              />
              <AppButton
                variant="primary"
                size="sm"
                :disabled="granting || lootboxItems.length === 0 || !campaign.activeCampaignId"
                label="Add to inventory"
                :loading="granting"
                @click="grantEquipment"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Background feature card -->
    <div v-if="feature" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-3 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Feature</span>
      </div>
      <div class="p-4 flex flex-col gap-2">
        <p class="text-heading-sm font-bold text-foreground">{{ feature.name }}</p>
        <RichTextViewer v-if="feature.description" :content="feature.description" />
      </div>
    </div>

    <!-- Suggested characteristics card -->
    <div v-if="hasSuggestedCharacteristics" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-3 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Suggested Characteristics</span>
      </div>
      <div class="p-4">
        <RichTextViewer :content="background.suggested_characteristics" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import SheetThumb from "@/components/common/entity/SheetThumb.vue";
import { ref, computed, watch } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { useRoute, useRouter } from "vue-router";
import { IconAddItem, IconDelete, IconEdit } from '@/lib/icons';
import { useConfirm } from "@/composables/useConfirm";
import SourceBadge from "@/components/common/entity/SourceBadge.vue";
import { backgroundSourceKey, isLibraryBackground, useBackgroundFeatures, useDeleteBackground } from "@/composables/rules/useBackgrounds";
import { useParty } from "@/composables/party/useParty";
import { PARTY_INVENTORY_QUERY_KEY } from "@/composables/items/usePartyInventory";
import { grantEquipmentItems } from "@/composables/party/useCharacterEquipmentSeeding";
import { useToast } from "@/composables/useToast";
import { useCampaignStore } from "@/stores/campaign";
import type { Background, GearGrant } from "@/types/background.types";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import { useLowArt } from "@/composables/useLowArt";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import LibraryGearList from "@/components/items/LibraryGearList.vue";
import BackgroundOriginFeatBadge from "@/components/backgrounds/BackgroundOriginFeatBadge.vue";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

const props = defineProps<{ background: Background }>();
const { featureOf } = useBackgroundFeatures(() => [props.background]);
const feature = computed(() => featureOf(props.background));
const { lowArt } = useLowArt();
const route = useRoute();
const router = useRouter();
const { confirm } = useConfirm();
const deleteMut = useDeleteBackground();
const campaign = useCampaignStore();
const { data: party } = useParty();
const queryClient = useQueryClient();
const toast = useToast();

// ── Content helpers ──────────────────────────────────────────────────────────

function hasContent(field: string | null | undefined): boolean {
  if (!field) return false;
  try {
    const doc = JSON.parse(field);
    const texts: string[] = [];
    function walk(n: { text?: string; content?: unknown[] }) {
      if (n.text) texts.push(n.text);
      (n.content as typeof n[] | undefined)?.forEach(walk);
    }
    walk(doc);
    return texts.join("").trim().length > 0;
  } catch {
    return String(field).trim().length > 0;
  }
}

const isLibrary = computed(() => isLibraryBackground(props.background));
const hasDescription = computed(() => hasContent(props.background.description));
const choices = computed(() => {
  const grants = props.background.equipment_grants;
  return grants ? (grants.b ? [grants.a, grants.b] : [grants.a]) : [];
});
const hasEquipment = computed(() => choices.value.length > 0 || hasContent(props.background.equipment));
const hasSuggestedCharacteristics = computed(() => hasContent(props.background.suggested_characteristics));

// ── Delete ───────────────────────────────────────────────────────────────────

async function handleDelete() {
  const ok = await confirm(`Delete "${props.background.name}"? This cannot be undone.`, {
    title: "Delete Background",
    confirmLabel: "Delete",
    danger: true,
  });
  if (!ok) return;
  router.push("/codex/backgrounds");
  await deleteMut.mutateAsync(props.background);
}

// ── Lootbox ──────────────────────────────────────────────────────────────────

const memberOptions = computed(() => [
  { id: "", name: "Party stash (unassigned)" },
  ...(party.value ?? []).map((m) => ({ id: m.id, name: m.name })),
]);

const openChoice = ref<number | null>(null);
const selectedMemberId = ref("");
const lootboxItems = ref<GearGrant[]>([]);
const granting = ref(false);
const grantDone = ref(false);
watch([() => props.background.id, () => campaign.activeCampaignId], () => {
  openChoice.value = null;
  grantDone.value = false;
});

function openLootbox(index: number, items: GearGrant[]) {
  lootboxItems.value = items.map((item) => ({ ...item }));
  selectedMemberId.value = "";
  grantDone.value = false;
  openChoice.value = index;
}

async function grantEquipment() {
  const campaignId = campaign.activeCampaignId;
  if (!campaignId || granting.value || !lootboxItems.value.length) return;
  granting.value = true;
  try {
    await grantEquipmentItems(lootboxItems.value, selectedMemberId.value || null, campaignId);
    void queryClient.invalidateQueries({ queryKey: [PARTY_INVENTORY_QUERY_KEY] });
    openChoice.value = null;
    grantDone.value = true;
    setTimeout(() => { grantDone.value = false; }, 3000);
  } catch {
    toast.error("The equipment couldn't be added. Try again.");
  } finally {
    granting.value = false;
  }
}
</script>

<template>
  <div class="rounded-lg border border-border bg-card overflow-hidden">
    <div class="px-4 py-2.5 border-b border-border flex items-center justify-between">
      <p class="text-label-lg font-semibold text-muted-foreground">Infusions</p>
      <span class="text-label text-muted-foreground">
        {{ activeCount }} / {{ slotsMax }} active
      </span>
    </div>

    <!-- Unified known infusions list — active ones highlighted, inactive show Apply -->
    <div class="divide-y divide-border">
      <div v-for="inf in knownInfusions" :key="inf.id" class="px-4 py-2.5">

        <!-- Row: name + item name + badges + actions -->
        <div class="flex items-center gap-2">
          <button
            class="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
            @click="toggleExpanded(`infusion-${inf.id}`)"
          >
            <span
              class="text-body flex-1 min-w-0 truncate"
              :class="isActive(inf.id) ? 'text-primary' : 'text-foreground'"
            >{{ inf.name }}</span>
            <span
              v-if="activeItemName(inf.id)"
              class="text-caption text-muted-foreground italic shrink-0"
            >{{ activeItemName(inf.id) }}</span>
            <span
              v-if="inf.min_level > 2"
              class="text-label rounded px-1.5 py-0.5 shrink-0 bg-muted/50 text-muted-foreground border border-border"
            >Lv {{ inf.min_level }}+</span>
            <span
              v-if="isActive(inf.id)"
              class="text-label rounded px-1.5 py-0.5 shrink-0 bg-primary/10 text-primary border border-primary/20"
            >Active</span>
            <IconChevronDown
              class="h-3 w-3 text-muted-foreground/60 transition-transform shrink-0"
              :class="expanded.has(`infusion-${inf.id}`) ? 'rotate-180' : ''"
            />
          </button>
          <AppButton
            v-if="isActive(inf.id)"
            variant="ghost"
            tone="danger"
            size="inline"
            class="shrink-0"
            @click="emit('remove', inf.id)"
          >Remove</AppButton>
          <AppButton
            v-else-if="!isActive(inf.id) && activeCount < slotsMax"
            variant="link"
            size="inline"
            class="shrink-0"
            @click="openApplyForm(inf.id)"
          >Apply</AppButton>
        </div>

        <!-- Inline apply form (opens per-row) -->
        <div v-if="pendingApplyId === inf.id" class="mt-2 space-y-2">
          <AppSelect v-model="pendingItemId" tone="muted" size="body" block weight="normal">
            <option value="">No specific item</option>
            <option v-for="item in inventoryItems" :key="item.id" :value="item.id">
              {{ item.name }}
            </option>
          </AppSelect>
          <div class="flex gap-2">
            <AppButton variant="primary" size="xs" @click="confirmApply">Confirm</AppButton>
            <AppButton variant="subtle" size="xs" @click="cancelApplyForm">Cancel</AppButton>
          </div>
        </div>

        <!-- Description: the infusion row's own text (Grimoire Classes book, or the DM's homebrew row) -->
        <div v-if="expanded.has(`infusion-${inf.id}`)" class="mt-2">
          <div
            v-if="inf.description"
            class="rounded-md bg-muted/30 border border-border/60 px-3 py-2 text-body text-muted-foreground leading-relaxed"
          >
            <RichTextViewer :content="inf.description" />
          </div>
        </div>
      </div>
    </div>

    <!-- Learn new infusion -->
    <div v-if="availableToLearn.length > 0" class="px-4 py-2.5 border-t border-border">
      <div v-if="!showLearnForm" class="flex justify-start">
        <AppButton variant="ghost" size="inline" @click="showLearnForm = true">+ Learn Infusion</AppButton>
      </div>
      <div v-else class="space-y-2">
        <AppSelect v-model="pendingLearnId" tone="muted" size="body" block weight="normal">
          <option value="" disabled>Select infusion to learn…</option>
          <option v-for="inf in availableToLearn" :key="inf.id" :value="inf.id">
            {{ inf.name }}{{ inf.min_level > 2 ? ` (Lv ${inf.min_level}+)` : '' }}
          </option>
        </AppSelect>
        <div class="flex gap-2">
          <AppButton variant="primary" size="xs" :disabled="!pendingLearnId" @click="confirmLearn">Learn</AppButton>
          <AppButton variant="subtle" size="xs" @click="showLearnForm = false; pendingLearnId = ''">Cancel</AppButton>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { IconChevronDown } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import type { ArtificerInfusionView } from "@/composables/party/useArtificerState";

interface InventoryItem {
  id: string;
  name: string;
}

interface ActiveInfusion {
  feature_id: string;
  inv_item_id: string | null;
}

const {
  knownInfusions,
  availableToLearn,
  activeInfusions,
  slotsMax,
  inventoryItems,
} = defineProps<{
  knownInfusions: ArtificerInfusionView[];
  availableToLearn: ArtificerInfusionView[];
  activeInfusions: ActiveInfusion[];
  slotsMax: number;
  inventoryItems: InventoryItem[];
}>();

const emit = defineEmits<{
  remove: [featureId: string];
  apply: [featureId: string, invItemId: string | null];
  learn: [featureId: string];
}>();

const activeCount = computed(() => activeInfusions.length);

function isActive(id: string): boolean {
  return activeInfusions.some(a => a.feature_id === id);
}

function activeItemName(id: string): string {
  const entry = activeInfusions.find(a => a.feature_id === id);
  if (!entry?.inv_item_id) return "";
  return inventoryItems.find(i => i.id === entry.inv_item_id)?.name ?? "";
}

const expanded = ref(new Set<string>());
function toggleExpanded(name: string) {
  if (expanded.value.has(name)) expanded.value.delete(name);
  else expanded.value.add(name);
  expanded.value = new Set(expanded.value);
}

const pendingApplyId = ref("");
const pendingItemId = ref<string>("");

function openApplyForm(id: string) {
  pendingApplyId.value = id;
  pendingItemId.value = "";
}

function cancelApplyForm() {
  pendingApplyId.value = "";
  pendingItemId.value = "";
}

function confirmApply() {
  if (!pendingApplyId.value) return;
  emit("apply", pendingApplyId.value, pendingItemId.value || null);
  cancelApplyForm();
}

const showLearnForm = ref(false);
const pendingLearnId = ref("");

function confirmLearn() {
  if (!pendingLearnId.value) return;
  emit("learn", pendingLearnId.value);
  showLearnForm.value = false;
  pendingLearnId.value = "";
}
</script>

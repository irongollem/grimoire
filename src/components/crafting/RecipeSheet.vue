<template>
  <div class="flex flex-col gap-5 max-w-2xl">
    <!-- Action bar -->
    <div class="flex items-center justify-end gap-2">
      <!--
        Was a read-only "Shared with players" pill further down — it stated the
        answer without letting the DM change it.
      -->
      <AudienceValueRevealControl
        :name="recipe.name"
        :audience="recipe.audience"
        :audience-members="recipe.audience_members"
        @change="reveal"
      />
      <AppButton variant="destructive" size="md" :icon="IconDelete" label="Delete" @click="handleDelete" />
      <AppButton
        variant="primary"
        size="md"
        :icon="IconEdit"
        label="Edit"
        @click="router.push({ query: { ...route.query, edit: 'true' } })"
      />
    </div>

    <!-- The recipe's own picture, else the art of what it makes. Omitted when neither exists. -->
    <div v-if="art && !lowArt" class="relative h-48 overflow-hidden rounded-lg border border-border bg-muted">
      <FocalImage
        :src="art.url"
        :alt="recipe.name"
        format="landscape"
        :focal-point="art.focalPoint"
        ai-badge="right"
        record
      />
    </div>
    <!-- Low art: the banner is gone; the picture waits behind a button (frame 04). -->
    <div v-else-if="art" class="flex">
      <PortraitOnRequest :src="art.url" :alt="recipe.name" />
    </div>

    <!-- Core stats row -->
    <div class="rounded-lg border border-border bg-card p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
      <!-- Discipline -->
      <div class="flex flex-col gap-1">
        <span class="text-label font-semibold text-muted-foreground">DISCIPLINE</span>
        <div class="flex items-center gap-1.5">
          <component :is="discipline.icon" class="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span class="text-body text-foreground">{{ discipline.label }}</span>
        </div>
      </div>

      <!-- DC -->
      <div class="flex flex-col gap-1">
        <span class="text-label font-semibold text-muted-foreground">CRAFTING DC</span>
        <span class="text-heading font-bold text-foreground">{{ recipe.dc }}</span>
      </div>

      <!-- Time -->
      <div class="flex flex-col gap-1">
        <span class="text-label font-semibold text-muted-foreground">TIME</span>
        <span class="text-body text-foreground">{{ craftingTimeText(recipe.crafting_time, recipe.crafting_time_unit) }}</span>
      </div>

      <!-- Requirements -->
      <div class="flex flex-col gap-1">
        <span class="text-label font-semibold text-muted-foreground">REQUIRES</span>
        <div class="flex flex-wrap gap-1">
          <span v-if="recipe.requires_proficiency" class="text-label px-1.5 py-0.5 rounded bg-destructive/10 text-destructive border border-destructive/20">Proficiency</span>
          <span v-if="recipe.requires_tools" class="text-label px-1.5 py-0.5 rounded bg-destructive/10 text-destructive border border-destructive/20">Tools</span>
          <span v-if="!recipe.requires_proficiency && !recipe.requires_tools" class="text-caption text-muted-foreground italic">None</span>
        </div>
      </div>
    </div>

    <p v-if="recipe.discoverable" class="-mt-2">
      <span class="text-label px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">Discoverable</span>
    </p>

    <!-- Description -->
    <div v-if="recipe.description" class="rounded-lg border border-border bg-card p-4">
      <span class="text-label font-semibold text-muted-foreground block mb-2">DESCRIPTION</span>
      <RichTextViewer :content="recipe.description" />
    </div>

    <!-- Outputs -->
    <div class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-4 py-2.5 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">OUTPUTS</span>
      </div>
      <div class="p-4">
        <div v-if="outputs?.length" class="space-y-1.5">
          <div v-for="out in outputs" :key="out.id" class="flex items-center justify-between gap-2">
            <span class="text-body text-foreground">{{ itemById(inventoryItemRef(out))?.name ?? "Unknown item" }}</span>
            <span class="text-label-lg text-muted-foreground shrink-0">× {{ out.quantity }}</span>
          </div>
        </div>
        <p v-else class="text-body text-muted-foreground italic">No outputs defined.</p>
      </div>
    </div>

    <!-- Ingredients -->
    <div class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-4 py-2.5 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">INGREDIENTS</span>
      </div>
      <div class="p-4">
        <div v-if="ingredients?.length" class="space-y-1.5">
          <div v-for="(ing, idx) in ingredients" :key="ing.id" class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span v-if="idx === 0" class="text-label text-primary shrink-0">PRIMARY</span>
              <span class="text-body text-foreground truncate">
                <template v-if="inventoryItemRef(ing)">{{ itemById(inventoryItemRef(ing))?.name ?? "Unknown item" }}</template>
                <span v-else class="italic text-muted-foreground">
                  any <template v-if="ing.tags?.length === 1">"{{ ing.tags[0] }}"</template>
                  <template v-else-if="ing.tags">{{ ing.tags.join(" + ") }}</template>
                </span>
              </span>
            </div>
            <span class="text-label-lg text-muted-foreground shrink-0">× {{ ing.quantity }}</span>
          </div>
        </div>
        <p v-else class="text-body text-muted-foreground italic">No ingredients required.</p>
      </div>
    </div>

    <!-- Modifiers -->
    <div v-if="modifiers?.length" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-4 py-2.5 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">CONDITIONAL MODIFIERS</span>
      </div>
      <div class="p-4 space-y-1.5">
        <div v-for="mod in modifiers" :key="mod.id" class="flex items-center justify-between gap-2">
          <span class="text-body text-foreground">{{ mod.description }}</span>
          <span class="text-label-lg font-bold text-ink-success  shrink-0">+{{ mod.bonus }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconDelete, IconEdit } from '@/lib/icons';
import { useRoute, useRouter } from "vue-router";
import { useConfirm } from "@/composables/useConfirm";
import { useDeleteRecipe, useRecipeIngredients, useRecipeOutputs, useRecipeModifiers, useUpdateRecipe } from "@/composables/crafting/useCrafting";
import AudienceValueRevealControl from "@/components/common/reveal/AudienceValueRevealControl.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { inventoryItemRef } from "@/lib/itemRef";
import { getDiscipline } from "@/lib/crafting/disciplines";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import { useLowArt } from "@/composables/useLowArt";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { resolveRecipeArt } from "@/lib/crafting/recipeArt";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import { craftingTimeText } from "@/lib/crafting/craftingTime";
import type { AudienceValue } from "@/types/audience.types";
import type { CraftingRecipe } from "@/types/crafting.types";

const props = defineProps<{ recipe: CraftingRecipe }>();
const { lowArt } = useLowArt();

const route = useRoute();
const router = useRouter();
const { confirm } = useConfirm();
const deleteMut = useDeleteRecipe();
const { mutate: updateRecipe } = useUpdateRecipe();

function reveal(next: AudienceValue) {
  updateRecipe({ id: props.recipe.id, update: next });
}

const discipline = computed(() => getDiscipline(props.recipe.discipline));

const { data: outputs } = useRecipeOutputs(computed(() => props.recipe.id));
const { data: ingredients } = useRecipeIngredients(computed(() => props.recipe.id));
const { data: modifiers } = useRecipeModifiers(computed(() => props.recipe.id));

// Stored recipe references resolve whatever the table's edition or books are now (#961).
const { find: findStoredItem } = useStoredItemRefs(
  () => [...(outputs.value ?? []), ...(ingredients.value ?? [])].map(inventoryItemRef),
);

const art = computed(() => resolveRecipeArt(props.recipe, outputs.value ?? [], findStoredItem));

function itemById(id: string | null) {
  return id ? findStoredItem(id) : undefined;
}

async function handleDelete() {
  const ok = await confirm(`Delete "${props.recipe.name}"? This cannot be undone.`, {
    title: "Delete Recipe",
    confirmLabel: "Delete",
  });
  if (!ok) return;
  await deleteMut.mutateAsync(props.recipe);
  router.push("/crafting");
}
</script>

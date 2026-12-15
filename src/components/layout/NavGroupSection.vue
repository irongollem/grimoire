<!-- One group of the full sidebar: a header that folds it, and whatever the sidebar draws under it. -->
<template>
  <div>
    <AppButton
      variant="ghost"
      size="inline"
      block
      class="justify-start gap-1.5 px-2 pt-2 pb-0.5 text-label-lg font-bold text-muted-foreground pointer-coarse:min-h-11"
      :class="{ 'text-primary': folded && holdsPage }"
      :icon="folded ? IconChevronRight : IconChevronDown"
      :aria-expanded="!folded"
      :data-testid="`nav-group-${id}`"
      @click="emit('toggle')"
    >
      <span>{{ label }}</span>
      <template v-if="folded">
        <!-- The page being looked at is folded away: the header says it is in here. -->
        <span v-if="holdsPage" class="size-1.5 rounded-full bg-primary" data-testid="nav-group-current">
          <span class="sr-only">current page inside</span>
        </span>
        <span class="ml-auto font-normal" data-testid="nav-group-count">{{ count }}</span>
      </template>
    </AppButton>
    <slot v-if="!folded" />
  </div>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconChevronDown, IconChevronRight } from "@/lib/icons";
import type { NavGroupId } from "@/lib/nav";

const { id, label, folded, count, holdsPage = false } = defineProps<{
  id: NavGroupId;
  label: string;
  folded: boolean;
  count: number;
  holdsPage?: boolean;
}>();

const emit = defineEmits<{ toggle: [] }>();
</script>

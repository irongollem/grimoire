<template>
  <article class="flex flex-col gap-3">
    <header class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <p class="text-eyebrow text-muted-foreground">{{ kindLine }}</p>
        <h2 class="text-heading-sm font-bold text-foreground">{{ title }}</h2>
      </div>
      <AppButton variant="ghost" size="sm" class="pointer-coarse:min-h-11" label="Back" :icon="IconChevronLeft" @click="emit('back')" />
    </header>

    <ListSkeleton v-if="loading" variant="text" :count="3" :columns="1" />
    <p v-else-if="missing" class="py-8 text-center text-body italic text-muted-foreground">{{ missing }}</p>
    <template v-else>
      <slot />
      <AppButton v-if="to" :variant="primary ? 'primary' : 'subtle'" size="sm" label="Open page" :to="to" class="self-start" @click="emit('navigate')" />
    </template>
  </article>
</template>

<script setup lang="ts">
/** The frame every Look up reading shares (#1437): what it is, the way back, and the way to its page. */
import AppButton from "@/components/common/controls/AppButton.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import { IconChevronLeft } from "@/lib/icons";

const { loading = false, missing = null, primary = false } = defineProps<{
  kindLine: string;
  title: string;
  /** Null for what has no page. */
  to: string | null;
  loading?: boolean;
  /** Set when there is nothing to read: the sentence saying so. */
  missing?: string | null;
  /** The page is the only way to read it, so the button leads. */
  primary?: boolean;
}>();

const emit = defineEmits<{ back: []; navigate: [] }>();
</script>

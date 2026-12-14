<template>
  <AppButton
    variant="link"
    size="inline"
    :class="cn('min-w-0 max-w-full text-left underline decoration-dotted underline-offset-2', props.class)"
    data-testid="lookup-name"
    @click.stop="show"
  >
    <span class="truncate"><slot /></span>
  </AppButton>
</template>

<script setup lang="ts">
/**
 * A name that reads in the side dock's Look up tab instead of leaving the page (#1437): a fight must survive
 * looking something up. The click stops here, so a row or card around the name is not selected by it.
 */
import type { HTMLAttributes } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { LookupSubject } from "@/lib/search/lookupSubject";
import { cn } from "@/lib/utils";
import { useLookupUiStore } from "@/stores/ui/lookup";

const props = defineProps<{ subject: LookupSubject; class?: HTMLAttributes["class"] }>();
const emit = defineEmits<{ shown: [] }>();

// The store is read on the click, so a surface that only draws the name needs none.
function show() {
  useLookupUiStore().show(props.subject);
  emit("shown");
}
</script>

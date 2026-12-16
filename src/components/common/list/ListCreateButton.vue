<template>
  <!-- Where the DM bottom bar shows, its gold "+" creates what this page does
       (through the registration below), so the header copy steps aside. -->
  <ListActionButton
    variant="primary"
    :icon="IconAdd"
    :label="label"
    :mobile-label="mobileLabel"
    :to="to"
    :disabled="disabled"
    :class="barNavMounted ? 'barnav:hidden' : ''"
    @click="to ? undefined : emit('click')"
  />
</template>

<script setup lang="ts">
/**
 * A list page's "New …" button, and the same action lent to the DM bottom bar
 * (see `useBarCreate`). Without `quick`, the bar's "+" and the More sheet's
 * "New …" run it. With `quick`, they open the quick-create sheet instead and
 * this action is the sheet's "Full form". Use it for the page's one create
 * action; other primary actions stay `ListActionButton`.
 */
import { useRouter } from "vue-router";
import { IconAdd } from "@/lib/icons";
import { barNavMounted, useBarCreate } from "@/composables/useBarCreate";
import type { QuickCreateType } from "@/quickCreate/public/useQuickCreate";
import ListActionButton from "./ListActionButton.vue";

const { label, mobileLabel, to, disabled = false, quick = undefined } = defineProps<{
  label: string;
  mobileLabel?: string;
  /** Route to open; otherwise the `click` handler is the create. */
  to?: string;
  disabled?: boolean;
  /** The quick-create type this page makes, if the sheet covers it. */
  quick?: QuickCreateType;
}>();
const emit = defineEmits<{ click: [] }>();

const router = useRouter();

function run(): void {
  if (to) router.push(to);
  else emit("click");
}

useBarCreate(() => (disabled ? null : { label, run, quick }));
</script>

<!--
  The DM's account button and its menu: a named row in the full sidebar, an avatar with a flyout on the rail.
  The bug report dialog lives here, outside both menus, so closing a menu cannot take it down.
-->
<template>
  <RailFlyout v-if="rail" label="Account menu" panel-class="w-60">
    <template #trigger="{ open, toggle }">
      <RailTip :text="shownName" :disabled="open">
        <AppButton
          variant="ghost"
          size="icon-sm"
          shape="pill"
          class="size-9"
          :class="{ 'bg-secondary/60': open }"
          data-tour="account-menu"
          :aria-label="`Account menu for ${shownName}`"
          :aria-expanded="open"
          @pointerenter="loadAccountMenuPanel"
          @focus="loadAccountMenuPanel"
          @click="toggle"
        >
          <span class="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-label-lg font-semibold text-foreground">
            {{ userInitial }}
          </span>
        </AppButton>
      </RailTip>
    </template>
    <template #default="{ close }">
      <AccountMenuPanelLazy
        edit-sidebar
        @close="close"
        @report-bug="bugReportOpen = true"
        @edit-sidebar="emit('edit-sidebar')"
      />
    </template>
  </RailFlyout>

  <div v-else ref="root" class="min-w-0 flex-1">
    <!-- Opens above the account row, and spans it: the row is the positioned parent. -->
    <Transition
      enter-active-class="transition-all duration-150"
      leave-active-class="transition-all duration-100"
      enter-from-class="opacity-0 translate-y-1"
      leave-to-class="opacity-0 translate-y-1"
    >
      <div
        v-if="menuOpen"
        data-slip
        class="absolute bottom-full left-3 right-3 mb-1 overflow-hidden rounded-xl border border-border bg-popover shadow-lg"
      >
        <AccountMenuPanelLazy @close="menuOpen = false" @report-bug="bugReportOpen = true" />
      </div>
    </Transition>

    <!-- Not `active`: that variant paints the row gold, and this only needs to look pressed while the menu is open. -->
    <AppButton
      variant="ghost"
      size="inline"
      block
      data-tour="account-menu"
      :class="cn('justify-start gap-2 px-1 py-1 rounded-md hover:bg-secondary/60', menuOpen && 'bg-secondary/60')"
      :aria-label="`Account menu for ${shownName}`"
      :aria-expanded="menuOpen"
      @pointerenter="loadAccountMenuPanel"
      @focus="loadAccountMenuPanel"
      @click="menuOpen = !menuOpen"
    >
      <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-label-lg font-semibold text-foreground">
        {{ userInitial }}
      </span>
      <span class="flex-1 truncate text-left text-caption text-muted-foreground">{{ shownName }}</span>
      <IconChevronsUpDown class="h-3 w-3 shrink-0 text-muted-foreground/60" />
    </AppButton>
  </div>

  <BugReportModal v-if="bugReportMounted" v-model="bugReportOpen" />
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, useTemplateRef } from "vue";
import { onClickOutside } from "@vueuse/core";
import AppButton from "@/components/common/controls/AppButton.vue";
import { AccountMenuPanelLazy, loadAccountMenuPanel } from "@/components/layout/lazyChunks";
import { isInsideModal } from "@/components/layout/insideModal";
import { useLazyMount } from "@/composables/useLazyMount";
import { IconChevronsUpDown } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";

const { rail = false } = defineProps<{ rail?: boolean }>();
const emit = defineEmits<{ "edit-sidebar": [] }>();

// The menu's body (lazyChunks, fetched when the pointer reaches the button) and the rail's flyout parts load when first
// wanted: most visits never open the menu, and the full sidebar never draws the flyout (#1437 n1, DM boot budget).
const RailFlyout = defineAsyncComponent(() => import("@/components/layout/RailFlyout.vue"));
const RailTip = defineAsyncComponent(() => import("@/components/layout/RailTip.vue"));

// Deferred — a dialog most sessions never open should not be entry-chunk weight. Latched rather than mirrored so a
// half-typed report survives a close/reopen.
const BugReportModal = defineAsyncComponent(() => import("@/components/common/overlays/BugReportModal.vue"));
const bugReportOpen = ref(false);
const bugReportMounted = useLazyMount(bugReportOpen);

const auth = useAuthStore();
// Never the account's own email when it is a child's internal marker address (#919).
const shownName = computed(() => auth.accountDisplayLabel);
const userInitial = computed(() => shownName.value.charAt(0).toUpperCase() || "?");

const menuOpen = ref(false);
const root = useTemplateRef("root");
onClickOutside(root, (e) => {
  // A click inside a modal opened from here is outside the menu in the DOM only.
  if (e.target instanceof Element && isInsideModal(e.target)) return;
  menuOpen.value = false;
});
</script>

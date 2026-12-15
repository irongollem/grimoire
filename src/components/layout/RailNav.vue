<!--
  The rail's pages, the one zone of it that scrolls: a glyph per Run and World page, one per flyout group, then Admin.
  A shade at an edge says there is more past it.
-->
<template>
  <div class="relative flex min-h-0 w-full flex-1 flex-col">
    <nav ref="list" aria-label="Main" class="min-h-0 flex-1 overflow-y-auto py-1 [scrollbar-width:none]" @scroll="measure">
      <div
        v-for="group in direct"
        :key="group.id"
        class="mx-2 flex flex-col items-center border-border not-first:mt-1.5 not-first:border-t not-first:pt-1.5"
      >
        <RailLink v-for="item in group.items" :key="item.to" :item="item" />
      </div>

      <div v-if="flyouts.length" class="mx-2 mt-1.5 flex flex-col items-center border-t border-border pt-1.5">
        <RailFlyout v-for="group in flyouts" :key="group.id" :label="group.label" panel-class="w-60 p-1">
          <template #trigger="{ open, toggle }">
            <RailTip :text="group.label" :disabled="open">
              <AppButton
                variant="ghost"
                size="icon-sm"
                fill="muted"
                class="h-9 w-11"
                :class="{ 'bg-primary/15 text-primary': holdsPage(group) }"
                :icon="group.railFlyout?.icon"
                icon-size="lg"
                aria-haspopup="dialog"
                :aria-expanded="open"
                :aria-label="group.label"
                :data-testid="`rail-group-${group.id}`"
                :data-current="holdsPage(group) ? '' : undefined"
                @click="toggle"
              />
            </RailTip>
          </template>
          <template #default="{ close }">
            <p class="px-3 pt-1 pb-1 text-eyebrow font-bold uppercase text-muted-foreground">{{ group.label }}</p>
            <NavItem v-for="item in group.items" :key="item.to" :item="item" @navigate="close" />
          </template>
        </RailFlyout>
      </div>

      <div v-if="auth.isAppAdmin" class="mx-2 mt-1.5 flex flex-col items-center border-t border-border pt-1.5">
        <RailLink :item="ADMIN" />
      </div>
    </nav>
    <div v-if="above" class="pointer-events-none absolute inset-x-0 top-0 h-4 bg-linear-to-b from-card to-transparent" />
    <div v-if="below" class="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-linear-to-t from-card to-transparent" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import { useRoute } from "vue-router";
import { useResizeObserver } from "@vueuse/core";
import AppButton from "@/components/common/controls/AppButton.vue";
import NavItem from "@/components/layout/NavItem.vue";
import RailFlyout from "@/components/layout/RailFlyout.vue";
import RailLink from "@/components/layout/RailLink.vue";
import RailTip from "@/components/layout/RailTip.vue";
import { ADMIN } from "@/components/layout/adminNavItem";
import { useDmNavPrefs } from "@/composables/nav/useDmNavPrefs";
import type { NavGroup } from "@/lib/nav";
import { useAuthStore } from "@/stores/auth";

const route = useRoute();
const auth = useAuthStore();
const { groups } = useDmNavPrefs();

const direct = computed(() => groups.value.filter((group) => !group.railFlyout));
const flyouts = computed(() => groups.value.filter((group) => group.railFlyout));
const holdsPage = (group: NavGroup) => group.items.some((item) => route.path.startsWith(item.to));

const list = useTemplateRef("list");
const above = ref(false);
const below = ref(false);

function measure() {
  const el = list.value;
  if (!el) return;
  above.value = el.scrollTop > 0;
  below.value = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
}

useResizeObserver(list, measure);

// The page being looked at must be in sight on a short screen.
watch(
  () => [route.path, groups.value.length],
  async () => {
    await nextTick();
    list.value?.querySelector('[aria-current="page"], [data-current]')?.scrollIntoView?.({ block: "nearest" });
    measure();
  },
  { immediate: true },
);
</script>

<!--
  The player portal's sidebar, in the DM sidebar's shape (#1437 y5): every tab this player is offered, by group, with Home,
  Hall of the Fallen and Settings at the foot. It folds to a glyph rail.
-->
<template>
  <aside
    class="sticky top-0 z-40 flex h-dvh shrink-0 flex-col border-r border-border bg-card pt-safe pb-safe"
    :class="folded ? 'w-16' : 'w-60'"
  >
    <div
      class="flex items-center gap-2 border-b border-border py-3"
      :class="folded ? 'justify-center' : 'justify-between px-4'"
    >
      <RouterLink v-if="!folded" to="/play" class="block min-w-0">
        <BrandLogo class="w-38" />
      </RouterLink>
      <AppButton
        variant="subtle"
        size="icon-sm"
        class="shrink-0 pointer-coarse:size-11"
        :aria-expanded="!folded"
        :ariaLabel="foldLabel"
        :tooltip="`${foldLabel} (${foldKeys})`"
        :icon="folded ? IconChevronsRight : IconChevronsLeft"
        icon-size="md"
        data-testid="sidebar-fold"
        @click="toggle"
      />
    </div>

    <div class="flex flex-col items-center gap-2 border-b border-border py-3" :class="{ 'px-3': !folded }">
      <template v-if="folded">
        <PlayerCampaignMark :campaign-name="campaignName" />
        <AppButton
          variant="ghost"
          size="icon-sm"
          fill="muted"
          class="size-11"
          :icon="IconSearch"
          icon-size="lg"
          ariaLabel="Search"
          :tooltip="`Search (${searchKeys})`"
          data-testid="sidebar-search"
          @click="emit('open-search')"
        />
        <AppButton
          v-if="canOpenFamiliar"
          variant="ghost"
          size="icon-sm"
          fill="muted"
          class="size-11"
          :icon="IconAsk"
          icon-size="lg"
          ariaLabel="Familiar"
          :tooltip="`Familiar (${familiarKeys})`"
          :active="ask.open"
          :aria-pressed="ask.open"
          data-testid="sidebar-familiar"
          @click="ask.togglePanel()"
        />
      </template>
      <template v-else>
        <AppButton
          variant="menu"
          size="body"
          block
          class="rounded-lg border border-border"
          aria-haspopup="dialog"
          data-testid="sidebar-campaigns"
          @click="appUi.playerCampaignsOpen = true"
        >
          <div class="min-w-0 flex-1 text-left">
            <p class="truncate text-body font-bold leading-tight text-foreground">{{ campaignName }}</p>
            <p v-if="characterName" class="truncate text-caption italic leading-tight text-muted-foreground">
              Playing {{ characterName }}
            </p>
          </div>
          <IconChevronDown class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </AppButton>
        <AppButton
          variant="subtle"
          size="body"
          block
          surface="muted"
          class="justify-start pointer-coarse:min-h-11"
          :icon="IconSearch"
          data-testid="sidebar-search"
          @click="emit('open-search')"
        >
          <span class="flex-1 text-left">Search</span>
          <KeyCap>{{ searchKeys }}</KeyCap>
        </AppButton>
        <AppButton
          v-if="canOpenFamiliar"
          variant="subtle"
          size="body"
          block
          surface="muted"
          class="justify-start pointer-coarse:min-h-11"
          :icon="IconAsk"
          :active="ask.open"
          :aria-pressed="ask.open"
          data-testid="sidebar-familiar"
          @click="ask.togglePanel()"
        >
          <span class="flex-1 text-left">Familiar</span>
          <KeyCap>{{ familiarKeys }}</KeyCap>
        </AppButton>
      </template>
    </div>

    <nav aria-label="Main" class="min-h-0 flex-1 overflow-y-auto py-2" :class="folded ? 'px-0' : 'px-2'">
      <div
        v-for="group in groups"
        :key="group.id"
        :class="folded ? 'flex flex-col items-center gap-1 border-border py-1 not-first:border-t' : ''"
      >
        <p v-if="!folded" class="px-2 pt-3 pb-1 text-eyebrow font-bold uppercase text-muted-foreground/60">
          {{ group.label }}
        </p>
        <PlayerNavLink
          v-for="item in group.items"
          :key="item.id"
          :item="item"
          :shape="folded ? 'glyph' : 'row'"
          :class="{ 'pointer-coarse:min-h-11': !folded }"
          :count="count"
          :unread="unreadPaths.includes(item.to)"
        />
      </div>
    </nav>

    <!-- As the More sheet offers it, so a sidebar user can take a new build too. -->
    <div v-if="updateAvailable" class="flex shrink-0 justify-center pb-2" :class="{ 'px-3': !folded }">
      <AppButton
        variant="tinted"
        tone="primary"
        :size="folded ? 'icon-sm' : 'md'"
        :block="!folded"
        :class="{ 'size-11': folded }"
        :icon="IconRefresh"
        :label="folded ? undefined : 'Reload to update'"
        ariaLabel="Reload to update"
        data-testid="sidebar-reload"
        @click="reloadApp"
      />
    </div>

    <div class="gold-divider mx-3" />

    <div v-if="folded" class="flex shrink-0 flex-col items-center gap-1 py-2">
      <PlayerNavLink v-for="item in foot" :key="item.id" :item="item" shape="glyph" />
    </div>
    <div v-else class="flex shrink-0 items-center gap-1 px-2 py-2">
      <AppButton
        v-for="item in footText"
        :key="item.id"
        :to="item.to"
        variant="ghost"
        size="caption"
        fill="muted"
        class="px-2 pointer-coarse:min-h-11"
        :active="isNavItemActive(item.to, route.path)"
        :aria-current="isNavItemActive(item.to, route.path) ? 'page' : undefined"
        :label="item.label"
      />
      <PlayerNavLink :item="SETTINGS" shape="glyph" class="ml-auto" />
    </div>
  </aside>
</template>

<script setup lang="ts">
import { useCanOpenPlayerFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useAskUiStore } from "@/stores/ui/ask";
import { computed } from "vue";
import { useRoute } from "vue-router";
import BrandLogo from "@/components/brand/BrandLogo.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import KeyCap from "@/components/common/controls/KeyCap.vue";
import PlayerCampaignMark from "@/components/layout/PlayerCampaignMark.vue";
import PlayerNavLink from "@/components/layout/PlayerNavLink.vue";
import { useSidebarFold } from "@/composables/layout/useSidebarFold";
import { useHearthWaiting } from "@/composables/player/useHearthWaiting";
import { usePlayerNavPrefs } from "@/composables/player/usePlayerNavPrefs";
import { reloadApp, updateAvailable } from "@/composables/useAppUpdate";
import { formatCombo, isMacPlatform } from "@/lib/hotkeys";
import { IconAsk, IconChevronDown, IconChevronsLeft, IconChevronsRight, IconRefresh, IconSearch, IconSettingsAlt } from "@/lib/icons";
import { groupPlayerNav, isNavItemActive, type PlayerNavItem } from "@/lib/playerNav";
import { useAppUiStore } from "@/stores/ui/app";

const { unreadPaths, campaignName, characterName } = defineProps<{
  /** Nav paths with something new (usePlayerUnread). */
  unreadPaths: readonly string[];
  campaignName: string;
  characterName: string | null;
}>();

const emit = defineEmits<{ "open-search": [] }>();

/** Not a tab of the bar or the More sheet (the account menu has it), so it is not in the nav config. */
const SETTINGS: PlayerNavItem = { id: "settings", to: "/play/settings", label: "Settings", icon: IconSettingsAlt, group: "foot" };

const route = useRoute();
const appUi = useAppUiStore();
const { folded, toggle } = useSidebarFold();
const { sortedNav } = usePlayerNavPrefs();
const { count } = useHearthWaiting();
const ask = useAskUiStore();
const canOpenFamiliar = useCanOpenPlayerFamiliar();

const searchKeys = formatCombo("mod+k", isMacPlatform());
const familiarKeys = formatCombo("mod+j", isMacPlatform());
const foldKeys = formatCombo("mod+\\", isMacPlatform());
const foldLabel = computed(() => (folded.value ? "Unfold the sidebar" : "Fold the sidebar"));

const groups = computed(() => groupPlayerNav(sortedNav.value.filter((item) => item.group !== "foot")));
// The foot keeps the design's order whatever the saved one says.
const footText = computed(() => ["home", "fallen"].flatMap((id) => sortedNav.value.filter((item) => item.id === id)));
const foot = computed(() => [...footText.value, SETTINGS]);
</script>

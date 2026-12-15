<template>
  <DashboardWidget
    v-if="recentMonsters.length"
    title="Recently discovered monsters"
    to="/monsters"
    action-label="All monsters →"
    max-height="none"
  >
    <div class="flex gap-4 overflow-x-auto px-4 py-3" style="scrollbar-width: none">
      <AppButton
        v-for="row in recentMonsters"
        :key="row.id"
        variant="ghost"
        size="inline-body"
        class="group w-14 shrink-0 flex-col justify-start gap-1.5 font-normal"
        @click="lookup.show({ kind: 'monster', id: row.id, name: row.name })"
      >
        <div v-if="!lowArt" class="h-12 w-12 rounded-full overflow-hidden bg-secondary ring-2 ring-transparent group-hover:ring-primary/40 transition-all">
          <FocalImage
            :src="row.imageUrl"
            :focal-point="row.portraitFocalPoint"
            format="token"
            :alt="row.name"
            :placeholder="placeholderUrl('monster')"
            record
          />
        </div>
        <p class="text-caption text-center text-muted-foreground group-hover:text-foreground transition-colors line-clamp-2 leading-tight w-full">
          {{ row.name }}
        </p>
        <p class="text-caption-sm text-center text-muted-foreground/70 leading-tight w-full">
          {{ timeAgo(row.discoveredAt) }}
        </p>
      </AppButton>
    </div>
  </DashboardWidget>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { useCampaignDiscoveries } from "@/composables/encounters/useDiscoveredMonsters";
import { deriveRecentMonsters, RECENT_MONSTERS_LIMIT } from "@/lib/dashboard/recentMonsters";
import { timeAgo } from "@/lib/utils";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import { useLookupUiStore } from "@/stores/ui/lookup";
import DashboardWidget from "../DashboardWidget.vue";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

/**
 * Bestiary entries the party has recently discovered, newest first (#764) —
 * the discovery-log sibling of `RecentNpcsWidget`: same avatar strip, same
 * self-hiding shell, same "portrait + name" reading. It adds one thing that
 * widget does not need — a "when" line — because a discovery is an in-world
 * event with its own timestamp, unlike an NPC visit, which is only ever "you
 * looked at this recently" with no time worth printing.
 *
 * `useCampaignDiscoveries()` is the DM's own unfiltered read of
 * `discovered_monsters` for the active campaign (no player-visibility
 * filtering — this widget only ever mounts on the DM dashboard, same as
 * `CursedItemsWidget`). `useMonstersByIds()` resolves the stored discovery references (only the
 * newest few, with library art): a discovery can point at either a DM-created
 * row (`monsters`) or a shared `library_monsters` row, and both resolve to
 * the same `/monsters/:id` route — `recentMonsters.ts` owns the two-column
 * reference lookup, the join, the sort and the limit.
 *
 * No props: like every other list widget on the dashboard, it reads the
 * active campaign off the store through its own composables.
 */
const { lowArt } = useLowArt();
const lookup = useLookupUiStore();
const { data: discoveries } = useCampaignDiscoveries();

// The widget shows the newest few, so only those references are read (as rows,
// not the whole bestiary).
const newestRefs = computed(() =>
  [...(discoveries.value ?? [])]
    .filter((d) => d.discovered_at)
    .sort((a, b) => new Date(b.discovered_at).getTime() - new Date(a.discovered_at).getTime())
    .slice(0, RECENT_MONSTERS_LIMIT)
    .map((d) => d.monster_id ?? d.library_monster_id),
);
const { data: monsters } = useMonstersByIds(newestRefs, { withArt: true });

/**
 * `?? []` is safe here for the same reason `DeathSavesWidget` / `CursedItemsWidget`
 * document: an unloaded discovery log or bestiary and a loaded one with
 * nothing to show both render nothing at all, so collapsing them loses no
 * distinction for a widget that hides itself entirely rather than showing a
 * loading or empty state.
 */
const recentMonsters = computed(() => deriveRecentMonsters(discoveries.value ?? [], [...monsters.value.values()]));
</script>

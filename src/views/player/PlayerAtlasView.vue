<template>
  <!--
    The player's Atlas (#1460, frames 15 and 20 to 22): the DM's screen, read only, showing what is revealed to them.
    `?open=` (chat chips, the unread list, quest links) is rewritten to the screen's own `?at=` before it mounts.
  -->
  <div class="flex h-full flex-col">
    <AtlasShell v-if="!route.query.open" :has-chat-tab="false">
      <template #places="{ open, pick, fold, unfold }">
        <PlayerAtlasPlaces :open="open" @select="pick" @fold="fold" @unfold="unfold" />
      </template>

      <template #table="{ setTable, place, index, free, loading, failed, go, openDetails }">
        <PlayerAtlasTable :ref="setTable" :place="place" :index="index" :free="free" :loading="loading" @select="go" @open-details="openDetails">
          <template #empty>
            <p data-slip class="w-max max-w-xs bg-card px-4 py-3 text-center text-body text-muted-foreground" :role="failed ? 'alert' : undefined">
              {{ failed ? "Your places could not be read. Reload the Atlas." : "Your DM hasn't shared any locations with the party." }}
            </p>
          </template>
        </PlayerAtlasTable>
      </template>

      <template #details="{ location, loading, failed, index, inSheet, pick, open }">
        <PlayerAtlasDetails :location="location" :loading="loading" :failed="failed" :index="index" :in-sheet="inSheet" @select="pick" @open="open" />
      </template>
    </AtlasShell>
  </div>
</template>

<script setup lang="ts">
import { provide, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AtlasShell from "@/components/locations/atlas/AtlasShell.vue";
import PlayerAtlasDetails from "@/components/player/atlas/PlayerAtlasDetails.vue";
import PlayerAtlasPlaces from "@/components/player/atlas/PlayerAtlasPlaces.vue";
import PlayerAtlasTable from "@/components/player/atlas/PlayerAtlasTable.vue";
import { playerAtlasSource } from "@/composables/locations/atlasPlayerSource";
import { ATLAS_SOURCE } from "@/composables/locations/atlasSource";

provide(ATLAS_SOURCE, playerAtlasSource);

const route = useRoute();
const router = useRouter();
watch(
  () => route.query.open,
  (open) => {
    if (typeof open !== "string" || !open) return;
    const { open: _open, ...rest } = route.query;
    void router.replace({ query: { ...rest, at: open } });
  },
  { immediate: true },
);
</script>

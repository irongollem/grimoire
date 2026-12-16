<template>
  <DashboardWidget title="Quick create">
    <div class="flex flex-wrap gap-1.5 p-3">
      <AppButton
        v-for="target in QUICK_CREATE_TARGETS"
        :key="target.type"
        variant="subtle"
        surface="card"
        size="xs"
        :icon="target.icon"
        :label="target.label"
        @click="quickCreate.open(target.type)"
      />
    </div>
  </DashboardWidget>
</template>

<script setup lang="ts">
/**
 * The five things a DM starts from a standing start (#764), each opening the
 * quick-create sheet over the page (#1437): a jot in the middle of a session
 * must not leave the screen the DM is running it from. The sheet carries the
 * way to the full editor.
 *
 * The icons come from the nav glyph set, so a button and the sidebar entry for
 * what it makes are the same mark.
 */
import DashboardWidget from "@/components/dashboard/DashboardWidget.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import {
  IconNavNpcs,
  IconNavQuests,
  IconNavNotes,
  IconNavEncounters,
  IconNavAtlas,
} from "@/lib/icons";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";

const quickCreate = useQuickCreate();

const QUICK_CREATE_TARGETS = [
  { type: "npc", label: "NPC", icon: IconNavNpcs },
  { type: "quest", label: "Quest", icon: IconNavQuests },
  { type: "note", label: "Note", icon: IconNavNotes },
  { type: "encounter", label: "Encounter", icon: IconNavEncounters },
  { type: "location", label: "Location", icon: IconNavAtlas },
] as const;
</script>

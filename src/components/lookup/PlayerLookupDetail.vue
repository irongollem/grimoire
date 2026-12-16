<template>
  <LookupSpell
    v-if="row.kind === 'spell'"
    :key="row.id"
    :subject="{ kind: 'spell', id: row.id, name: row.name }"
    to="/play/spells"
    @back="emit('back')"
    @navigate="emit('navigate')"
  />
  <LookupShell
    v-else
    :key="playerRowKey(row)"
    :kind-line="PLAYER_KIND_LABELS[row.kind]"
    :title="row.name"
    :to="playerRoute(row)"
    :primary="!PLAYER_TEXT_KINDS.has(row.kind)"
    @back="emit('back')"
    @navigate="open"
  >
    <LookupRuleCard v-if="row.kind === 'condition'" :name="row.name" />
    <RichTextViewer v-else-if="row.body" :content="row.body" />
    <LookupRecordCard v-else :detail="row.note" />
  </LookupShell>
</template>

<script setup lang="ts">
/**
 * One result of a player's Search, read in place (#1437). It draws only what the row already holds (and a spell of
 * the character's own): never a DM's reader, and for a creature never a stat block, only the way to the Bestiary.
 */
import { defineAsyncComponent } from "vue";
import LookupRecordCard from "@/components/lookup/LookupRecordCard.vue";
import LookupRuleCard from "@/components/lookup/LookupRuleCard.vue";
import LookupShell from "@/components/lookup/LookupShell.vue";
import LookupSpell from "@/components/lookup/LookupSpell.vue";
import { PLAYER_KIND_LABELS, PLAYER_TEXT_KINDS, playerRoute, playerRowKey, type PlayerRow } from "@/lib/search/playerSearch";
import { usePlayerUiStore } from "@/stores/ui/player";

const RichTextViewer = defineAsyncComponent(() => import("@/components/common/richtext/RichTextViewer.vue"));

const { row } = defineProps<{ row: PlayerRow }>();
const emit = defineEmits<{ back: []; navigate: [] }>();

const playerUi = usePlayerUiStore();

function open() {
  // The Bestiary has no page per creature: it opens searched for this one.
  if (row.kind === "creature") playerUi.playerBestiarySearch = row.name;
  emit("navigate");
}
</script>

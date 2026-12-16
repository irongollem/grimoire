<template>
  <!-- Keyed by subject, so one record's reads and scrollback never carry into the next. -->
  <LookupShell
    v-if="subject.kind === 'condition'"
    :key="`condition:${subject.name}`"
    :kind-line="LOOKUP_KIND_LABELS.condition"
    :title="subject.name"
    :to="null"
    @back="emit('back')"
  >
    <LookupRuleCard :name="subject.name" :level="subject.level" />
  </LookupShell>
  <component
    :is="READERS[subject.kind]"
    v-else-if="READERS[subject.kind]"
    :key="`${subject.kind}:${subject.id}`"
    :subject="subject"
    @back="emit('back')"
    @navigate="emit('navigate')"
  />
  <LookupShell
    v-else
    :key="`record:${subject.id}`"
    :kind-line="LOOKUP_KIND_LABELS[subject.kind]"
    :title="subject.name ?? LOOKUP_KIND_LABELS[subject.kind]"
    :to="lookupPageRoute(subject)"
    primary
    @back="emit('back')"
    @navigate="emit('navigate')"
  >
    <LookupRecordCard :detail="subject.detail" />
  </LookupShell>
</template>

<script setup lang="ts">
/**
 * One search result, read in place while the page behind keeps running (#1437).
 * It reads only: nothing here edits, reveals, deletes or takes a note.
 */
import type { Component } from "vue";
import LookupItem from "@/components/lookup/LookupItem.vue";
import LookupMonster from "@/components/lookup/LookupMonster.vue";
import LookupNpc from "@/components/lookup/LookupNpc.vue";
import LookupPartyMember from "@/components/lookup/LookupPartyMember.vue";
import LookupRollTable from "@/components/lookup/LookupRollTable.vue";
import LookupRecordCard from "@/components/lookup/LookupRecordCard.vue";
import LookupRuleCard from "@/components/lookup/LookupRuleCard.vue";
import LookupShell from "@/components/lookup/LookupShell.vue";
import LookupSpell from "@/components/lookup/LookupSpell.vue";
import { LOOKUP_KIND_LABELS, lookupPageRoute, type LookupReaderKind, type LookupSubject } from "@/lib/search/lookupSubject";
import type { SearchKind } from "@/lib/search/searchRoute";

// Exactly the kinds LOOKUP_READER_KINDS names: the type check refuses one more or one fewer.
const readers: Record<LookupReaderKind, Component> = {
  spell: LookupSpell,
  monster: LookupMonster,
  item: LookupItem,
  npc: LookupNpc,
  party_member: LookupPartyMember,
  roll_table: LookupRollTable,
};
const READERS: Partial<Record<SearchKind, Component>> = readers;

const { subject } = defineProps<{ subject: LookupSubject }>();
const emit = defineEmits<{ back: []; navigate: [] }>();
</script>

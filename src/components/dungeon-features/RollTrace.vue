<template>
  <ul v-if="root.children.length" class="flex flex-col gap-1.5 border-l-2 border-primary pl-3">
    <li v-for="(node, index) in root.children" :key="index" class="flex flex-col gap-1">
      <p class="text-body text-foreground">
        ↳ {{ node.tableName }}<template v-if="!node.problem">: {{ node.text }}</template>
        <span v-if="node.problem && PROBLEM_WORDS[node.problem]" class="ml-1 text-caption text-muted-foreground italic">
          {{ PROBLEM_WORDS[node.problem] }}
        </span>
      </p>
      <AppButton
        v-if="node.entry?.encounter_id"
        variant="link"
        size="inline"
        label="Open encounter →"
        class="self-start"
        :to="`/encounters/${node.entry.encounter_id}`"
      />
      <RollEntryRefLink v-if="node.entry?.ref" :entry-ref="node.entry.ref" class="self-start" />
      <p v-if="node.entry?.notes" class="text-caption text-muted-foreground italic">{{ node.entry.notes }}</p>
      <RollTrace :root="node" />
    </li>
  </ul>
</template>

<script setup lang="ts">
/** The rolls made inside a roll (#1449), each indented under the one that asked for it. */
import AppButton from "@/components/common/controls/AppButton.vue";
import RollEntryRefLink from "@/components/dungeon-features/RollEntryRefLink.vue";
import type { TraceRoll } from "@/lib/rollTables/engine";
import type { RolledEntry } from "@/lib/rollTables/rollTableRoll";

defineProps<{ root: TraceRoll<RolledEntry> }>();

/** A missing table's name already says it. */
const PROBLEM_WORDS = {
  missing: null,
  self: "not rolled: it is already being rolled",
  depth: "not rolled: too deep",
} as const;
</script>

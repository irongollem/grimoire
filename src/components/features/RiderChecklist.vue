<template>
  <div v-if="choice.offered.value.length" class="flex flex-col gap-1.5">
    <div v-for="(entry, i) in choice.offered.value" :key="choice.riderId(i)">
      <AppCheckbox
        :model-value="choice.isPicked(i)"
        :label="choice.riderLabel(entry)"
        :hint="choice.riderHint(entry)"
        :disabled="choice.unavailable(entry) !== null"
        @update:model-value="(on: boolean) => choice.setPicked(i, on)"
      />
      <p v-if="choice.unavailable(entry)" class="ml-6 text-caption text-muted-foreground">{{ choice.unavailable(entry) }}</p>
    </div>
  </div>

  <label v-if="choice.slotRiderPicked.value" class="flex items-center gap-2">
    <span class="text-body text-foreground shrink-0">Spell slot</span>
    <AppSelect :model-value="choice.slotKey.value" size="sm" class="min-w-0 flex-1" aria-label="Spell slot to spend" @update:model-value="(key: string | null) => { choice.slotKey.value = key; }">
      <option v-for="slot in choice.spendableSlots.value" :key="spellSlotKey(slot)" :value="spellSlotKey(slot)">
        Level {{ slot.level }} ({{ slot.max - slot.used }} left){{ slot.pool === "pact" ? ", Pact Magic" : "" }}
      </option>
    </AppSelect>
  </label>
</template>

<script setup lang="ts">
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import type { RiderChoice } from "@/composables/features/useRiderChoice";
import { spellSlotKey } from "@/rules/spellSlots";

/** The riders a roll is offered as a checklist, plus the slot to spend when a slot rider is ticked. State lives in `useRiderChoice`. */
defineProps<{ choice: RiderChoice }>();
</script>

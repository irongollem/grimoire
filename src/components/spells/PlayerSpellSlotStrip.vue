<template>
  <section
    v-if="rows.length"
    class="@container"
    :class="flat ? undefined : 'mb-3 overflow-hidden rounded-lg border border-border bg-card'"
    aria-label="Spell slots"
  >
    <!--
      Laid out by its own width, not the viewport's: the Hearth puts it in a third
      of a tablet screen and the Spells page across a whole one. A row needs about
      23rem on one line (label, four touch-sized pips, count), so below that the pips drop to a
      line of their own under the label and count, and two columns need twice that.
    -->
    <div class="grid divide-y divide-border @2xl:grid-cols-2 @2xl:divide-y-0">
      <div
        v-for="row in rows"
        :key="row.key"
        class="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 pt-2 @min-[23rem]:flex @min-[23rem]:pt-0 @2xl:border-b @2xl:border-border @2xl:odd:border-r"
        :class="flat ? undefined : 'px-3'"
      >
        <span class="shrink-0 text-label-lg font-bold text-foreground @min-[23rem]:w-28">{{ row.label }}</span>
        <!-- On its own line the first ring lines up with the label, not its hit area. -->
        <UsePips
          class="col-span-2 row-start-2 -ml-2.5 pointer-coarse:-ml-3.5 @min-[23rem]:ml-0 @min-[23rem]:pointer-coarse:ml-0"
          :label="row.label"
          noun="slot"
          :max="row.slot.max"
          :used="row.slot.used"
          :disabled="disabled"
          @set-used="(used: number) => emit('set-used', row.slot, used)"
        />
        <span class="ml-auto shrink-0 text-label tabular-nums text-muted-foreground">
          {{ row.remaining }} / {{ row.slot.max }}
        </span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import UsePips from "@/components/common/controls/UsePips.vue";
import { spellSlotKey, type SpellSlotPool } from "@/rules/spellSlots";
import type { SpellSlotEntry } from "@/types/party.types";
import { ordinal } from "@/lib/ordinal";

const { spellSlots, disabled = false, flat = false } = defineProps<{
  spellSlots: SpellSlotEntry[];
  disabled?: boolean;
  /** Drawn on a card of the surface's own (the Hearth): no frame or side padding. */
  flat?: boolean;
}>();

const emit = defineEmits<{ "set-used": [slot: SpellSlotEntry, used: number] }>();

const POOL_ORDER: readonly SpellSlotPool[] = ["spellcasting", "pact", "temporary"];
const POOL_NAME: Record<SpellSlotPool, string> = {
  spellcasting: "",
  pact: "Pact Magic",
  temporary: "Created",
};

function labelFor(slot: SpellSlotEntry): string {
  const level = ordinal(slot.level);
  const pool = slot.pool;
  return pool === "spellcasting" ? `${level} level` : `${POOL_NAME[pool]} ${level}`;
}

const rows = computed(() =>
  spellSlots
    .filter((slot) => slot.max > 0)
    .sort((a, b) =>
      POOL_ORDER.indexOf(a.pool) - POOL_ORDER.indexOf(b.pool) || a.level - b.level,
    )
    .map((slot) => ({
      key: spellSlotKey(slot),
      slot,
      label: labelFor(slot),
      remaining: slot.max - slot.used,
    })),
);
</script>

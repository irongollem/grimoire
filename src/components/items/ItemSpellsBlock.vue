<template>
  <ItemEditorCard title="Spells it casts" hint="optional, spent from its charges" :gap="2" data-testid="item-spells">
    <div v-if="spells.length" class="flex flex-col gap-2" data-testid="item-spells-chosen">
      <div v-for="entry in spells" :key="entry.spell_id" class="grid grid-cols-[1fr_auto_auto] items-end gap-2">
        <span class="text-body truncate pb-2">{{ linked.get(entry.spell_id)?.name ?? entry.spell_id }}</span>
        <label class="flex flex-col gap-1 w-24">
          <span class="text-caption-sm text-muted-foreground">Charges</span>
          <AppInput :model-value="entry.cost" type="number" min="0" tone="muted" size="body" :data-testid="`item-spell-cost-${entry.spell_id}`" @update:model-value="setCost(entry.spell_id, $event)" />
        </label>
        <label class="flex flex-col gap-1 w-24">
          <span class="text-caption-sm text-muted-foreground">At level</span>
          <AppInput :model-value="entry.level ?? ''" type="number" min="0" max="9" placeholder="Its own" tone="muted" size="body" :data-testid="`item-spell-level-${entry.spell_id}`" @update:model-value="setLevel(entry.spell_id, $event)" />
        </label>
        <AppCheckbox
          :model-value="entry.upcast === true"
          label="Extra charges raise the level"
          label-role="caption"
          label-layout="row"
          class="col-span-3"
          :data-testid="`item-spell-upcast-${entry.spell_id}`"
          @update:model-value="setUpcast(entry.spell_id, $event)"
        />
      </div>
    </div>
    <AppInput v-model="search" placeholder="Search spells…" tone="filled" size="caption" />
    <div class="max-h-40 overflow-y-auto flex flex-col gap-1 rounded border border-border/50 bg-muted/30 p-2">
      <p v-if="!filtered.length" class="text-caption text-muted-foreground italic px-1">
        {{ loading ? "Loading spells…" : "No spells found." }}
      </p>
      <AppCheckbox
        v-for="spell in filtered"
        :key="spell.id"
        :model-value="chosen"
        :value="spell.id"
        label-role="caption"
        label-layout="row"
        class="rounded py-0.5 px-1 hover:bg-muted"
        @update:model-value="setChosen($event)"
      >
        <span class="truncate">{{ spell.name }}</span>
        <span class="text-caption-sm text-muted-foreground ml-auto shrink-0">
          {{ spell.level === 0 ? "Cantrip" : `L${spell.level}` }} · {{ spell.school }}
        </span>
      </AppCheckbox>
    </div>
    <ul v-if="errors.length > 0" role="alert" class="list-disc list-inside text-caption text-destructive">
      <li v-for="e in errors" :key="e">{{ e }}</li>
    </ul>
  </ItemEditorCard>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import ItemEditorCard from "@/components/items/ItemEditorCard.vue";
import { useSpellIndex } from "@/composables/spells/useSpellIndex";
import { useSpellsByIds } from "@/composables/spells/useSpellsByIds";
import type { ItemMechanics, ItemSpell } from "@/types/itemRules.types";

/**
 * The spells an item casts and what each costs (#1403): `mechanics.spells`, one entry per spell, a cost in charges and the level
 * it is cast at when that is not its own. A library spell or one of the DM's own; the ids are stored as text.
 */
const { mechanics, errors = [] } = defineProps<{ mechanics: ItemMechanics; errors?: readonly string[] }>();
const emit = defineEmits<{ "update:mechanics": [value: ItemMechanics] }>();

const { data: spellIndex, isLoading: loading } = useSpellIndex();
const spells = computed<ItemSpell[]>(() => mechanics.spells ?? []);
const chosen = computed(() => spells.value.map((s) => s.spell_id));
const { data: linked } = useSpellsByIds(() => chosen.value);
const search = ref("");

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return (spellIndex.value ?? []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.school.toLowerCase().includes(q));
});

function write(next: ItemSpell[]) {
  const { spells: _replaced, ...rest } = mechanics;
  emit("update:mechanics", next.length === 0 ? rest : { ...rest, spells: next });
}

/** A spell ticked joins at one charge; one unticked leaves with its cost. A kept spell keeps what was set on it. */
function setChosen(ids: string[]) {
  write(ids.map((id) => spells.value.find((s) => s.spell_id === id) ?? { spell_id: id, cost: 1 }));
}

const whole = (value: unknown): number | null => {
  if (value === "" || value === null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

function setCost(id: string, value: unknown) {
  const cost = whole(value);
  // A box emptied on the way to a new number changes nothing; the cost is always a number.
  if (cost === null) return;
  write(spells.value.map((s) => (s.spell_id === id ? { ...s, cost } : s)));
}

function setUpcast(id: string, on: boolean) {
  write(
    spells.value.map((s) => {
      if (s.spell_id !== id) return s;
      const { upcast: _was, ...rest } = s;
      return on ? { ...rest, upcast: true as const } : rest;
    }),
  );
}

function setLevel(id: string, value: unknown) {
  const level = whole(value);
  write(
    spells.value.map((s) => {
      if (s.spell_id !== id) return s;
      const { level: _was, ...rest } = s;
      return level === null ? rest : { ...rest, level };
    }),
  );
}
</script>

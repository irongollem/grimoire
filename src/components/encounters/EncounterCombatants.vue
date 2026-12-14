<template>
  <section class="flex flex-col gap-4 rounded-lg border border-border bg-card p-5">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2 class="text-heading-sm font-bold tracking-wider text-foreground uppercase">Combatants</h2>
      <span
        v-if="combatants.length"
        class="flex items-center gap-2 text-label-lg font-semibold text-foreground"
        data-testid="difficulty-summary"
      >
        <span class="size-2 rounded-full" :style="{ backgroundColor: DIFFICULTY_COLORS[difficulty.label] }" />
        {{ difficulty.label }} · {{ difficulty.netXp.toLocaleString() }} XP
      </span>
    </div>

    <slot name="party" />

    <ul v-if="combatants.length" class="flex flex-col">
      <li
        v-for="entry in combatants"
        :key="entry.id"
        class="flex flex-wrap items-center gap-2 border-b border-border py-2.5"
      >
        <span
          class="h-6 w-1.5 shrink-0 rounded-full"
          :style="{ backgroundColor: factionColor(entry.faction_id) }"
          aria-hidden="true"
        />
        <span class="min-w-32 flex-1 truncate text-heading-xs font-semibold text-foreground">
          {{ combatantLabel(entry) }}
        </span>
        <span class="text-label text-muted-foreground">CR {{ crText(crOf(entry)) }}</span>

        <AppInput
          :model-value="entry.custom_name"
          size="body-xs"
          tone="card"
          :block="false"
          placeholder="Custom name"
          class="w-28"
          @update:model-value="patch(entry.id, { custom_name: $event || null })"
        />

        <div class="flex items-center rounded-md border border-border">
          <AppButton
            variant="ghost"
            size="icon-xs"
            aria-label="One fewer"
            :icon="IconMinus"
            icon-size="xs"
            @click="step(entry.id, -1)"
          />
          <span class="w-6 text-center text-heading-sm font-bold text-foreground">{{ entry.count }}</span>
          <AppButton
            variant="ghost"
            size="icon-xs"
            aria-label="One more"
            :icon="IconAdd"
            icon-size="xs"
            @click="step(entry.id, 1)"
          />
        </div>

        <!-- The combobox grows to its box; the box holds the width, or it collapses over the stepper. -->
        <div class="w-28 shrink-0">
          <EntityCombobox
            :model-value="entry.faction_id"
            :options="factions"
            placeholder="Faction…"
            @update:model-value="patch(entry.id, { faction_id: $event })"
          />
        </div>

        <AppButton
          variant="ghost"
          tone="danger"
          size="inline"
          aria-label="Remove combatant"
          :icon="IconClose"
          icon-size="md"
          @click="remove(entry.id)"
        />
      </li>
    </ul>
    <p v-else class="py-2 text-center text-body text-muted-foreground italic">No combatants added yet.</p>

    <EncounterCreaturePicker
      v-model:combatants="combatants"
      :monsters="pickableMonsters"
      :npcs="npcs"
      :hidden-monster-ids="excludedMonsterIds"
      @hide-monster="emit('hideMonster', $event)"
    />
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { crText } from "@/lib/monsterDisplay";
import EncounterCreaturePicker from "@/components/encounters/EncounterCreaturePicker.vue";
import { changeCount } from "@/lib/encounters/creaturePicker";
import { IconAdd, IconClose, IconMinus } from "@/lib/icons";
import { DIFFICULTY_COLORS } from "@/types/encounter.types";
import type { CombatantDef, DifficultyResult, FactionDef } from "@/types/encounter.types";
import type { Monster, MonsterIndexEntry } from "@/types/monster.types";
import type { NpcListRow } from "@/types/npc.types";

const combatants = defineModel<CombatantDef[]>("combatants", { required: true });
const props = defineProps<{
  factions: FactionDef[];
  monsters: Monster[];
  pickableMonsters: MonsterIndexEntry[] | undefined;
  npcs: NpcListRow[];
  excludedMonsterIds: Set<string>;
  difficulty: DifficultyResult;
}>();

const emit = defineEmits<{ hideMonster: [monsterId: string] }>();

const monsterMap = computed(() => new Map(props.monsters.map((m) => [m.id, m])));
// A monster picked a moment ago is not in the parent's by-id read yet; the index
// row it was picked from already names it and gives its CR.
const pickedMap = computed(() => new Map((props.pickableMonsters ?? []).map((m) => [m.id, m])));
const npcMap = computed(() => new Map(props.npcs.map((n) => [n.id, n])));

function combatantLabel(entry: CombatantDef): string {
  if (entry.custom_name) return entry.custom_name;
  if (entry.npc_id) return npcMap.value.get(entry.npc_id)?.name ?? "Unknown";
  const id = entry.monster_id;
  if (!id) return "Unknown";
  return monsterMap.value.get(id)?.name ?? pickedMap.value.get(id)?.name ?? "Unknown";
}

function crOf(entry: CombatantDef): string {
  if (entry.npc_id) return npcMap.value.get(entry.npc_id)?.stat_block?.challenge_rating ?? "0";
  const id = entry.monster_id;
  if (!id) return "0";
  const full = monsterMap.value.get(id);
  return (full ? full.stat_block.challenge_rating : pickedMap.value.get(id)?.challenge_rating) ?? "0";
}

function factionColor(factionId: string): string {
  return props.factions.find((f) => f.id === factionId)?.color ?? "#3D3D3D";
}

function patch(id: string, change: Partial<CombatantDef>) {
  combatants.value = combatants.value.map((c) => (c.id === id ? { ...c, ...change } : c));
}

function step(id: string, delta: number) {
  combatants.value = changeCount(combatants.value, id, delta);
}

function remove(id: string) {
  combatants.value = combatants.value.filter((c) => c.id !== id);
}
</script>

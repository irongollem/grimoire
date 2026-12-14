<template>
  <div v-if="sections.length" :class="compact ? 'rounded-lg border border-border bg-card overflow-hidden divide-y divide-border' : 'space-y-3'">
    <div
      v-for="section in sections"
      :key="section.label"
      :class="compact ? 'divide-y divide-border' : 'rounded-lg border border-primary/30 bg-card overflow-hidden'"
    >
      <div v-if="!compact" class="px-4 py-2.5 border-b border-border">
        <p class="text-label-lg font-semibold text-primary/80">{{ section.label }}</p>
      </div>
      <div class="divide-y divide-border">
        <div v-for="action in section.entries" :key="action.name" :class="compact ? 'px-3 py-2' : 'px-4 py-3'">
          <div :class="compact ? 'flex flex-wrap items-center gap-x-2 gap-y-1.5' : 'flex items-start justify-between gap-2 mb-1.5'">
            <div v-if="compact" class="min-w-0 flex-1 basis-28">
              <p class="text-body text-foreground font-semibold">{{ action.name }}</p>
              <p v-if="section.caption" class="text-label text-muted-foreground">{{ section.caption }}</p>
            </div>
            <span v-else class="text-body text-foreground font-semibold">{{ action.name }}</span>
            <div class="flex items-center gap-1.5 flex-wrap justify-end shrink-0" :class="compact ? 'pointer-coarse:[&>button]:min-h-11' : undefined">
              <span v-if="structuredSaveLabel(action.structured)" class="text-label text-muted-foreground">
                {{ structuredSaveLabel(action.structured) }}
              </span>
              <AttackRollButton
                v-if="action.attackBonus !== null"
                class="shrink-0"
                icon-class="h-3 w-3 text-muted-foreground"
                :shown="action.shown"
                :tooltip="action.shown.title"
                @roll="rollEntryAttack(action, $event)"
              />
              <AppButton
                v-if="beastDamage(action.structured)"
                variant="subtle"
                fill="muted"
                size="md"
                class="shrink-0"
                :label="damageLabel(action.structured)"
                @click="rollDamage(action.name, action.structured)"
              />
            </div>
          </div>
          <div v-if="structuredOptionEntries(action.structured).length" class="flex flex-col gap-1.5" :class="compact ? 'mt-1.5' : 'mb-1.5'">
            <div
              v-for="opt in structuredOptionEntries(action.structured)"
              :key="opt.name"
              class="flex items-center justify-between gap-2"
            >
              <span class="text-caption text-foreground">{{ opt.name }}</span>
              <div class="flex items-center gap-1.5 flex-wrap justify-end" :class="compact ? 'pointer-coarse:[&>button]:min-h-11' : undefined">
                <span v-if="structuredSaveLabel(opt.structure)" class="text-label text-muted-foreground">
                  {{ structuredSaveLabel(opt.structure) }}
                </span>
                <AppButton
                  v-if="beastDamage(opt.structure)"
                  variant="subtle"
                  fill="muted"
                  size="md"
                  class="shrink-0"
                  :label="damageLabel(opt.structure)"
                  @click="rollDamage(`${action.name}: ${opt.name}`, opt.structure)"
                />
              </div>
            </div>
          </div>
          <p v-if="!compact" class="text-caption text-muted-foreground leading-relaxed">{{ action.description }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AttackRollButton from "@/components/player/attacks/AttackRollButton.vue";
import type { AttackDensity } from "@/components/player/attacks/AttackLine.vue";
import type { PlayerAttacks } from "@/composables/player/usePlayerAttacks";
import type { AttackFacts } from "@/composables/party/characterRolls";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import type { PlayerVisibleMonster } from "@/types/monster.types";
import type { ActionStructure, StatBlockEntry } from "@/types/statBlock.types";
import { combineDamageParts, structuredAttackBonus, structuredDamageParts, structuredOptionEntries, structuredSaveLabel, type CombinedDamage } from "@/lib/statBlock/structuredRolls";

/** What a wildshaped character can do: the beast's actions, rolled with the character's own conditions and features. */
const { monster, attacks, density } = defineProps<{
  monster: PlayerVisibleMonster;
  attacks: PlayerAttacks;
  density: AttackDensity;
}>();

const compact = computed(() => density === "compact");

/** Compact has no descriptions, so an entry with nothing to roll or save against would be a bare name. */
const rollable = (s: ActionStructure) =>
  structuredAttackBonus(s) !== null || !!structuredSaveLabel(s) || beastDamage(s) !== null || structuredOptionEntries(s).length > 0;

const sections = computed(() => {
  const sb = monster.stat_block;
  if (!sb) return [];
  // The bonus is read once per entry so the template's `v-if` narrows it to a number.
  const withBonus = (list: StatBlockEntry[] | undefined) =>
    (list ?? []).filter((entry) => !compact.value || rollable(entry.structured)).map((entry) => {
      const attackBonus = structuredAttackBonus(entry.structured);
      const delivery = entry.structured.attack?.delivery;
      // A beast attack that is melee or ranged is stated; one that can be either stays unstated, so it is offered.
      const facts: AttackFacts = { with: "weapon", ...(delivery === "melee" || delivery === "ranged" ? { delivery } : {}) };
      return { ...entry, attackBonus, facts, shown: attacks.attackShown(attackBonus === null ? 0 : attackBonus, facts) };
    });
  return [
    { label: "Actions",       caption: null,          entries: withBonus(sb.actions) },
    { label: "Bonus Actions", caption: "bonus action", entries: withBonus(sb.bonus_actions) },
    { label: "Reactions",     caption: "reaction",     entries: withBonus(sb.reactions) },
  ].filter((section) => section.entries.length > 0);
});

function beastDamage(structure: ActionStructure): CombinedDamage | null {
  return combineDamageParts(structuredDamageParts(structure));
}

/** Compact reads as the frame's damage button does: dice and type, no verb. */
function damageLabel(structure: ActionStructure): string | undefined {
  const label = beastDamage(structure)?.label;
  return compact.value ? label : `Damage ${label}`;
}

function rollDamage(name: string, structure: ActionStructure) {
  const damage = beastDamage(structure);
  if (!damage) return;
  return attacks.rollDamageLabelled(damage.parsed, 0, `${name} · Damage`);
}

/** The roll-mode callback is a closure, which the template's `v-if` does not narrow; check here. */
function rollEntryAttack(entry: { name: string; attackBonus: number | null; facts: AttackFacts }, mode: RollMode | null) {
  if (entry.attackBonus === null) return;
  void attacks.rollAttackWith(entry.attackBonus, entry.name, mode, entry.facts);
}
</script>

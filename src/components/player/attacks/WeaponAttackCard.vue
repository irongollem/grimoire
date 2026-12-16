<template>
  <div :class="compact ? 'divide-y divide-border' : 'px-4 py-3'">
    <template v-if="!compact">
      <div class="flex items-center justify-between mb-2">
        <span class="text-body text-foreground font-semibold">{{ card.inv.name }}</span>
        <span v-if="card.item?.subtype" class="text-label text-muted-foreground">{{ card.item.subtype }}</span>
        <span v-else-if="!card.item" class="text-label text-muted-foreground">Custom</span>
      </div>
      <!-- Weapon mastery — 2024 campaigns only; toggles whether this character has mastery with the weapon -->
      <button
        v-if="attacks.is2024.value && card.item?.mastery"
        type="button"
        class="mb-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-label transition-colors"
        :class="attacks.hasMastery(card.item)
          ? 'border-primary/50 bg-primary/10 text-primary'
          : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'"
        :title="WEAPON_MASTERY_DEFINITIONS[card.item.mastery].description"
        @click="attacks.toggleMastery(card.item)"
      >
        Mastery: {{ WEAPON_MASTERY_DEFINITIONS[card.item.mastery].label }}
        <span v-if="attacks.hasMastery(card.item)">✓</span>
      </button>
    </template>
    <AttackLine
      v-for="line in card.lines"
      :key="line.key"
      :class="compact ? undefined : 'mt-2 first:mt-0'"
      :density="density"
      :name="line.row.name"
      :caption="captionFor(line)"
      :note="noteFor(line)"
    >
      <AttackRollButton
        v-if="line.row.kind !== 'thrown'"
        :shown="attacks.shown(line.row)"
        :disabled="noAmmo(line)"
        :tooltip="noAmmo(line) ? 'No ammunition available' : attacks.shown(line.row).title"
        @roll="attacks.rollLineAttack(line, $event)"
      />
      <AttackRollButton
        v-if="line.thrown"
        label="Throw"
        :icon="IconSend"
        :shown="attacks.shown(line.thrown)"
        :tooltip="`Throw ${card.inv.name} · lands on the ground, recoverable from chat`"
        @roll="attacks.rollThrowAttack(line, $event)"
      >
        <span class="text-label-lg text-muted-foreground">× {{ card.inv.quantity }}</span>
      </AttackRollButton>
      <DamageButton :active="attacks.damageOpen(line.key)" @click="attacks.toggleDamage(line.key)">
        <span class="text-label-lg text-foreground">{{ attacks.damageText(line.row) }}</span>
        <span class="text-label-lg text-muted-foreground">{{ line.row.damageType }}</span>
      </DamageButton>
      <span v-if="line.ammo.needsAmmo && line.ammo.hasAmmo" class="text-label-lg text-muted-foreground self-center">🏹 × {{ line.ammo.remaining }}</span>
      <span v-else-if="line.ammo.needsAmmo" class="text-label-lg text-destructive self-center">no ammo</span>

      <template #panel>
        <DamageRiderPicker
          v-if="attacks.damageOpen(line.key)"
          class="mt-2"
          :member="member"
          :features="features"
          :attack="attacks.damageAttack(line)"
          :base="line.row.baseDice ?? '1d4'"
          :modifier="attacks.madeFor(line).modifier"
          :label="`${line.row.name} · Damage (${line.row.damageType})`"
          :default-critical="attacks.lastCritical(line.key)"
          :extra="attacks.madeFor(line).magic.extra"
          :natural20="attacks.lastWasTwenty(line.key)"
          @rolled="attacks.onDamageRolled(line.key, $event)"
          @cancel="attacks.closeDamage()"
        />
      </template>
    </AttackLine>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AttackLine, { type AttackDensity } from "@/components/player/attacks/AttackLine.vue";
import AttackRollButton from "@/components/player/attacks/AttackRollButton.vue";
import DamageButton from "@/components/player/attacks/DamageButton.vue";
import DamageRiderPicker from "@/components/features/DamageRiderPicker.vue";
import { IconSend } from "@/lib/icons";
import { WEAPON_MASTERY_DEFINITIONS } from "@/data/weaponMastery";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { PlayerAttacks, WeaponCard, WeaponLine } from "@/composables/player/usePlayerAttacks";
import type { PartyMember } from "@/types/party.types";

/** One held weapon: a button line per attack it gives (plain, two-handed, off-hand, shot), with its throw beside the plain one. */
const { card, attacks, member, features, density } = defineProps<{
  card: WeaponCard;
  attacks: PlayerAttacks;
  member: PartyMember;
  features: CharacterFeatures;
  density: AttackDensity;
}>();

const compact = computed(() => density === "compact");

const noAmmo = (line: WeaponLine) => line.ammo.needsAmmo && !line.ammo.hasAmmo;

const actionNote = (line: WeaponLine) =>
  line.row.bonusAction ? "Bonus action" : line.row.offHand ? "Part of the Attack action (Nick)" : null;

/** Full layout: a line says which attack it is only when that is not the weapon's own. */
function noteFor(line: WeaponLine): string | undefined {
  if (line.row.name === card.inv.name) return undefined;
  const note = actionNote(line);
  return note === null ? line.row.name : `${line.row.name} · ${note}`;
}

/** Compact layout: how the attack is delivered (with the throw's range), then the weapon's other properties. */
function captionFor(line: WeaponLine): string {
  const ranged = line.row.kind === "thrown" ? line.row : line.thrown;
  const thrown = ranged === null ? null : ["thrown", rangeText(ranged.range)].filter(Boolean).join(" ");
  const delivery = line.row.kind === "melee"
    ? thrown === null ? "melee" : `melee or ${thrown}`
    : line.row.kind === "thrown" ? thrown : ["ranged", rangeText(line.row.range)].filter(Boolean).join(" ");
  const properties = card.item === null
    ? ["Custom"]
    : card.item.properties.filter((p) => p !== "thrown" && p !== "ammunition");
  return [actionNote(line), delivery, ...properties].filter(Boolean).join(", ");
}

const rangeText = (range: { normal: number; long?: number } | null | undefined) =>
  range ? [range.normal, range.long].filter((n) => n !== undefined).join("/") : null;
</script>

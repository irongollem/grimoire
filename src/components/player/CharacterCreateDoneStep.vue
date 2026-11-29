<template>
  <div class="space-y-4">
    <p class="text-body text-muted-foreground italic">
      All set. Your scores, hit points and armor come from the choices you made.
    </p>

    <!-- Summary card -->
    <div class="rounded-lg border border-border bg-card overflow-hidden">

      <!-- Header -->
      <div class="px-4 py-3 border-b border-border bg-muted/20 flex items-center gap-3">
        <div v-if="portraitUrl && !lowArt" class="w-10 h-10 rounded-full overflow-hidden shrink-0">
          <FocalImage :src="portraitUrl" :alt="f.name" format="portrait" :focal-point="focalPoint" record />
        </div>
        <div>
          <p class="text-heading-sm font-bold text-foreground">{{ f.name || '—' }}</p>
          <p class="text-caption text-muted-foreground">
            Level {{ displayLevel }}
            {{ [selectedSpecies?.name, savedClassLabel].filter(Boolean).join(' ') }}
            {{ f.subrace ? `(${f.subrace})` : '' }}
          </p>
        </div>
      </div>

      <!-- Ability scores -->
      <div class="px-4 pt-3 pb-2 grid grid-cols-6 gap-2">
        <div v-for="stat in ABILITY_STATS" :key="stat.key" class="text-center">
          <p class="text-label text-muted-foreground">{{ stat.label }}</p>
          <p class="text-heading-sm font-bold">{{ displayScore(stat.key) }}</p>
          <p class="text-label"
            :class="totalMod(stat.key) >= 0 ? 'text-ink-success' : 'text-destructive'">
            {{ totalMod(stat.key) >= 0 ? '+' : '' }}{{ totalMod(stat.key) }}
          </p>
        </div>
      </div>

      <!-- Derived combat stats (new chars only) -->
      <div class="px-4 pb-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="rounded-md bg-muted/40 p-2 text-center">
          <p class="text-label text-muted-foreground">MAX HP</p>
          <p class="text-heading font-bold text-foreground">{{ savedMember?.max_hp ?? '—' }}</p>
          <p class="text-caption-sm text-muted-foreground">{{ savedClassName ? 'hit die + CON' : 'no class yet' }}</p>
        </div>
        <div class="rounded-md bg-muted/40 p-2 text-center">
          <p class="text-label text-muted-foreground">ARMOR CLASS</p>
          <p class="text-heading font-bold text-foreground">{{ derivedAc }}</p>
          <p class="text-caption-sm text-muted-foreground">10 + DEX</p>
        </div>
        <div class="rounded-md bg-muted/40 p-2 text-center">
          <p class="text-label text-muted-foreground">SPEED</p>
          <p class="text-heading font-bold text-foreground">{{ derivedSpeed }} ft</p>
          <p class="text-caption-sm text-muted-foreground">{{ selectedSpecies?.name ?? 'base' }}</p>
        </div>
        <div class="rounded-md bg-muted/40 p-2 text-center">
          <p class="text-label text-muted-foreground">INITIATIVE</p>
          <p class="text-heading font-bold text-foreground">
            {{ derivedInitiative >= 0 ? '+' : '' }}{{ derivedInitiative }}
          </p>
          <p class="text-caption-sm text-muted-foreground">DEX mod</p>
        </div>
      </div>

      <!-- Choices summary row -->
      <div v-if="selectedBg || f.alignment" class="px-4 pb-3 flex flex-wrap gap-x-4 gap-y-1">
        <div v-if="selectedBg" class="flex items-center gap-1">
          <span class="text-label text-muted-foreground">BG</span>
          <span class="text-caption text-foreground">{{ selectedBg.name }}</span>
        </div>
        <div v-if="f.alignment" class="flex items-center gap-1">
          <span class="text-label text-muted-foreground">ALIGN</span>
          <span class="text-caption text-foreground">{{ f.alignment }}</span>
        </div>
      </div>

      <!-- Spell slots (if class is a caster) -->
      <div v-if="slots.length > 0" class="px-4 pb-3">
        <p class="text-label text-muted-foreground mb-1.5">SPELL SLOTS</p>
        <div class="flex flex-wrap gap-1.5">
          <span v-for="slot in slots" :key="slot.level"
            class="px-2 py-0.5 rounded bg-primary/10 border border-primary/20 text-label text-primary">
            {{ ordinal(slot.level) }}: {{ slot.max }}
          </span>
        </div>
      </div>
    </div>

    <p v-if="originFeatMessage" class="text-body text-ink-caution">
      {{ originFeatMessage }} Pick another background to go on.
    </p>

    <!-- Warning: no class taken -->
    <div v-if="!savedClassName" class="rounded-lg border border-tone-caution/30 bg-tone-caution/5 p-3 flex items-start gap-2">
      <span class="text-ink-caution shrink-0 mt-0.5">⚡</span>
      <p class="text-body text-ink-caution ">
        No class yet. Your hit points stay at 8 and your level is held until you spend it on a class, which you do by levelling up.
      </p>
    </div>

    <p v-if="startingEquipmentDeferred" class="text-body text-muted-foreground">
      Your starting equipment is added when {{ f.name.trim() || 'this character' }} joins a table.
    </p>

    <!-- Save actions -->
    <div class="flex flex-col sm:flex-row items-stretch gap-3">
      <AppButton
        variant="primary"
        size="lg"
        class="flex-1"
        :disabled="saving"
        :label="saving ? 'Creating…' : 'Begin My Adventure'"
        @click="finish(false)"
      />
      <AppButton
        variant="tinted"
        tone="primary"
        emphasis="outline"
        size="lg"
        class="flex-1"
        :disabled="saving"
        label="Begin + Level Up to 2"
        @click="finish(true)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import AppButton from "@/components/common/controls/AppButton.vue";
import { ABILITY_STATS, type AbilityKey } from "@/rules/characterCreation";
import { ordinal } from "@/lib/ordinal";
import type { CharacterCreationForm } from "@/composables/party/useCharacterCreationForm";

const { form } = defineProps<{ form: CharacterCreationForm }>();
const { lowArt } = useLowArt();

const {
  f, displayLevel, saving, startingEquipmentDeferred,
  portraitUrl, focalPoint, savedMember, savedClassName, savedClassLabel,
  selectedSpecies, selectedBg,
  selectedSubrace, asiMode,
  derivedAc, derivedSpeed, derivedInitiative,
  mod, finish, originFeatMessage,
} = form;

/** The slots the character has now: the class level it took set them. */
const slots = computed(() => (savedMember.value?.spell_slots ?? []).filter((s) => s.max > 0));

// Reuse the same ASI logic to compute displayed scores on the summary card.
function isStructuredAsi(asi: Record<string, number | string> | null | undefined): boolean {
  if (!asi) return true;
  if ("description" in asi) return false;
  return Object.values(asi).every(v => typeof v === "number");
}

const asiIsStructured = computed(() =>
  isStructuredAsi(selectedSpecies.value?.ability_score_increases) &&
  isStructuredAsi(selectedSubrace.value?.ability_score_increases),
);

const racialBonusMap = computed((): Partial<Record<AbilityKey, number>> => {
  if (!asiIsStructured.value || asiMode.value !== "bonus") return {};
  const abilityKeyMap: Record<string, AbilityKey> = {
    str: "str", dex: "dex", con: "con", int: "int", wis: "wis", cha: "cha",
    strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha",
  };
  const map: Partial<Record<AbilityKey, number>> = {};
  const addAsi = (asi: Record<string, number | string>) => {
    for (const [k, v] of Object.entries(asi)) {
      const fk = abilityKeyMap[k.toLowerCase()];
      if (fk && typeof v === "number") map[fk] = (map[fk] ?? 0) + v;
    }
  };
  const base = selectedSpecies.value?.ability_score_increases;
  if (base && !("description" in base)) addAsi(base);
  const sub = selectedSubrace.value?.ability_score_increases;
  if (sub && !("description" in sub)) addAsi(sub);
  return map;
});

function displayScore(key: AbilityKey): number {
  return f[key] + (racialBonusMap.value[key] ?? 0);
}

function totalMod(key: AbilityKey): number {
  return mod(displayScore(key));
}
</script>

<template>
  <AskAdvisorShell
    advisor="encounter-difficulty"
    title="Encounter difficulty"
    :headline="advice.headline"
    :working="advice.working"
    :apply-label="null"
  >
    <template #answer>
      <div v-if="advice.bar" class="mt-1.5 flex flex-col gap-1">
        <div class="relative h-3 overflow-hidden rounded-sm bg-muted" role="img" :aria-label="advice.bar.description" data-testid="advisor-xp-bar">
          <div :class="['h-full', fillClass]" :style="{ width: `${advice.bar.fillPct}%` }" data-testid="advisor-xp-fill" />
          <span v-for="tick in advice.bar.ticks" :key="tick.label" class="absolute inset-y-0 w-px bg-foreground/60" :style="{ left: `${tick.pct}%` }" />
        </div>
        <div class="relative h-4" aria-hidden="true">
          <span v-for="tick in advice.bar.ticks" :key="tick.label" class="absolute -translate-x-1/2 text-label text-muted-foreground" :style="{ left: `${tick.pct}%` }">{{ tick.label }}</span>
        </div>
      </div>
    </template>

    <div class="flex flex-col gap-1.5">
      <span class="text-eyebrow uppercase text-muted-foreground">Party</span>
      <p v-if="!party.length" class="text-caption text-muted-foreground italic">No heroes yet. Add one below.</p>
      <div v-for="hero in party" :key="hero.key" class="flex items-center gap-2" data-testid="advisor-hero">
        <span class="min-w-0 flex-1 truncate text-body">{{ hero.label }}</span>
        <AppSelect v-model.number="hero.level" size="sm" :aria-label="`${hero.label} level`">
          <option v-for="n in LEVELS" :key="n" :value="n">Level {{ n }}</option>
        </AppSelect>
        <AppButton variant="ghost" size="icon-xs" :icon="IconClose" icon-size="xs" :aria-label="`Remove ${hero.label}`" @click="removeHero(hero.key)" />
      </div>
      <AppButton variant="link" size="inline-xs" :icon="IconAdd" label="Add a hero" class="self-start" data-testid="advisor-add-hero" @click="addHero" />
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-eyebrow uppercase text-muted-foreground">Creatures</span>
      <EntityCombobox
        v-model="pick"
        :options="pickable"
        placeholder="Add a creature…"
        data-testid="advisor-creature-pick"
        @update:model-value="onPick"
      />
      <div v-for="row in creatures" :key="row.id" class="flex items-center gap-2" data-testid="advisor-creature">
        <div class="min-w-0 flex-1">
          <p class="truncate text-body">{{ row.name }}</p>
          <p class="text-caption text-muted-foreground">{{ creatureXpLine(row.cr) }}</p>
        </div>
        <div class="flex items-center rounded-md border border-border">
          <AppButton variant="ghost" size="icon-xs" :aria-label="`One fewer ${row.name}`" :icon="IconMinus" icon-size="xs" @click="step(row.id, -1)" />
          <span class="w-6 text-center text-heading-sm font-bold" data-testid="advisor-creature-count">{{ row.count }}</span>
          <AppButton variant="ghost" size="icon-xs" :aria-label="`One more ${row.name}`" :icon="IconAdd" icon-size="xs" @click="step(row.id, 1)" />
        </div>
        <AppButton variant="ghost" size="icon-xs" :icon="IconClose" icon-size="xs" :aria-label="`Remove ${row.name}`" @click="removeCreature(row.id)" />
      </div>
    </div>

    <p class="text-caption text-muted-foreground">
      Counts the creatures and heroes here. Allies, companions and traps are on an encounter's own Difficulty section. Nothing here changes the party or the encounter.
    </p>
  </AskAdvisorShell>
</template>

<script setup lang="ts">
/**
 * The Encounter difficulty advisor card (#1449 round 5, frame 05): a party and a list of creatures in, Easy to Deadly out,
 * with the XP budget bar. The maths is `calculateDifficulty` (via `adviseEncounter`), the same one the encounter page and
 * the Encounters list use. Read-only on purpose: an encounter has no field to apply a difficulty to, so the card starts
 * from the encounter's creatures and the campaign's party and lets the DM try "what if" counts and levels, writing
 * nothing back to the party or the encounter. Opened from the shelf it starts with no creatures.
 */
import { computed, ref, watch } from "vue";
import { useAdvisorTarget } from "@/ai/ask/useAdvisorTarget";
import AskAdvisorShell from "@/components/ask/AskAdvisorShell.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import type { AskItem } from "@/composables/ask/askItems";
import { useMonsterIndex } from "@/composables/monsters/useMonsterIndex";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useAllCampaignCharacterClasses } from "@/composables/party/useCharacterClasses";
import { ADVICE_FILL, adviseEncounter, creatureXpLine, mergeCreatures, type AdviceCreature, type EncounterAdviceContext } from "@/lib/ask/encounterAdvice";
import { advisorMeta } from "@/lib/ask/askAdvisor";
import { IconAdd, IconClose, IconMinus } from "@/lib/icons";
import { fightLevel } from "@/lib/party/classLabel";

const props = defineProps<{ item: Extract<AskItem, { kind: "advisor" }> }>();

const LEVELS = Array.from({ length: 20 }, (_, i) => i + 1);

const { start } = useAdvisorTarget<never, EncounterAdviceContext>(advisorMeta("encounter-difficulty").fillerId, () => props.item.target);

const creatures = ref<AdviceCreature[]>(mergeCreatures(start()?.creatures ?? []));

// The party starts from the campaign's active heroes once both reads have landed, and is the DM's after that.
interface Hero { key: number; label: string; level: number }
const { data: members } = useActiveParty();
const { data: classes } = useAllCampaignCharacterClasses();
const party = ref<Hero[]>([]);
let nextKey = 0;
let seeded = false;
watch(
  [members, classes],
  ([m, c]) => {
    if (seeded || !m || !c) return;
    seeded = true;
    party.value = m.map((member) => ({
      key: nextKey++,
      label: member.name,
      level: Math.min(20, fightLevel(c.filter((row) => row.party_member_id === member.id))),
    }));
  },
  { immediate: true },
);
function addHero() {
  seeded = true;
  party.value.push({ key: nextKey, label: `Hero ${nextKey + 1}`, level: party.value.at(-1)?.level ?? 1 });
  nextKey += 1;
}
function removeHero(key: number) {
  seeded = true;
  party.value = party.value.filter((h) => h.key !== key);
}

const { data: index } = useMonsterIndex();
const pickable = computed(() => (index.value ?? []).map((m) => ({ id: m.id, name: m.name })));
const pick = ref("");
function onPick(id: string) {
  if (!id) return;
  pick.value = "";
  const existing = creatures.value.find((c) => c.id === id);
  if (existing) {
    existing.count += 1;
    return;
  }
  const monster = index.value?.find((m) => m.id === id);
  if (monster) creatures.value.push({ id, name: monster.name, cr: monster.challenge_rating, count: 1 });
}
function step(id: string, by: 1 | -1) {
  const row = creatures.value.find((c) => c.id === id);
  if (!row) return;
  row.count = Math.max(1, row.count + by);
}
function removeCreature(id: string) {
  creatures.value = creatures.value.filter((c) => c.id !== id);
}

const advice = computed(() => adviseEncounter(creatures.value, party.value.map((h) => h.level)));
const fillClass = computed(() => (advice.value.difficulty ? ADVICE_FILL[advice.value.difficulty.label] : ""));
</script>

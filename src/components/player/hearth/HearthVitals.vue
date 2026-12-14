<template>
  <HearthSection title="Vitals">
    <!-- Most players hold a tablet: every control here is 44px under a finger (#1437 y2). -->
    <div class="flex flex-col gap-3 pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_input]:min-h-11">
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div class="flex items-baseline gap-1.5" :aria-label="`Hit points ${hp.current} of ${hp.max}`">
          <span class="hearth-num" :class="hp.textClass">{{ hp.current }}</span>
          <span class="text-body text-muted-foreground" :title="hp.tip">/ {{ hp.max }} HP</span>
          <span v-if="hp.temp > 0" class="text-label text-tone-info">+{{ hp.temp }} temp</span>
        </div>
        <div class="ml-auto flex gap-2">
          <AppButton variant="tinted" size="md" tone="danger" emphasis="soft" label="− Damage" :aria-expanded="entryOpen && intent === 'damage'" @click="openEntry('damage')" />
          <AppButton variant="tinted" size="md" tone="success" emphasis="soft" label="+ Heal" :aria-expanded="entryOpen && intent === 'heal'" @click="openEntry('heal')" />
        </div>
      </div>
      <p v-if="wildshape" class="text-label text-muted-foreground">As {{ wildshape.beast_name }}</p>

      <div
        class="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        :aria-valuenow="hp.current"
        aria-valuemin="0"
        :aria-valuemax="hp.max"
        aria-label="Hit points"
      >
        <div class="flex h-full">
          <div class="h-full transition-all" :class="hp.barClass" :style="{ width: `${hp.pct}%` }" />
          <div v-if="hp.tempPct > 0" class="h-full bg-tone-info" :style="{ width: `${hp.tempPct}%` }" />
        </div>
      </div>

      <Transition v-bind="drawerTransition()">
        <div v-show="entryOpen">
          <PlayerHpControls ref="controls" :member="member" :wildshape="wildshape ?? undefined" :intent="intent" @applied="entryOpen = false" />
        </div>
      </Transition>

      <dl class="grid grid-cols-4 gap-2">
        <div v-for="s in stats" :key="s.label" class="flex flex-col items-center" :title="s.title">
          <dd class="hearth-num-sm">{{ s.value }}</dd>
          <span v-if="s.note" class="text-label text-muted-foreground">{{ s.note }}</span>
          <dt class="text-eyebrow text-muted-foreground">{{ s.label }}</dt>
        </div>
      </dl>

      <div v-if="member.conditions.length || activeEffectsOf(member).length" class="flex flex-wrap items-center gap-1.5">
        <PlayerConditions :member="member" effects="detail" @roll="emit('roll', $event)" />
      </div>

      <!-- Beside the conditions, so a player sees why a roll has disadvantage (#1437 y2). -->
      <PlayerRollModeControl flat :creature="rolls.creature()" :rulings="dmRulingsOf(member)" :shown="ROLL_TARGETS" />

      <RouterLink :to="{ name: 'play-character' }" class="-mb-2 inline-flex min-h-11 items-center gap-1 self-start text-eyebrow text-primary hover:underline">
        Full character sheet <IconChevronRight class="h-3.5 w-3.5" aria-hidden="true" />
      </RouterLink>
    </div>
  </HearthSection>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from "vue";
import { RouterLink } from "vue-router";
import { IconChevronRight } from "@/lib/icons";
import HearthSection from "./HearthSection.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import PlayerConditions from "@/components/player/PlayerConditions.vue";
import PlayerHpControls from "@/components/player/PlayerHpControls.vue";
import PlayerRollModeControl from "@/components/player/PlayerRollModeControl.vue";
import type { RollToastResult } from "@/components/common/feedback/RollToast.vue";
import type { CharacterRolls } from "@/composables/party/characterRolls";
import { dmRulingsOf } from "@/rules/dmRulings";
import type { DisadvantageTarget } from "@/rules/rollModeNotes";
import { activeEffectsOf } from "@/rules/activeEffects";
import { drawerTransition } from "@/lib/motion";
import { useMemberVitals } from "@/composables/party/useMemberVitals";
import type { PartyMember } from "@/types/party.types";

/**
 * Hit points, the four numbers read at the table, conditions and the roll mode
 * they bear on, as short as the frame draws it so Attacks follow on the same
 * phone screen. The amount entry opens from "− Damage" or "+ Heal". Damage, heal
 * and temp HP go through `PlayerHpControls`, the sheet's own control, so Wild
 * Shape, death saves and concentration saves behave exactly as they do there.
 */
const { member, rolls } = defineProps<{ member: PartyMember; rolls: CharacterRolls }>();
const emit = defineEmits<{ roll: [result: RollToastResult] }>();

/** What the Hearth rolls, so the control names only the conditions that matter here. */
const ROLL_TARGETS = ["attack rolls", "ability checks"] as const satisfies readonly DisadvantageTarget[];

const { wildshape, armorClass, initiative, speed, passivePerception, hp } = useMemberVitals(() => member);

const entryOpen = ref(false);
const intent = ref<"damage" | "heal">("damage");
const controls = useTemplateRef("controls");
/** The same button again closes the entry; the other one turns it over. */
async function openEntry(next: "damage" | "heal") {
  entryOpen.value = !(entryOpen.value && intent.value === next);
  intent.value = next;
  if (!entryOpen.value) return;
  await nextTick();
  controls.value?.focus();
}

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const stats = computed<{ label: string; value: string; note?: string; title?: string }[]>(() => [
  { label: "AC", value: String(armorClass.value) },
  { label: "Init", value: signed(initiative.value) },
  { label: "Speed", value: speed.value.walk, ...(speed.value.others === null ? {} : { note: speed.value.others }), title: speed.value.tip },
  { label: "Passive", value: String(passivePerception.value) },
]);
</script>

<style scoped>
.hearth-num {
  font-family: "Cinzel", Georgia, serif;
  font-size: 2.5rem;
  font-weight: 700;
  line-height: 1;
}

.hearth-num-sm {
  margin: 0;
  font-family: "Cinzel", Georgia, serif;
  font-size: 1.25rem;
  font-weight: 700;
  line-height: 1.2;
}
</style>

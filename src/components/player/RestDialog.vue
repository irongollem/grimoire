<template>
  <AppModal
    :open="mode !== null"
    size="sm"
    @close="$emit('close')"
  >
    <ModalHeader
      :title="mode === 'short' ? 'Short Rest' : 'Long Rest'"
      :icon="mode === 'short' ? IconMoon : IconSun"
      tone="primary"
    />

    <!-- Body -->
    <!-- Scrolls because the shell caps the panel at the viewport where the old
         hand-rolled panel overflowed it: a long rest lists every resource it
         restores, so the Sleep button must stay reachable on a short screen. -->
    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
      <!-- HP bar -->
      <div class="space-y-1">
        <div class="flex items-baseline justify-between">
          <span
            class="text-label-lg text-muted-foreground"
            >HP</span
          >
          <span class="text-heading-sm font-bold" :class="hpColor">
            {{ previewHp }}
            <span
              class="text-caption text-muted-foreground font-normal"
              >/ {{ memberHp.max }}</span
            >
          </span>
        </div>
        <div class="h-1.5 w-full rounded-full bg-muted overflow-hidden">
          <div
            class="h-full rounded-full transition-all"
            :class="hpBarColor"
            :style="{ width: `${previewHpPct}%` }"
          />
        </div>
      </div>

      <!-- Hit dice section -->
      <div
        class="rounded-lg border border-border bg-muted/20 p-3 space-y-2"
      >
        <div class="flex items-center justify-between">
          <span
            class="text-label-lg font-semibold text-muted-foreground"
            >HIT DICE</span
          >
          <span class="text-label-lg text-foreground">
            <template v-if="classesReady">
              {{ remainingAfterSpend }} / {{ hitDiceTotal }}
              <span v-if="hitDie" class="text-muted-foreground">(d{{ hitDie }})</span>
            </template>
            <template v-else>…</template>
          </span>
        </div>
        <p v-if="classesError" class="text-caption text-destructive">
          Your classes could not be loaded, so your hit dice are unknown. Close this and try again.
        </p>

        <!-- Short rest: spend dice -->
        <template v-if="mode === 'short'">
          <div v-if="hitDie" class="flex items-center gap-2">
            <AppButton
              variant="tinted"
              tone="primary"
              emphasis="soft"
              size="sm"
              class="flex-1"
              :disabled="
                remainingAfterSpend <= 0 || previewHp >= memberHp.max
              "
              :label="`Roll d${hitDie} (${abilityModifier(props.member.con)})`"
              @click="rollHitDie"
            />
          </div>

          <!-- Roll history -->
          <div v-if="rolls.length" class="flex flex-wrap gap-1">
            <span
              v-for="(roll, i) in rolls"
              :key="i"
              class="text-label px-1.5 py-0.5 rounded bg-elven-green/15 text-elven-green border border-elven-green/30"
              >+{{ roll }}</span
            >
            <span
              class="text-label px-1.5 py-0.5 rounded bg-elven-green/10 text-elven-green/80 border border-elven-green/20"
            >
              = {{ totalHealing }} hp healed
            </span>
          </div>

          <!-- Inside the short-rest branch: a sibling here would take the
               long-rest v-else below as its own. -->
          <p v-if="(member.wildshapes_used ?? 0) > 0" class="flex items-center gap-1.5 text-caption text-muted-foreground">
            <span class="text-elven-green">✓</span>
            {{ wildShapeRules.shortRestRegain === 1 ? "One Wild Shape use restored" : "Wild Shape uses restored" }}
          </p>
        </template>

        <!-- Long rest: show dice recovery -->
        <template v-else>
          <p class="text-caption text-muted-foreground italic">
            You regain {{ diceRecovered }} expended hit
            {{ diceRecovered === 1 ? "die" : "dice" }} after sleeping.
          </p>
        </template>
      </div>

      <!-- Long rest summary -->
      <div
        v-if="mode === 'long'"
        class="space-y-1 text-caption text-muted-foreground"
      >
        <p class="flex items-center gap-1.5">
          <span class="text-elven-green">✓</span> Full HP restored
        </p>
        <p
          v-if="hasShortRestResources || hasLongRestResources"
          class="flex items-center gap-1.5"
        >
          <span class="text-elven-green">✓</span> All class resources
          restored
        </p>
        <p v-if="hasSpellSlots" class="flex items-center gap-1.5">
          <span class="text-elven-green">✓</span> All spell slots restored
        </p>
        <p class="flex items-center gap-1.5">
          <span class="text-elven-green">✓</span> Innate spell uses restored
        </p>
        <p v-if="(member.wildshapes_used ?? 0) > 0 || member.wildshape_state" class="flex items-center gap-1.5">
          <span class="text-elven-green">✓</span> Wild Shape uses restored
        </p>
        <p class="flex items-center gap-1.5">
          <span class="text-elven-green">✓</span> Death saves cleared
        </p>
        <p v-if="exhaustionLevel > 0" class="flex items-center gap-1.5">
          <span class="text-elven-green">✓</span> Exhaustion eases to level {{ exhaustionLevel - 1 }}
        </p>
      </div>
    </div>

    <!-- Footer -->
    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5">
      <AppButton
        variant="subtle"
        size="sm"
        label="Cancel"
        @click="$emit('close')"
      />
      <AppButton
        variant="primary"
        size="sm"
        :label="mode === 'short' ? 'Finish Rest' : 'Sleep'"
        :disabled="!canConfirm"
        @click="confirm"
      />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { IconMoon, IconSun } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";
import { useMemberHpMax } from "@/composables/party/useHpMax";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { levelsSpent } from "@/lib/party/classLabel";
import { useClassHitDice } from "@/composables/party/useClassHitDice";
import { abilityModifier } from "@/lib/utils";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { getExhaustionLevel, setExhaustionLevel } from "@/rules/conditions";
import type { DieSize } from "@/lib/dice/dice";
import { useWildshapeDruid } from "@/composables/player/useWildshapeDruid";

const props = defineProps<{
  member: PartyMember;
  mode: "short" | "long" | null;
  effectiveSpellSlots: { level: number; max: number; used: number }[];
}>();

// The edition decides how much a short rest gives back.
const { rules: wildShapeRules } = useWildshapeDruid(
  computed(() => props.member.id),
  () => props.member,
);

const emit = defineEmits<{
  close: [];
  confirm: [update: PartyMemberUpdate];
}>();

const { data: characterClasses, error: classesError } = useCharacterClasses(computed(() => props.member.id));
// The hit dice total is the levels spent on the class rows, so it is unknown
// until they arrive: a rest confirmed before then would write 0 hit dice.
const classesReady = computed(() => characterClasses.value !== undefined);
const { hitDieOf } = useClassHitDice(characterClasses);

// ── Hit dice ──────────────────────────────────────────────────────────────────

// The primary class row's pinned definition decides the die. A classless
// character (no rows) has none, so there is nothing to roll.
const hitDie = computed(() => {
  const rows = characterClasses.value ?? [];
  const row = rows.find((candidate) => candidate.is_primary) ?? rows[0];
  return row ? hitDieOf(row) : null;
});
const conMod = computed(() => Math.floor((props.member.con - 10) / 2));
// One hit die per level spent on a class, not per character level: an unspent level has no die.
const hitDiceTotal = computed(() => levelsSpent(characterClasses.value));
const hitDiceRemaining = computed(
  () => props.member.hit_dice_remaining ?? hitDiceTotal.value,
);

// Dice recovered on long rest = floor(level / 2), min 1
const diceRecovered = computed(() =>
  Math.min(
    hitDiceTotal.value - hitDiceRemaining.value, // can't exceed spent dice
    Math.max(1, Math.floor(hitDiceTotal.value / 2)),
  ),
);

// ── Short rest roll state ─────────────────────────────────────────────────────

const rolls = ref<number[]>([]);
// The dialog stays mounted between rests, so a short rest's rolls were still
// here when the long rest opened and its hit-dice line counted them again.
watch(() => props.mode, () => { rolls.value = []; });

const totalHealing = computed(() => rolls.value.reduce((s, r) => s + r, 0));
const diceSpent = computed(() => rolls.value.length);
const remainingAfterSpend = computed(
  () => hitDiceRemaining.value - diceSpent.value,
);

const { promptRoll } = usePromptedRoll();

async function rollHitDie() {
  if (!hitDie.value) return;
  const r = await promptRoll({
    counts: { [hitDie.value as DieSize]: 1 },
    modifier: conMod.value,
    label: `Hit Die (1d${hitDie.value}+${conMod.value})`,
    silent: true,
  });
  if (r) rolls.value.push(Math.max(1, r.total));
}

// ── HP preview ────────────────────────────────────────────────────────────────

// The maximum a rest heals up to is the rules' answer, not the stored number. A long rest first lowers Exhaustion, so it heals to the
// maximum the character will have then (a 2014 level 4 is halved, the level 3 it falls to is not).
const { hp: ownHp, hpWith } = useMemberHpMax(() => props.member);
const afterRestConditions = computed(() =>
  props.mode === "long" && exhaustionLevel.value > 0 ? setExhaustionLevel(props.member.conditions, exhaustionLevel.value - 1) : props.member.conditions,
);
const memberHp = computed(() => (props.mode === "long" ? hpWith(afterRestConditions.value) : ownHp.value));

// A rest writes current hit points from the maximum, so it waits for the features and gear that make it, as for the class rows.
const canConfirm = computed(() => classesReady.value && memberHp.value.known);

const previewHp = computed(() => {
  if (props.mode === "long") return memberHp.value.max;
  return Math.min(
    memberHp.value.max,
    memberHp.value.current + totalHealing.value,
  );
});

const previewHpPct = computed(() =>
  memberHp.value.max === 0
    ? 0
    : Math.min(100, (previewHp.value / memberHp.value.max) * 100),
);

const hpColor = computed(() => {
  const p = previewHpPct.value;
  if (p <= 0) return "text-destructive";
  if (p < 33) return "text-destructive";
  if (p < 66) return "text-ink-caution";
  return "text-elven-green";
});

const hpBarColor = computed(() => {
  const p = previewHpPct.value;
  if (p <= 0) return "bg-muted-foreground/40";
  if (p < 33) return "bg-destructive";
  if (p < 66) return "bg-tone-caution";
  return "bg-elven-green";
});

// ── Resource checks ───────────────────────────────────────────────────────────

const hasShortRestResources = computed(() =>
  Object.values(props.member.class_resources ?? {}).some(
    (r) => r.rest === "short",
  ),
);
const hasLongRestResources = computed(() =>
  Object.values(props.member.class_resources ?? {}).some(
    (r) => r.rest === "long",
  ),
);
const exhaustionLevel = computed(() => getExhaustionLevel(props.member.conditions));
const hasSpellSlots = computed(() => props.effectiveSpellSlots.length > 0);

// ── Confirm ───────────────────────────────────────────────────────────────────

function confirm() {
  if (!canConfirm.value) return;
  const update: PartyMemberUpdate = {};
  if (props.mode === "short") {
    // HP from hit dice
    if (totalHealing.value > 0) {
      update.current_hp = Math.min(
        memberHp.value.max,
        memberHp.value.current + totalHealing.value,
      );
    }
    // Hit dice spent
    update.hit_dice_remaining = remainingAfterSpend.value;

    // Spell slots and class resources are restored server-side by
    // useTakeSpellcastingRest (RestButtons.onRestConfirm) — not emitted here.

    // Wild Shape on a short rest: every use back under 2014, one under 2024.
    const used = props.member.wildshapes_used ?? 0;
    update.wildshapes_used = wildShapeRules.value.shortRestRegain === "all" ? 0 : Math.max(0, used - wildShapeRules.value.shortRestRegain);
  } else {
    // Long rest — restore everything
    update.current_hp = memberHp.value.max;
    update.temp_hp = 0;
    update.death_save_successes = 0;
    update.death_save_failures = 0;
    update.hit_dice_remaining = Math.min(
      hitDiceTotal.value,
      hitDiceRemaining.value + diceRecovered.value,
    );

    // All class resources and spell slots are restored server-side by
    // useTakeSpellcastingRest (RestButtons.onRestConfirm) — not emitted here.

    // Wild Shape: revert active form and reset uses
    update.wildshapes_used = 0;
    update.wildshape_state = null;

    // Exhaustion: long rest reduces level by 1 (SRD 5e)
    if (exhaustionLevel.value > 0) {
      update.conditions = setExhaustionLevel(props.member.conditions, exhaustionLevel.value - 1);
    }
  }

  emit("confirm", update);
}
</script>

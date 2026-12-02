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
              <template v-if="pools.length > 1">
                <span v-for="(pool, i) in pools" :key="pool.rowId">
                  <template v-if="i > 0">, </template>{{ leftAfter(pool) }} / {{ pool.total }}<template v-if="pool.die"> d{{ pool.die }}</template>
                </span>
              </template>
              <template v-else>
                {{ remainingAfterSpend }} / {{ hitDiceTotal }}
                <span v-if="singleDie" class="text-muted-foreground">(d{{ singleDie }})</span>
              </template>
            </template>
            <template v-else>…</template>
          </span>
        </div>
        <p v-if="classesError" class="text-caption text-destructive">
          Your classes could not be loaded, so your hit dice are unknown. Close this and try again.
        </p>

        <!-- Short rest, or a long one under Slow Natural Healing: spend dice -->
        <template v-if="spendsDice">
          <div v-if="rollable.length" class="flex items-center gap-2">
            <AppButton
              v-for="pool in rollable"
              :key="pool.rowId"
              variant="tinted"
              tone="primary"
              emphasis="soft"
              size="sm"
              class="flex-1"
              :disabled="leftAfter(pool) <= 0 || previewHp >= memberHp.max"
              :label="rollLabel(pool)"
              @click="rollHitDie(pool)"
            />
          </div>

          <!-- Roll history -->
          <div v-if="rolls.length" class="flex flex-wrap gap-1">
            <span
              v-for="(roll, i) in rolls"
              :key="i"
              class="text-label px-1.5 py-0.5 rounded bg-elven-green/15 text-elven-green border border-elven-green/30"
              >+{{ roll.value }}</span
            >
            <span
              class="text-label px-1.5 py-0.5 rounded bg-elven-green/10 text-elven-green/80 border border-elven-green/20"
            >
              = {{ totalHealing }} hp healed
            </span>
          </div>

        </template>

        <p v-if="mode === 'short' && (member.wildshapes_used ?? 0) > 0" class="flex items-center gap-1.5 text-caption text-muted-foreground">
          <span class="text-elven-green">✓</span>
          {{ wildShapeRules.shortRestRegain === 1 ? "One Wild Shape use restored" : "Wild Shape uses restored" }}
        </p>

        <!-- Long rest: show dice recovery -->
        <p v-if="mode === 'long'" class="text-caption text-muted-foreground italic">
          You regain {{ diceRecovered }} expended hit
          {{ diceRecovered === 1 ? "die" : "dice" }} after sleeping.
        </p>
      </div>

      <!-- Long rest summary -->
      <div
        v-if="mode === 'long'"
        class="space-y-1 text-caption text-muted-foreground"
      >
        <p v-if="slowHealing" class="flex items-center gap-1.5">
          You regain no hit points from the rest itself.
        </p>
        <p v-else class="flex items-center gap-1.5">
          <span class="text-elven-green">✓</span> Full HP restored
        </p>
        <p
          v-if="hasSpentResources"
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

  <!-- What the rest gave back to the magic items carried: the rest is taken (and this dialog closed) before the server says. -->
  <AppModal :open="recharged !== undefined && recharged.length > 0" size="sm" @close="$emit('doneRecharged')">
    <ModalHeader title="Items recharged" :icon="IconWand" tone="primary" />
    <ul class="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-1 text-body text-foreground">
      <li v-for="row in recharged" :key="row.id" class="flex items-center gap-1.5">
        <span class="text-elven-green">✓</span> {{ formatItemRecharged(row) }}
      </li>
    </ul>
    <div class="flex shrink-0 justify-end gap-2 px-5 pb-5">
      <AppButton variant="primary" size="sm" label="Done" @click="$emit('doneRecharged')" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { IconMoon, IconSun, IconWand } from '@/lib/icons';
import { formatItemRecharged, type ItemRecharged } from "@/rules/items/itemRules";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";
import { useMemberHpMax } from "@/composables/party/useHpMax";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { hitDicePools, longRestHitDice, type HitDicePool } from "@/rules/hitDicePools";
import { useClassHitDice } from "@/composables/party/useClassHitDice";
import { abilityMod } from "@/rules/abilityScore";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { getExhaustionLevel, setExhaustionLevel } from "@/rules/conditions";
import type { DieSize } from "@/lib/dice/dice";
import { useIsRuleEnabled } from "@/composables/rules/useOptionalRules";
import { useWildshapeDruid } from "@/composables/player/useWildshapeDruid";

const props = defineProps<{
  member: PartyMember;
  mode: "short" | "long" | null;
  effectiveSpellSlots: { level: number; max: number; used: number }[];
  /** What the rest gave back to carried magic items, once it has been taken; nothing to show when empty or absent. */
  recharged?: ItemRecharged[];
}>();

// The edition decides how much a short rest gives back.
const { rules: wildShapeRules } = useWildshapeDruid(
  computed(() => props.member.id),
  () => props.member,
);

const emit = defineEmits<{
  close: [];
  /** The list of recharged items has been read. */
  doneRecharged: [];
  /**
   * What the rest changes on the character, the hit dice rolled by class row id (a short rest; none on a long one), and how much it
   * heals. The hit points themselves are worked out once the rest is taken: it can move a tracker that changes the maximum.
   */
  confirm: [update: PartyMemberUpdate, hitDice: Record<string, number>, healing: number | "full"];
}>();

const { data: characterClasses, error: classesError } = useCharacterClasses(computed(() => props.member.id));
// The hit dice total is the levels spent on the class rows, so it is unknown
// until they arrive: a rest confirmed before then would write 0 hit dice.
const classesReady = computed(() => characterClasses.value !== undefined);
const { hitDieOf } = useClassHitDice(characterClasses);

// ── Hit dice ──────────────────────────────────────────────────────────────────

// Each class row has its own die and its own dice left (`hitDicePools`): a Fighter / Wizard rolls a d10 or a d6, and each spends
// from its own row. A row whose definition has not loaded has no die to roll, and a classless character has no rows at all.
const hitDice = computed(() => hitDicePools(characterClasses.value ?? [], hitDieOf));
const pools = computed(() => hitDice.value.pools);
const rollable = computed(() => pools.value.filter((pool) => pool.die !== null && pool.total > 0));
const singleDie = computed(() => (pools.value.length === 1 ? pools.value[0].die : null));
// The Constitution in effect (an Amulet of Health raises what a hit die heals).
const { scoresOf } = useMemberScores();
const conMod = computed(() => abilityMod(scoresOf(props.member).con));
// One hit die per level spent on a class, not per character level: an unspent level has no die.
const hitDiceTotal = computed(() => hitDice.value.total);

// Slow Natural Healing (DMG): a long rest heals nothing by itself, and its hit dice are spent as a short rest's are. The database reads the
// same rule (`take_spellcasting_rest`), so a dice list it is not owed is refused there.
const slowHealing = useIsRuleEnabled("slow_natural_healing");
const spendsDice = computed(() => props.mode === "short" || (props.mode === "long" && slowHealing.value));

// ── Short rest roll state ─────────────────────────────────────────────────────

const rolls = ref<{ rowId: string; value: number }[]>([]);
// The dialog stays mounted between rests, so a short rest's rolls were still
// here when the long rest opened and its hit-dice line counted them again.
watch(() => props.mode, () => { rolls.value = []; });

const totalHealing = computed(() => rolls.value.reduce((s, r) => s + r.value, 0));
/** The dice rolled this rest, by class row id: what the rest spends. */
const spentByRow = computed(() => {
  const spent: Record<string, number> = {};
  for (const roll of rolls.value) spent[roll.rowId] = Object.hasOwn(spent, roll.rowId) ? spent[roll.rowId] + 1 : 1;
  return spent;
});
const leftAfter = (pool: HitDicePool) => pool.left - (Object.hasOwn(spentByRow.value, pool.rowId) ? spentByRow.value[pool.rowId] : 0);
const remainingAfterSpend = computed(() => hitDice.value.left - rolls.value.length);

// A long rest gives back what the character's OWN edition says (2024 all, 2014 half the total), never more than was spent.
// Under Slow Natural Healing the dice are spent first, so what they leave is what the rest gives back from.
const diceRecovered = computed(() => longRestHitDice(props.member.ruleset, { total: hitDiceTotal.value, left: remainingAfterSpend.value }));

const { promptRoll } = usePromptedRoll();

const rollLabel = (pool: HitDicePool) =>
  `Roll d${pool.die}${pools.value.length > 1 ? ` ${pool.className}` : ""} (${conMod.value >= 0 ? `+${conMod.value}` : conMod.value})`;

async function rollHitDie(pool: HitDicePool) {
  if (pool.die === null) return;
  const r = await promptRoll({
    counts: { [pool.die as DieSize]: 1 },
    modifier: conMod.value,
    label: `Hit Die (1d${pool.die}+${conMod.value})`,
    silent: true,
  });
  if (r) rolls.value.push({ rowId: pool.rowId, value: Math.max(1, r.total) });
}

// ── HP preview ────────────────────────────────────────────────────────────────

// The maximum a rest heals up to is the rules' answer, not the stored number. A long rest first lowers Exhaustion, so it heals to the
// maximum the character will have then (a 2014 level 4 is halved, the level 3 it falls to is not).
const { hp: ownHp, hpWith } = useMemberHpMax(() => props.member);
const afterRestConditions = computed(() =>
  props.mode === "long" && exhaustionLevel.value > 0 ? setExhaustionLevel(props.member.conditions, exhaustionLevel.value - 1) : props.member.conditions,
);
const memberHp = computed(() => (props.mode === "long" ? hpWith(afterRestConditions.value) : ownHp.value));

// What is healed is written from the maximum, so it waits for the features and gear that make it, as for the class rows.
const canConfirm = computed(() => classesReady.value && memberHp.value.known);

const previewHp = computed(() => {
  if (props.mode === "long" && !slowHealing.value) return memberHp.value.max;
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

// A long rest gives back every use spent, whichever rest each one comes back on, so the line is for a character that spent any (an entry exists only while something is spent).
const hasSpentResources = computed(() => Object.keys(props.member.resources_used).length > 0);
const exhaustionLevel = computed(() => getExhaustionLevel(props.member.conditions));
const hasSpellSlots = computed(() => props.effectiveSpellSlots.length > 0);

// ── Confirm ───────────────────────────────────────────────────────────────────

function confirm() {
  if (!canConfirm.value) return;
  const update: PartyMemberUpdate = {};
  if (props.mode === "short") {
    // Spell slots and class resources are restored server-side by
    // useTakeSpellcastingRest (RestButtons.onRestConfirm) — not emitted here.

    // Wild Shape on a short rest: every use back under 2014, one under 2024.
    const used = props.member.wildshapes_used ?? 0;
    update.wildshapes_used = wildShapeRules.value.shortRestRegain === "all" ? 0 : Math.max(0, used - wildShapeRules.value.shortRestRegain);
  } else {
    // Long rest — restore everything
    update.temp_hp = 0;
    update.death_save_successes = 0;
    update.death_save_failures = 0;
    // The hit dice come back in the database, by the edition's rule.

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

  // Only the dice heal on a short rest, and on a long one under Slow Natural Healing; any other long rest heals in full.
  if (spendsDice.value) emit("confirm", update, spentByRow.value, totalHealing.value);
  else emit("confirm", update, {}, "full");
}
</script>

<template>
  <!-- ── Hide action / hidden state ────────────────────────────────────────── -->
  <!-- Take the Hide action (rolls Dexterity (Stealth) + marks the Hidden
       condition), and shows at a glance whether you're currently hidden.
       Attacking auto-reveals you (usePlayerAttacks). -->
  <div
    class="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 transition-colors"
    :class="isHidden ? 'border-primary/50 bg-primary/10' : 'border-border bg-card'"
  >
    <div class="flex items-center gap-2.5 min-w-0">
      <component
        :is="isHidden ? IconHide : IconReveal"
        class="h-4 w-4 shrink-0"
        :class="isHidden ? 'text-primary' : 'text-muted-foreground'"
      />
      <div class="min-w-0">
        <p class="text-body font-semibold" :class="isHidden ? 'text-primary' : 'text-foreground'">
          {{ isHidden ? "Hidden" : "Hide" }}
        </p>
        <p class="text-caption text-muted-foreground leading-snug">
          {{ isHidden
            ? hiddenCaption
            : hideInstruction }}
        </p>
      </div>
    </div>
    <AppButton
      v-if="!isHidden"
      variant="subtle"
      fill="muted"
      size="md"
      class="shrink-0"
      :disabled="hiding"
      :tooltip="hideShown.title ?? 'Take the Hide action'"
      v-roll-mode="(mode: RollMode | null) => takeHideAction(mode)"
    >
      <IconHide class="h-3.5 w-3.5 text-muted-foreground" />
      <span class="text-label-lg text-foreground">Hide</span>
      <span class="text-label-lg " :class="hideShown.total >= 0 ? 'text-elven-green' : 'text-destructive'">
        {{ signedNum(hideShown.total) }}
      </span>
      <span v-if="hideShown.badge" class="text-label text-ink-caution">{{ hideShown.badge }}</span>
    </AppButton>
    <AppButton
      v-else
      variant="tinted"
      tone="primary"
      emphasis="soft"
      size="md"
      class="shrink-0"
      :icon="IconReveal"
      label="Reveal"
      tooltip="Step out of hiding"
      :disabled="hiding"
      @click="revealSelf"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconHide, IconReveal } from "@/lib/icons";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useHiddenCondition } from "@/composables/player/useHiddenCondition";
import type { AttackRollEvent } from "@/composables/player/usePlayerAttacks";
import { rollHint, type CharacterRolls } from "@/composables/party/characterRolls";
import { hideOutcome, HIDE_DC_2024 } from "@/rules/hide";
import { hasCondition } from "@/rules/conditions";
import { signedNum } from "@/rules/weaponAttack";
import { useToast } from "@/composables/useToast";
import type { PartyMember } from "@/types/party.types";

const { member, rolls } = defineProps<{
  member: PartyMember;
  /** The character's d20 answers: the Stealth check asks them, conditions and features included. */
  rolls: CharacterRolls;
}>();
const emit = defineEmits<{ roll: [result: AttackRollEvent] }>();

const { promptRoll } = usePromptedRoll();
const toast = useToast();
const { markHidden, clearHidden } = useHiddenCondition(() => member);

// ── Hide action ───────────────────────────────────────────────────────────────
// The Hide action rolls Dexterity (Stealth) — an ability *check*, so it asks the
// engine for a check, not an attack. On a completed roll the
// character is marked with the "Hidden" condition (a shared, DM-visible chip);
// making any attack clears it again (usePlayerAttacks).
const hideShown = computed(() => {
  const answer = rolls.check("dex", "stealth");
  return { total: answer.modifier, ...rollHint(answer) };
});
const isHidden = computed(() => hasCondition(member.conditions, "Hidden"));
const hiding = ref(false);
const characterRuleset = computed(() => member.ruleset);

// The Stealth total rides on the Hidden condition itself (#1021 row 13), so the DM's map, the AI table and a later search
// read it too; it is shown beside "Hidden" so a 2014 DM can set it against Perception.
const hiddenStealth = computed(() => member.conditions.find((c) => c.name === "Hidden")?.stealth ?? null);
const hiddenCaption = computed(() => {
  const unless = "Attacking or making noise reveals you.";
  return hiddenStealth.value === null ? `You are unseen. ${unless}` : `Stealth ${hiddenStealth.value}. ${unless}`;
});
const hideInstruction = computed(() =>
  characterRuleset.value === "2024"
    ? `Roll Dexterity (Stealth) against DC ${HIDE_DC_2024} to slip out of sight.`
    : "Roll Dexterity (Stealth). Your DM compares it with what others notice.",
);

async function takeHideAction(override: RollMode | null = null) {
  if (hiding.value) return;
  hiding.value = true;
  try {
    // The class rows decide the features that join the roll; it waits for them rather than score short.
    await rolls.settled();
    // Every source of advantage or disadvantage and the player's pick go in undecided: the dice rules cancel them once.
    const answer = rolls.check("dex", "stealth");
    const args = rolls.args(answer, answer.base, override);
    const result = await promptRoll({ counts: { 20: 1 }, label: "Hide · Dexterity (Stealth)", ...args });
    if (!result) return; // physical-dice prompt cancelled — don't mark hidden
    const kept = result.breakdown.find((d) => !d.dropped)!;
    emit("roll", { label: result.label, dice: kept.val, modifier: result.modifier, total: result.total });
    const outcome = hideOutcome(result.total, characterRuleset.value);
    toast.info(outcome.message);
    if (!outcome.hidden) return;
    await markHidden(result.total);
  } finally {
    hiding.value = false;
  }
}

async function revealSelf() {
  if (hiding.value) return;
  hiding.value = true;
  try {
    await clearHidden();
  } finally {
    hiding.value = false;
  }
}
</script>

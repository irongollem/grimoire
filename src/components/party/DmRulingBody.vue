<template>
  <div class="flex flex-col gap-3 p-3">
    <div v-if="current.length" class="flex flex-col gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-2">
      <div v-for="ruling in current" :key="ruling.id" class="flex items-center justify-between gap-2">
        <p class="text-body text-foreground">{{ summary(ruling) }}</p>
        <AppButton
          variant="subtle"
          size="sm"
          label="Remove"
          :aria-label="`Remove ${summary(ruling)}`"
          :disabled="isEnding"
          class="min-h-11 shrink-0 md:min-h-0"
          @click="remove(ruling.id)"
        />
      </div>
    </div>
    <SegmentedControl v-model="mode" :options="MODES" block aria-label="Advantage or disadvantage" />
    <SegmentedControl v-model="until" :options="UNTILS" block aria-label="How long it lasts" />
    <AppInput v-model="reason" placeholder="High ground on the cart" maxlength="120" aria-label="Reason" />
    <p class="text-caption text-muted-foreground" data-testid="ruling-preview">{{ preview }}</p>
    <AppButton variant="primary" label="Grant" block :loading="isGranting" class="min-h-11 md:min-h-0" @click="grant" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { useEndActiveEffect } from "@/composables/party/useParty";
import { useGrantRollRuling } from "@/composables/party/useRollRulings";
import { useRuleset } from "@/composables/rules/useRuleset";
import { useToast } from "@/composables/useToast";
import type { D20Creature } from "@/rules/d20";
import { dmRulingsOf, type DmRuling, type RulingMode } from "@/rules/dmRulings";
import { rulingPreview } from "@/rules/dmRulingPreview";
import { ruleExtrasOf } from "@/rules/ruleEffects";
import type { PartyMember } from "@/types/party.types";

/**
 * The inside of the DM's Ruling panel (#1437 t11), the same in the popover and the sheet: what is already ruled, the choice, the reason,
 * and the engine's own answer to "what would the next check be with this". `creature` is the character as a roll sees it; without it the
 * preview is built from the conditions and rule effects the row carries.
 */
const { member, creature } = defineProps<{ member: PartyMember; creature?: D20Creature }>();
const emit = defineEmits<{ close: [] }>();

const MODES = [
  { value: "advantage", label: "Advantage" },
  { value: "disadvantage", label: "Disadvantage" },
] as const;
const UNTILS = [
  { value: "next_roll", label: "On the next d20 roll" },
  { value: "dismissed", label: "Until I remove it" },
] as const;

const mode = ref<RulingMode>("advantage");
const until = ref<"next_roll" | "dismissed">("next_roll");
const reason = ref("");

const { ruleset } = useRuleset();
const toast = useToast();
const { mutateAsync: grantRuling, isPending: isGranting } = useGrantRollRuling();
const { mutateAsync: endEffect, isPending: isEnding } = useEndActiveEffect();

const current = computed(() => dmRulingsOf(member));
const rolled = computed<D20Creature>(() => creature ?? { conditions: member.conditions, ...ruleExtrasOf(member.rule_effects) });
const preview = computed(() => rulingPreview({ name: member.name, mode: mode.value, creature: rolled.value, ruleset: ruleset.value }));

function summary(ruling: DmRuling): string {
  const word = ruling.mode === "advantage" ? "Advantage" : "Disadvantage";
  const when = ruling.ends === "next_roll" ? "on the next d20 roll" : "until removed";
  return ruling.reason === null ? `${word} ${when}` : `${word} ${when} (${ruling.reason})`;
}

async function grant(): Promise<void> {
  try {
    await grantRuling({ memberId: member.id, mode: mode.value, until: until.value, reason: reason.value });
    reason.value = "";
    emit("close");
  } catch (error) {
    toast.error(toast.fromError(error));
  }
}

async function remove(effectId: string): Promise<void> {
  try {
    await endEffect({ memberId: member.id, effectId });
  } catch (error) {
    toast.error(toast.fromError(error));
  }
}
</script>

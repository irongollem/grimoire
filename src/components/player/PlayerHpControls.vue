<template>
  <!-- The amount box and the buttons that change hit points. Shared by the
       sheet's header and the strip that follows the player down the page, so
       the two cannot drift. Sized for a thumb: AppButton/AppInput `md` carry the
       44px floor on a phone and relax from md up. -->
  <div class="flex flex-wrap items-center gap-1.5">
    <AppInput
      ref="amountInput"
      v-model.number="hpInput"
      type="number"
      tone="muted"
      :size="controlSize"
      align="center"
      min="0"
      placeholder="0"
      aria-label="Amount"
      class="w-16"
      @keydown="blockInvalidChars"
      @keydown.enter="applyIntent"
      @focus="($event.target as HTMLInputElement).select()"
    />
    <AppButton v-if="intent !== 'heal'" variant="tinted" :size="controlSize" tone="danger" emphasis="soft" label="Damage" @click="applyDamage" />
    <AppButton v-if="intent !== 'damage'" variant="tinted" :size="controlSize" tone="success" emphasis="soft" label="Heal" @click="applyHeal" />
    <AppButton v-if="!compact" variant="tinted" :size="controlSize" tone="info" emphasis="soft" label="Temp" @click="applyTempHp" />
    <!-- A hit on someone at 0 HP is a death save failure, two from a critical hit: it matters only here. -->
    <AppCheckbox v-if="hitsDyingBody && !compact && intent !== 'heal'" v-model="criticalHit" size="sm" label-role="label" label="Critical hit" class="whitespace-nowrap" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, useTemplateRef } from "vue";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useConcentration } from "@/composables/party/useConcentration";
import { sameConditions } from "@/rules/conditions";
import { betterTempHp, formHpPools } from "@/rules/hitPoints";
import { ownPools } from "@/rules/hpMax";
import { HP_MAX_UNKNOWN, useMemberHpMax } from "@/composables/party/useHpMax";
import { damageOutcome, describeDamageOutcome, healingOutcome } from "@/rules/dying";
import { useToast } from "@/composables/useToast";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";
import type { WildshapeState } from "@/types/encounter.types";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { useBelow } from "@/composables/useBreakpoint";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { count } from "@/lib/usage/usageBuffer";

const { member, wildshape, compact = false, intent } = defineProps<{
  member: PartyMember;
  wildshape?: WildshapeState;
  /** The strip's short form: no Temp button and no critical-hit box. */
  compact?: boolean;
  /** The entry opened for one thing (the Hearth's "− Damage" / "+ Heal"): only that button and Temp, and Enter applies it. */
  intent?: "damage" | "heal";
}>();
/** An amount was taken to be written, so an entry opened for it can close. */
const emit = defineEmits<{ applied: [] }>();

// 44px on a phone; the DM tracker's own size from md up, where the header's
// column is narrow and the pointer or an iPad thumb has room to spare.
const control = useBelow("md");
const controlSize = computed(() => (control.value ? "md" : "sm"));
const toast = useToast();
const { mutateAsync: updateMember } = useUpdatePartyMember();
const { concentrationAfterDamage } = useConcentration();

const hpInput = ref<number | null>(null);
const amountInput = useTemplateRef("amountInput");
defineExpose({ focus: () => amountInput.value?.focus() });
function applyIntent() {
  if (intent === "damage") void applyDamage();
  else if (intent === "heal") void applyHeal();
}

function blockInvalidChars(e: KeyboardEvent) {
  if (["+", "-", "e", "E", ".", ","].includes(e.key)) e.preventDefault();
}

/**
 * The amount box as whole hit points, emptying the box. Keys alone cannot keep
 * a fraction or a sign out (a paste or a phone's number pad gets past
 * `blockInvalidChars`), and "1.5" reached the database as an integer column's
 * 400: the damage was lost with no word to the player.
 */
function takeHpAmount(): number | null {
  const amount = Math.trunc(Number(hpInput.value));
  hpInput.value = null;
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

// The hit point maximum is the rules' answer, not the stored number: a heal stops at it and massive damage is measured against it.
const { hp: memberHp, readyToWrite } = useMemberHpMax(() => member);
const hpPools = computed(() => formHpPools(ownPools(member, memberHp.value.max), wildshape));
const criticalHit = ref(false);
/** The critical-hit choice shows only for a character at 0 HP and not in a beast form. */
const hitsDyingBody = computed(() => member.current_hp <= 0 && !wildshape);
const dyingInput = computed(() => ({
  pools: hpPools.value,
  saves: { successes: member.death_save_successes, failures: member.death_save_failures },
  conditions: member.conditions,
}));

/** The typed amount once the maximum is known; when it cannot be, the amount goes back in the box and nothing is written. */
async function takeWritableAmount(): Promise<number | null> {
  const amount = takeHpAmount();
  if (amount === null) return null;
  if (await readyToWrite()) {
    emit("applied");
    return amount;
  }
  hpInput.value = amount;
  toast.error(HP_MAX_UNKNOWN);
  return null;
}

async function applyDamage() {
  const dmg = await takeWritableAmount();
  if (dmg === null) return;
  const critical = hitsDyingBody.value && criticalHit.value;
  criticalHit.value = false;

  // Temp HP, beast form and own HP, then death at 0 HP: shared with the
  // encounter runner and DM tracker so every side agrees.
  const out = damageOutcome(dyingInput.value, { amount: dmg, critical });
  const update: PartyMemberUpdate = { current_hp: out.current_hp };
  if (out.temp_hp !== member.temp_hp) update.temp_hp = out.temp_hp;
  if (wildshape) {
    // A 2024 form has no beast pool: it stays until the character drops to 0.
    if (out.reverted) update.wildshape_state = null;
    else if (out.beast_hp !== null) update.wildshape_state = { ...wildshape, beast_hp: out.beast_hp };
  }
  if (out.saves.successes !== member.death_save_successes) update.death_save_successes = out.saves.successes;
  if (out.saves.failures !== member.death_save_failures) update.death_save_failures = out.saves.failures;
  if (!sameConditions(out.conditions, member.conditions)) update.conditions = out.conditions;
  await updateMember({ id: member.id, update });
  count("action", "sheet_damage");
  const message = describeDamageOutcome(member.name, dmg, out.outcome);
  if (message) toast.info(message);

  await concentrationAfterDamage(member, dmg, out.current_hp);
}
async function applyHeal() {
  const val = await takeWritableAmount();
  if (val === null) return;
  const out = healingOutcome(dyingInput.value, val);
  if (out.outcome === "healing-refused-dead") {
    toast.info(`${member.name} is dead. Healing cannot bring them back. Only the DM can.`);
    return;
  }
  if (wildshape && out.beast_hp !== null) {
    await updateMember({ id: member.id, update: {
      wildshape_state: { ...wildshape, beast_hp: out.beast_hp },
    }});
    count("action", "sheet_heal");
    return;
  }
  const update: PartyMemberUpdate = { current_hp: out.current_hp };
  // Healing from 0 ends the dying condition (5e): clear the death saves and
  // Unconscious so a later drop to 0 starts fresh.
  if (out.outcome === "revived-by-healing") {
    update.death_save_successes = 0;
    update.death_save_failures = 0;
    update.conditions = out.conditions;
  }
  await updateMember({ id: member.id, update });
  count("action", "sheet_heal");
}
async function applyTempHp() {
  const amount = takeHpAmount();
  if (amount === null) return;
  emit("applied");
  // Temp HP doesn't stack — a smaller new source never replaces a bigger pool.
  await updateMember({ id: member.id, update: { temp_hp: betterTempHp(member.temp_hp, amount) } });
}
</script>

<template>
  <div class="flex flex-wrap items-center" :class="density === 'compact' ? 'gap-1' : 'gap-2'">
    <template v-if="density === 'compact'">
      <AppButton
        variant="tinted"
        tone="danger"
        emphasis="soft"
        size="sm"
        :icon="IconMinus"
        :aria-label="`Damage ${member.name}`"
        @click="damage(1)"
      />
      <AppInput
        v-model.number="amount"
        type="number"
        min="0"
        placeholder="Amt"
        tone="filled"
        size="body-xs"
        align="center"
        :block="false"
        class="w-11"
        :aria-label="`Hit point amount for ${member.name}`"
      />
      <AppButton
        variant="tinted"
        tone="success"
        emphasis="soft"
        size="sm"
        :icon="IconAdd"
        :aria-label="`Heal ${member.name}`"
        @click="heal(1)"
      />
      <AppButton
        variant="tinted"
        tone="info"
        emphasis="soft"
        size="sm"
        label="Temp"
        :aria-label="`Temp HP for ${member.name}`"
        @click="addTemp"
      />
    </template>
    <template v-else>
      <AppInput
        v-model.number="amount"
        type="number"
        min="0"
        placeholder="Amt"
        tone="filled"
        size="body-xs"
        align="center"
        :block="false"
        class="w-16"
      />
      <AppButton variant="tinted" size="sm" label="Damage" tone="danger" emphasis="soft" @click="damage()" />
      <AppButton variant="tinted" size="sm" label="Heal" tone="success" emphasis="soft" @click="heal()" />
      <AppButton variant="tinted" size="sm" label="+Temp" tone="info" emphasis="soft" @click="addTemp" />
    </template>
    <!-- Damage to someone at 0 HP is a death save failure, two from a critical hit. -->
    <AppCheckbox v-if="hitsDyingBody" v-model="criticalHit" size="sm" label-role="label" label="Critical hit" />
  </div>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { useHeroHp } from "@/composables/party/useHeroHp";
import { IconAdd, IconMinus } from "@/lib/icons";
import type { PartyMember } from "@/types/party.types";

const { member, density = "card" } = defineProps<{ member: PartyMember; density?: "card" | "compact" }>();

const { amount, criticalHit, hitsDyingBody, damage, heal, addTemp } = useHeroHp(() => member);
</script>

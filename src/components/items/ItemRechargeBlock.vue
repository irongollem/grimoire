<template>
  <div class="flex flex-col gap-2" data-testid="item-recharge">
    <span class="text-eyebrow text-muted-foreground">Recharge</span>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label class="flex flex-col gap-1">
        <span class="text-caption text-muted-foreground">Comes back</span>
        <AppSelect :model-value="model?.when ?? ''" tone="muted" size="body" weight="normal" block data-testid="item-recharge-when" @update:model-value="setWhen(String($event))">
          <option value="">Never</option>
          <option v-for="t in RECHARGE_TIMES" :key="t" :value="t">{{ WHEN_LABELS[t] }}</option>
        </AppSelect>
      </label>
      <div v-if="model" class="flex flex-col gap-1">
        <span class="text-caption text-muted-foreground">How many charges</span>
        <AppCheckbox :model-value="model.regain === 'all'" label="All of them" label-role="caption" data-testid="item-recharge-all" @update:model-value="setAll($event)" />
        <AppInput
          v-if="model.regain !== 'all'"
          :model-value="model.regain"
          placeholder="1d6+1 or 3"
          tone="muted"
          size="body"
          data-testid="item-recharge-regain"
          @update:model-value="setRegain(String($event))"
        />
      </div>
    </div>
    <p v-if="problem" role="alert" class="text-caption text-destructive">{{ problem }}</p>
    <AppCheckbox
      v-if="model"
      :model-value="model.destroy_on_last === true"
      label="May be destroyed when the last charge is spent"
      label-role="caption"
      data-testid="item-recharge-destroy"
      @update:model-value="setDestroy($event)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { isMember } from "@/rules/features/parsePrimitives";
import { itemRechargeProblem } from "@/rules/items/itemRules";
import { RECHARGE_TIMES, type ItemRecharge, type RechargeTime } from "@/types/itemRules.types";

/**
 * When an item's spent charges come back and how many (#1403), as the structured value the rules read: a time, "all" or dice or a
 * whole number, and whether the last charge can destroy it. `null` is an item that does not recharge. The owner of the draft
 * asks `itemRechargeProblem` too, so an unreadable amount is not saved.
 */
const model = defineModel<ItemRecharge | null>({ required: true });

const WHEN_LABELS: Record<RechargeTime, string> = { dawn: "At dawn", dusk: "At dusk", short_rest: "On a short rest", long_rest: "On a long rest" };

const problem = computed(() => itemRechargeProblem(model.value));

function setWhen(value: string) {
  if (!isMember(RECHARGE_TIMES, value)) {
    model.value = null;
    return;
  }
  model.value = { ...(model.value ?? { regain: "all" }), when: value };
}

function setAll(all: boolean) {
  if (model.value) model.value = { ...model.value, regain: all ? "all" : "" };
}

function setRegain(regain: string) {
  if (model.value) model.value = { ...model.value, regain: regain.trim() };
}

function setDestroy(on: boolean) {
  if (!model.value) return;
  const { destroy_on_last: _was, ...rest } = model.value;
  model.value = on ? { ...rest, destroy_on_last: true } : rest;
}
</script>

<template>
  <div class="sticky top-0 z-10 flex flex-col gap-2 rounded-lg border border-border bg-card px-3 py-2 shadow-sm">
    <div class="flex flex-wrap items-center gap-2">
      <span aria-live="polite" class="text-label-lg text-foreground">{{ targets.length }} selected</span>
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
        aria-label="Damage or healing amount"
      />
      <AppButton variant="tinted" tone="danger" emphasis="soft" size="sm" label="Damage" :disabled="cannotHit" @click="damage" />
      <AppButton variant="tinted" tone="success" emphasis="soft" size="sm" label="Heal" :disabled="cannotHit" @click="heal" />
      <AppSelect v-model="picked" size="sm" aria-label="Condition to add">
        <option value="">Condition…</option>
        <option v-for="name in CONDITION_CHOICES" :key="name" :value="name">{{ name }}</option>
      </AppSelect>
      <AppButton variant="outline" size="sm" label="Add condition" :disabled="blocked || !picked" @click="addCondition" />
      <div class="ml-auto flex items-center gap-2">
        <AppButton variant="ghost" size="sm" label="Clear" :disabled="!targets.length" @click="emit('clear')" />
        <AppButton variant="ghost" size="sm" label="Done" @click="emit('stop')" />
      </div>
    </div>
    <!-- Who made the save against this hit -->
    <div v-if="hit && targets.length" class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Saved, takes half">
      <span class="text-caption text-muted-foreground">Saved, takes half:</span>
      <AppButton
        v-for="target in targets"
        :key="target.id"
        variant="tinted"
        tone="info"
        :emphasis="saved.has(target.id) ? 'solid' : 'outline'"
        size="xs"
        shape="pill"
        :label="target.name"
        :aria-pressed="saved.has(target.id)"
        @click="toggleSaved(target.id)"
      />
    </div>
    <p v-if="disabledReason" class="text-caption text-muted-foreground">{{ disabledReason }}</p>
  </div>
</template>

<script setup lang="ts">
/**
 * The actions for several creatures at once (#1437): damage (with who saved), healing and a condition. Presentational, so
 * the party page and the encounter runner share it; the caller owns the selection and does the writing.
 */
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { CONDITIONS, SPELL_EFFECT_CONDITIONS } from "@/rules/conditions";

const CONDITION_CHOICES: readonly string[] = [...CONDITIONS, ...SPELL_EFFECT_CONDITIONS];

const { targets, busy = false, disabledReason } = defineProps<{
  targets: { id: string; name: string }[];
  busy?: boolean;
  /** Why nothing can be written right now; set, every action is off and the reason is shown. */
  disabledReason?: string;
}>();

const emit = defineEmits<{
  damage: [hit: { amount: number; savedIds: string[] }];
  heal: [amount: number];
  condition: [name: string];
  clear: [];
  stop: [];
}>();

// Empty until typed (an input cleared by hand holds null).
const amount = ref<number | null>(null);
const picked = ref("");
const saved = ref(new Set<string>());

/** The typed amount in whole hit points; 0 while there is nothing to deal. */
const hit = computed(() => Math.max(0, Math.trunc(amount.value ?? 0)));
const blocked = computed(() => busy || !!disabledReason || !targets.length);
const cannotHit = computed(() => blocked.value || !hit.value);

// Someone who is unticked does not stay "saved" for the next time they are ticked.
watch(
  () => targets.map((t) => t.id),
  (ids) => {
    saved.value = new Set(ids.filter((id) => saved.value.has(id)));
  },
);

function toggleSaved(id: string) {
  const next = new Set(saved.value);
  if (!next.delete(id)) next.add(id);
  saved.value = next;
}

/** The box empties with the action, so a second press cannot repeat the hit. */
function spent(): number {
  const value = hit.value;
  amount.value = null;
  saved.value = new Set();
  return value;
}

function damage() {
  const savedIds = [...saved.value];
  emit("damage", { amount: spent(), savedIds });
}

function heal() {
  emit("heal", spent());
}

function addCondition() {
  emit("condition", picked.value);
  picked.value = "";
}
</script>

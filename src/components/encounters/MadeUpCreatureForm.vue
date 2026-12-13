<template>
  <form class="flex flex-col gap-3 rounded-md border border-primary/50 bg-card p-3" @submit.prevent="add">
    <h3 class="text-label-lg font-semibold text-primary">Make it now</h3>

    <label class="flex flex-col gap-1">
      <span :class="LABEL">Name</span>
      <AppInput :model-value="name" data-testid="made-up-name" @update:model-value="set('name', $event)" />
    </label>

    <div class="grid grid-cols-3 gap-2">
      <label class="flex min-w-0 flex-col gap-1">
        <span :class="LABEL">As tough as</span>
        <AppSelect :model-value="cr" block data-testid="made-up-cr" @update:model-value="setCr">
          <option v-for="value in MADE_UP_CRS" :key="value" :value="value">CR {{ value }}</option>
        </AppSelect>
      </label>
      <label class="flex min-w-0 flex-col gap-1">
        <span :class="LABEL">AC</span>
        <AppInput :model-value="fields.ac" inputmode="numeric" data-testid="made-up-ac" @update:model-value="set('ac', $event)" />
      </label>
      <label class="flex min-w-0 flex-col gap-1">
        <span :class="LABEL">HP</span>
        <AppInput :model-value="fields.hp" inputmode="numeric" data-testid="made-up-hp" @update:model-value="set('hp', $event)" />
      </label>
    </div>

    <div class="grid grid-cols-[2fr_1fr_2fr] gap-2">
      <label class="flex min-w-0 flex-col gap-1">
        <span :class="LABEL">Attack</span>
        <AppInput :model-value="fields.attack" data-testid="made-up-attack" @update:model-value="set('attack', $event)" />
      </label>
      <label class="flex min-w-0 flex-col gap-1">
        <span :class="LABEL">To hit</span>
        <AppInput :model-value="fields.toHit" data-testid="made-up-to-hit" @update:model-value="set('toHit', $event)" />
      </label>
      <label class="flex min-w-0 flex-col gap-1">
        <span :class="LABEL">Damage</span>
        <AppInput :model-value="fields.damage" data-testid="made-up-damage" @update:model-value="set('damage', $event)" />
      </label>
    </div>
    <p v-if="!damageReadable" role="alert" class="text-caption text-destructive">Damage is dice or a number, like 2d6+3.</p>

    <SegmentedControl :model-value="kind" :options="ATTACK_KINDS" size="xs" block @update:model-value="setKind" />

    <p class="text-caption italic text-muted-foreground">
      Filled from what a CR {{ cr }} creature usually has. Change any of it, or nothing.
    </p>

    <AppButton
      v-if="campaign.isAiEnabled"
      variant="outline"
      size="sm"
      class="self-start"
      :icon="IconGenerate"
      label="Ask the Familiar for a match"
      @click="askFamiliar"
    />

    <div class="flex flex-wrap items-center gap-4">
      <label class="flex items-center gap-2">
        <span :class="LABEL">How many</span>
        <AppInput v-model="count" type="number" min="1" max="20" align="center" :block="false" class="w-16" data-testid="made-up-count" />
      </label>
      <label class="flex items-center gap-2">
        <span :class="LABEL">Initiative</span>
        <AppInput v-model="initiative" inputmode="numeric" placeholder="roll" align="center" :block="false" class="w-20" data-testid="made-up-initiative" />
      </label>
    </div>
    <p v-if="howMany === null" role="alert" class="text-caption text-destructive">How many is a whole number, 1 or more.</p>
    <p v-if="Number.isNaN(rolled)" role="alert" class="text-caption text-destructive">Initiative is a whole number, or blank to roll.</p>

    <div>
      <AppCheckbox v-model="save" :disabled="inTestRun" label="Also save it to the bestiary" data-testid="made-up-save" />
      <p v-if="inTestRun" class="mt-1 text-caption text-muted-foreground">A test run saves nothing, so this stays off.</p>
    </div>

    <AppButton
      type="submit"
      variant="primary"
      size="md"
      class="self-end"
      :disabled="!draft"
      :loading="saving"
      label="Add to the fight"
    />
  </form>
</template>

<script setup lang="ts">
/**
 * "Make it now" (#1437): the creature the DM invents when the spawn search finds nothing. Prefilled from what a
 * creature of the chosen CR usually has; a field the DM has typed in is never refilled.
 */
import { computed, onUnmounted, reactive, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import { markEdited, type AiProvenance } from "@/ai/provenance";
import { useAiUseGate } from "@/composables/ai/useAiUseGate";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { useCreateMonster } from "@/composables/monsters/useMonsters";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useToast } from "@/composables/useToast";
import { IconGenerate } from "@/lib/icons";
import { MADE_UP_CRS, madeUpMonsterInsert, typicalForCr, type MadeUpDraft } from "@/rules/fight/madeUpCreature";
import { useCampaignStore } from "@/stores/campaign";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useMadeUpDraftStore } from "@/stores/ui/madeUpDraft";
import type { DamageType } from "@/types/damage.types";

const { query, factionId } = defineProps<{
  /** What the DM searched for: the name until they change it. */
  query: string;
  factionId: string;
}>();
const emit = defineEmits<{ added: [] }>();

const LABEL = "text-label-lg font-semibold text-muted-foreground";
const ATTACK_KINDS: SegmentedOption<MadeUpDraft["attack"]["kind"]>[] = [
  { value: "melee", label: "Melee" },
  { value: "ranged", label: "Ranged" },
];

const store = useEncounterRunStore();
const campaign = useCampaignStore();
const madeUp = useMadeUpDraftStore();
const testRun = useTestRun();
const toast = useToast();
const { ensureAiNotice } = useAiUseGate();
const { ruleset } = useTableRuleset();
const createMonster = useCreateMonster();

type Field = "name" | "ac" | "hp" | "attack" | "toHit" | "damage";

function titleCase(text: string): string {
  return text.trim().replace(/\S+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1));
}

function fieldsOf(d: Omit<MadeUpDraft, "name">) {
  return {
    ac: String(d.ac),
    hp: String(d.hp),
    attack: d.attack.name,
    toHit: d.attack.toHit < 0 ? String(d.attack.toHit) : `+${d.attack.toHit}`,
    damage: d.attack.damage,
  };
}

const cr = ref("2");
const name = ref(titleCase(query));
const fields = reactive(fieldsOf(typicalForCr(cr.value)));
const damageType = ref<DamageType>(typicalForCr(cr.value).attack.damageType);
const kind = ref<MadeUpDraft["attack"]["kind"]>(typicalForCr(cr.value).attack.kind);
/** Set when the Familiar named this creature; goes to the bestiary row if the DM keeps it. */
const provenance = ref<AiProvenance | null>(null);
const edited = new Set<Field>();
const count = ref<string | number>(1);
const initiative = ref("");
const save = ref(false);
const saving = ref(false);

function set(field: Field, value: string | null | undefined) {
  provenance.value = markEdited(provenance.value);
  edited.add(field);
  if (field === "name") name.value = value ?? "";
  else fields[field] = value ?? "";
}

function setCr(value: string) {
  provenance.value = markEdited(provenance.value);
  cr.value = value;
}

function setKind(value: MadeUpDraft["attack"]["kind"]) {
  provenance.value = markEdited(provenance.value);
  kind.value = value;
}

watch(
  () => query,
  (q) => {
    if (!edited.has("name")) name.value = titleCase(q);
  },
);

watch(cr, (value) => {
  const typical = fieldsOf(typicalForCr(value));
  for (const key of ["ac", "hp", "attack", "toHit", "damage"] as const) {
    if (!edited.has(key)) fields[key] = typical[key];
  }
});

const inTestRun = computed(() => testRun.active());

const wholeNumber = (text: string | number, min: number) => {
  const value = Number(text);
  return String(text).trim() !== "" && Number.isInteger(value) && value >= min ? value : null;
};

// Initiative left blank is null (roll it); anything unreadable is NaN.
const rolled = computed(() => {
  const text = initiative.value.trim();
  if (text === "") return null;
  return Number.isInteger(Number(text)) ? Number(text) : NaN;
});
const howMany = computed(() => wholeNumber(count.value, 1));
const damageDice = computed(() => fields.damage.replace(/\s+/g, ""));
const damageReadable = computed(() => /^\d+(d\d+([+-]\d+)?)?$/.test(damageDice.value));

/** The creature as typed, or null while something in it cannot be read. */
const draft = computed<MadeUpDraft | null>(() => {
  const ac = wholeNumber(fields.ac, 0);
  const hp = wholeNumber(fields.hp, 1);
  const toHit = wholeNumber(fields.toHit, -20);
  if (!name.value.trim() || ac === null || hp === null || toHit === null) return null;
  if (!damageReadable.value) return null;
  return {
    name: name.value.trim(),
    cr: cr.value,
    ac,
    hp,
    attack: { name: fields.attack.trim() || "Attack", kind: kind.value, toHit, damage: damageDice.value, damageType: damageType.value },
  };
});

async function add() {
  const creature = draft.value;
  const many = howMany.value;
  const roll = rolled.value;
  if (!creature || many === null || Number.isNaN(roll) || saving.value) return;
  const faction = factionId;

  if (!save.value || inTestRun.value) {
    store.addMadeUp(creature, faction, many, roll);
    emit("added");
    return;
  }

  const campaignId = campaign.activeCampaignId;
  if (!campaignId) return;
  const runFor = store.encounterId;
  saving.value = true;
  try {
    const row = madeUpMonsterInsert(creature, campaignId, ruleset.value);
    const monster = await createMonster.mutateAsync(provenance.value ? { ...row, ai_provenance: provenance.value } : row);
    // The fight ended while the row was being written: nothing to add it to.
    if (store.encounterId !== runFor) return;
    store.availableMonsters.push(monster);
    store.addSavedMonster(monster, faction, many, roll);
    emit("added");
  } catch (error) {
    toast.error(toast.fromError(error, "Couldn't save that creature, so nothing was added."));
  } finally {
    saving.value = false;
  }
}

async function askFamiliar() {
  if (!(await ensureAiNotice())) return;
  madeUp.ask(name.value.trim() || titleCase(query), cr.value);
}

watch(
  () => madeUp.result,
  (result) => {
    if (!result) return;
    cr.value = result.cr;
    name.value = result.name;
    Object.assign(fields, fieldsOf(result));
    damageType.value = result.attack.damageType;
    kind.value = result.attack.kind;
    provenance.value = result.provenance;
    // What the Familiar wrote stands, as if typed: a later CR change does not overwrite it.
    for (const key of ["name", "ac", "hp", "attack", "toHit", "damage"] as const) edited.add(key);
    madeUp.clear();
  },
);

onUnmounted(() => madeUp.clear());
</script>

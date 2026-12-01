<template>
  <ItemEditorCard title="Weapon magic" hint="its own attacks, not the wielder's" :gap="3">
    <div class="flex flex-col gap-1">
      <span class="text-eyebrow text-muted-foreground">Enchantment</span>
      <SegmentedControl :model-value="presetValue" :options="PRESETS" size="sm" @update:model-value="choosePreset($event)" />
    </div>

    <div class="grid grid-cols-2 gap-3">
      <label class="flex flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Attack bonus</span>
        <AppInput :model-value="magic.attack ?? ''" type="number" min="-10" max="10" tone="filled" size="body" @update:model-value="setNumber('attack', $event)" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Damage bonus</span>
        <AppInput :model-value="magic.damage ?? ''" type="number" min="-10" max="10" tone="filled" size="body" @update:model-value="setNumber('damage', $event)" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Critical hit on</span>
        <AppSelect :model-value="magic.crit_from ?? 20" tone="filled" size="body" weight="normal" block @update:model-value="setCrit(Number($event))">
          <option :value="20">20</option>
          <option :value="19">19 or 20</option>
          <option :value="18">18 to 20</option>
        </AppSelect>
      </label>
      <AppCheckbox class="self-end" :model-value="magic.magical === true" label="Its damage is magical" label-role="caption" @update:model-value="setMagical($event === true)" />
    </div>

    <ListEditor :items="extras" item-label="Extra damage" add-label="Add extra damage" @add="update({ extra: [...extras, { label: 'Extra damage', dice: '1d6' }] })" @remove="removeExtra">
      <template #default="{ item: extra, index }">
        <div class="grid grid-cols-2 gap-3">
          <label class="flex flex-col gap-1">
            <span class="text-eyebrow text-muted-foreground">Name</span>
            <AppInput :model-value="extra.label" tone="filled" size="body" placeholder="e.g. Flames" @update:model-value="setExtra(index, { label: String($event) })" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-eyebrow text-muted-foreground">Dice</span>
            <AppInput :model-value="extra.dice" tone="filled" size="body" placeholder="e.g. 2d6" @update:model-value="setExtra(index, { dice: String($event) })" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-eyebrow text-muted-foreground">Damage type</span>
            <AppSelect :model-value="extra.type ?? ''" tone="filled" size="body" weight="normal" block @update:model-value="setExtra(index, { type: $event === '' ? undefined : ($event as DamageType) })">
              <option value="">Weapon's own</option>
              <option v-for="t in DAMAGE_TYPES" :key="t" :value="t">{{ t }}</option>
            </AppSelect>
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-eyebrow text-muted-foreground">Only against <span class="normal-case font-fell font-normal text-muted-foreground/60">(creature types, commas)</span></span>
            <AppInput :model-value="kindsText('against', index, extra)" tone="filled" size="body" placeholder="e.g. dragon, fiend" @update:model-value="setKinds('against', index, String($event))" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-eyebrow text-muted-foreground">Not against <span class="normal-case font-fell font-normal text-muted-foreground/60">(creature types, commas)</span></span>
            <AppInput :model-value="kindsText('not_against', index, extra)" tone="filled" size="body" placeholder="e.g. construct, undead" @update:model-value="setKinds('not_against', index, String($event))" />
          </label>
          <AppCheckbox :model-value="extra.on === 'natural_20'" label="On a natural 20" label-role="caption" @update:model-value="setExtra(index, { on: $event === true ? 'natural_20' : undefined })" />
          <AppCheckbox :model-value="extra.choice === true" label="The wielder chooses" label-role="caption" @update:model-value="setExtra(index, { choice: $event === true ? true : undefined })" />
        </div>
      </template>
    </ListEditor>

    <ul v-if="errors.length > 0" role="alert" class="list-disc list-inside text-caption text-destructive">
      <li v-for="e in errors" :key="e">{{ e }}</li>
    </ul>
  </ItemEditorCard>
</template>

<script setup lang="ts">
import { computed, reactive } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import ListEditor from "@/components/features/mechanics/ListEditor.vue";
import ItemEditorCard from "@/components/items/ItemEditorCard.vue";
import { DAMAGE_TYPES, type DamageType } from "@/types/damage.types";
import type { ItemMechanics, WeaponExtraDamage, WeaponMagic } from "@/types/itemRules.types";

/**
 * A weapon's own magic (#1359): a +1 to attack and damage, damage that counts as magical, a wider critical range and extra damage
 * (a Flame Tongue's fire, a Dragon Slayer's bane). It changes the attacks made with the item and nothing else the bearer does,
 * so it sits apart from the passive effects. Whatever is emptied is left out of `mechanics.weapon`, and an empty one leaves
 * `weapon` out, so a plain weapon saves as it was. `errors` are `parseItemMechanics`', computed by the owner of the draft.
 */
const { mechanics, errors = [] } = defineProps<{ mechanics: ItemMechanics; errors?: readonly string[] }>();
const emit = defineEmits<{ "update:mechanics": [value: ItemMechanics] }>();

const PRESETS = [
  { value: "0", label: "None" },
  { value: "1", label: "+1" },
  { value: "2", label: "+2" },
  { value: "3", label: "+3" },
];

const magic = computed<WeaponMagic>(() => (mechanics.weapon === undefined ? {} : mechanics.weapon));
const extras = computed<WeaponExtraDamage[]>(() => (magic.value.extra === undefined ? [] : magic.value.extra));
type KindsKey = "against" | "not_against";
// The text being typed in "Only against" and "Not against", per row: a comma just typed would otherwise vanish when the list is read back.
const typedKinds = reactive<Record<string, string>>({});

// +N lit only when attack and damage both say N and the damage is magical; anything else is a custom mix, which no segment claims.
const presetValue = computed(() => {
  const { attack, damage } = magic.value;
  if ((attack === undefined || attack === 0) && (damage === undefined || damage === 0)) return "0";
  return attack === damage && attack !== undefined && attack >= 1 && attack <= 3 && magic.value.magical === true ? String(attack) : "";
});

/** Writes the weapon magic with some keys changed, dropping every key that is emptied and `weapon` itself when nothing is left. */
function update(change: Partial<Record<keyof WeaponMagic, WeaponMagic[keyof WeaponMagic] | undefined>>) {
  const next: Record<string, unknown> = { ...magic.value, ...change };
  for (const key of Object.keys(next)) {
    const v = next[key];
    const empty = v === undefined || v === 0 || v === false || (Array.isArray(v) && v.length === 0) || (key === "crit_from" && v === 20);
    if (empty) delete next[key];
  }
  const { weapon: _dropped, ...rest } = mechanics;
  emit("update:mechanics", Object.keys(next).length === 0 ? rest : { ...rest, weapon: next as WeaponMagic });
}

function choosePreset(value: string) {
  const n = Number(value);
  if (n !== 0) return update({ attack: n, damage: n, magical: true });
  // "None" takes back what a preset gave, "magical" included. With no preset chosen it leaves a tick the DM set alone.
  update(presetValue.value === "0" ? { attack: undefined, damage: undefined } : { attack: undefined, damage: undefined, magical: undefined });
}

function setNumber(key: "attack" | "damage", value: unknown) {
  update({ [key]: String(value).trim() === "" ? undefined : Number(value) });
}

function setCrit(from: number) {
  update({ crit_from: from });
}

function setMagical(on: boolean) {
  update({ magical: on ? true : undefined });
}

function setExtra(index: number, change: Partial<Record<keyof WeaponExtraDamage, unknown>>) {
  update({
    extra: extras.value.map((e, i) => {
      if (i !== index) return e;
      const next: Record<string, unknown> = { ...e, ...change };
      for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
      return next as unknown as WeaponExtraDamage;
    }),
  });
}

function kindsText(key: KindsKey, index: number, extra: WeaponExtraDamage): string {
  const typed = typedKinds[`${key}:${index}`];
  if (typed !== undefined) return typed;
  const kinds = extra[key];
  return kinds === undefined ? "" : kinds.join(", ");
}

function setKinds(key: KindsKey, index: number, text: string) {
  typedKinds[`${key}:${index}`] = text;
  const kinds = text.split(",").map((k) => k.trim().toLowerCase()).filter((k) => k !== "");
  setExtra(index, { [key]: kinds.length === 0 ? undefined : kinds });
}

function removeExtra(index: number) {
  for (const key of Object.keys(typedKinds)) delete typedKinds[key];
  update({ extra: extras.value.filter((_, i) => i !== index) });
}
</script>

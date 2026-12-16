<template>
  <div class="flex flex-col gap-3">
    <p class="text-caption italic text-muted-foreground">
      Estimates a balanced level from the Dungeon Master's Guide's spell damage table and the published spells. It starts from what this spell's fields already say.
    </p>

    <div class="grid grid-cols-2 gap-3">
      <label class="flex min-w-0 flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">School of magic</span>
        <AppSelect v-model="school" tone="muted" size="body" weight="normal" block class="capitalize">
          <option v-for="s in SPELL_SCHOOLS" :key="s" :value="s" class="capitalize">{{ s }}</option>
        </AppSelect>
      </label>
      <label class="flex min-w-0 flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Main effect</span>
        <AppSelect v-model="adv.effectType" tone="muted" size="body" weight="normal" block>
          <option value="damage">Damage</option>
          <option value="healing">Healing / Restoration</option>
          <option value="control">Control (restrain, slow, etc.)</option>
          <option value="buff">Buff / Enhancement</option>
          <option value="utility">Utility / Exploration</option>
        </AppSelect>
      </label>
    </div>

    <!-- The school's design notes, the whole list, follow the School field above. -->
    <div v-if="schoolTip" class="flex flex-col gap-2 border border-border bg-muted/40 p-3" data-testid="advisor-spell-school-tips">
      <span class="text-eyebrow text-muted-foreground">{{ schoolTip.title }} design notes</span>
      <ul class="space-y-1">
        <li v-for="(tip, i) in schoolTip.tips" :key="i" class="flex gap-1.5 text-caption text-muted-foreground">
          <span class="shrink-0 text-primary/60">·</span>{{ tip }}
        </li>
      </ul>
    </div>

    <label v-if="adv.effectType !== 'damage' && adv.effectType !== 'healing'" class="flex flex-col gap-1">
      <span class="text-eyebrow text-muted-foreground">Effect intensity</span>
      <AppSelect v-model="adv.effectIntensity" tone="muted" size="body" weight="normal" block>
        <template v-if="adv.effectType === 'control'">
          <option value="weak">Weak: disadvantage, minor debuff (e.g. Bane)</option>
          <option value="moderate">Moderate: restrained, frightened, slow (e.g. Hold Person)</option>
          <option value="major">Major: stunned, incapacitated, banished (e.g. Hold Monster)</option>
          <option value="extreme">Extreme: dominated, paralysed, power word (e.g. Dominate Person)</option>
        </template>
        <template v-else-if="adv.effectType === 'buff'">
          <option value="weak">Weak: minor bonus, +d4 (e.g. Guidance)</option>
          <option value="moderate">Moderate: advantage, resistance (e.g. Bless, Shield)</option>
          <option value="major">Major: extra attack, flight, haste (e.g. Haste, Fly)</option>
          <option value="extreme">Extreme: extra action, immunity, resurrection</option>
        </template>
        <template v-else>
          <option value="weak">Minor: convenience, limited info (e.g. Prestidigitation)</option>
          <option value="moderate">Moderate: solves a problem category (e.g. Darkvision)</option>
          <option value="major">Major: teleportation, legend lore (e.g. Teleport)</option>
          <option value="extreme">World-altering: Wish, Gate level</option>
        </template>
      </AppSelect>
    </label>

    <div class="grid grid-cols-2 gap-3">
      <label v-if="adv.effectType === 'damage' || adv.effectType === 'healing'" class="flex min-w-0 flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">{{ adv.effectType === "damage" ? "Damage dice" : "Healing dice" }}</span>
        <DiceInput v-model="adv.damageDice" placeholder="e.g. 8d6 · 2d6 fire + 1d6 force · 3d8 + 5" size="body" />
        <span v-if="adv.damageDice" class="text-caption text-muted-foreground">Avg: {{ Math.round(parseDiceAvg(adv.damageDice)) }}</span>
      </label>
      <label class="flex min-w-0 flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Targeting</span>
        <AppSelect v-model="adv.targetingMode" tone="muted" size="body" weight="normal" block>
          <option value="self">Self only</option>
          <option value="single">Single target</option>
          <option value="multi_2">Up to 2 creatures</option>
          <option value="multi_3">Up to 3 creatures</option>
          <option value="multi_4_5">Up to 4–5 creatures</option>
          <option value="aoe_small">Small AoE (≤15 ft cone / ≤30 ft line)</option>
          <option value="aoe_medium">Medium AoE (20 ft radius / 60 ft line)</option>
          <option value="aoe_large">Large AoE (30+ ft radius)</option>
        </AppSelect>
      </label>
      <label class="flex min-w-0 flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Targeting / Save</span>
        <AppSelect v-model="adv.saveType" data-testid="advisor-spell-save" tone="muted" size="body" weight="normal" block>
          <option value="save_for_half">Saving throw: half on save</option>
          <option value="save_negates">Saving throw: negates on save</option>
          <option value="attack_roll">Attack roll (can miss)</option>
          <option value="automatic">Automatic: no save or attack</option>
        </AppSelect>
      </label>
      <label class="flex min-w-0 flex-col gap-1">
        <span class="text-eyebrow text-muted-foreground">Duration tier</span>
        <AppSelect v-model="adv.durationTier" tone="muted" size="body" weight="normal" block>
          <option value="instantaneous">Instantaneous</option>
          <option value="conc_1min">Concentration, ≤1 minute</option>
          <option value="conc_10min">Concentration, ≤10 minutes</option>
          <option value="conc_1hour">Concentration, ≤1 hour</option>
          <option value="sustained_1min">1 minute (no concentration)</option>
          <option value="sustained_long">8+ hours (no concentration)</option>
        </AppSelect>
      </label>
    </div>

    <div class="flex flex-col gap-2">
      <AppCheckbox v-model="adv.requiresConcentration" label="Requires Concentration" />
      <AppCheckbox v-model="adv.hasSecondaryEffect" label="Secondary condition / rider effect" />
      <AppCheckbox v-model="adv.isRitual" label="Can be cast as Ritual" />
      <!-- What makes a control effect weaker than its condition alone: read off the spell's "Besides damage" entry when it has one, and the DM's to tick when it has not yet. -->
      <template v-if="adv.effectType === 'control' || adv.hasSecondaryEffect">
        <AppCheckbox v-model="adv.repeatSave" label="The target saves again each turn" />
        <AppCheckbox v-model="adv.endsWhenHarmed" label="It ends when the target is harmed" />
        <AppCheckbox v-model="adv.canBreakFree" label="The target can break free with a check" />
        <AppCheckbox v-model="adv.limitedKinds" label="Only some kinds of creature (humanoids only)" />
      </template>
    </div>

    <AppButton variant="ghost" size="inline-xs" class="self-start" data-testid="advisor-spell-table-toggle" @click="showTable = !showTable">
      {{ showTable ? "▲ Hide" : "▼ Show" }} the spell damage table
    </AppButton>
    <div v-if="showTable" class="overflow-x-auto" data-testid="advisor-spell-table">
      <table class="w-full text-caption-sm">
        <thead>
          <tr class="border-b border-border text-muted-foreground">
            <th class="py-1 pr-2 text-left">Level</th>
            <th class="py-1 pr-2 text-left">One target</th>
            <th class="py-1 text-left">Several targets</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in SPELL_DAMAGE_TABLE" :key="row.level" class="border-b border-border/30">
            <td class="py-0.5 pr-2 font-cinzel font-bold text-foreground">{{ row.label }}</td>
            <td class="py-0.5 pr-2 text-muted-foreground">{{ row.oneTarget }}</td>
            <td class="py-0.5 text-muted-foreground">{{ row.manyTargets }}</td>
          </tr>
        </tbody>
      </table>
      <p class="mt-1 text-caption-sm text-muted-foreground">
        Half damage on a successful save or a miss is assumed. A spell that does nothing then may deal a quarter more.
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
/** Every question the spell level advisor asks (#1449 round 5): the old modal's and the old panel's, in one place. */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import DiceInput from "@/components/common/dice/DiceInput.vue";
import { parseDiceAvg, SCHOOL_DESIGN_TIPS, SPELL_DAMAGE_TABLE } from "@/lib/spells/spellAdvisor";
import type { AdvisorInputs } from "@/lib/spells/spellAdvisor";
import { SPELL_SCHOOLS } from "@/types/spell.types";
import type { SpellSchool } from "@/types/spell.types";

const { adv } = defineProps<{ adv: Required<AdvisorInputs> }>();
const school = defineModel<SpellSchool>("school", { required: true });

const showTable = ref(false);
const schoolTip = computed(() => SCHOOL_DESIGN_TIPS[school.value] ?? null);
</script>

<template>
  <div class="space-y-3">
    <PlayerRollModeControl :creature="rolls.creature()" :rulings="dmRulings" :shown="ROLL_TARGETS" />

    <!-- ── Hide action / hidden state ────────────────────────────────────────── -->
    <!-- Take the Hide action (rolls Dexterity (Stealth) + marks the Hidden
         condition), and shows at a glance whether you're currently hidden.
         Attacking auto-reveals you (see rollAttackWith). -->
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

    <!-- ── Beast actions (when wildshaped) ───────────────────────────────────── -->
    <template v-if="wildshapeMonster">
      <template v-for="section in beastActionSections" :key="section.label">
        <div v-if="section.entries.length" class="rounded-lg border border-primary/30 bg-card overflow-hidden">
          <div class="px-4 py-2.5 border-b border-border">
            <p class="text-label-lg font-semibold text-primary/80">{{ section.label }}</p>
          </div>
          <div class="divide-y divide-border">
            <div v-for="action in section.entries" :key="action.name" class="px-4 py-3">
              <div class="flex items-start justify-between gap-2 mb-1.5">
                <span class="text-body text-foreground font-semibold">{{ action.name }}</span>
                <div class="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                  <span v-if="structuredSaveLabel(action.structured)" class="text-label text-muted-foreground">
                    {{ structuredSaveLabel(action.structured) }}
                  </span>
                  <AppButton
                    v-if="action.attackBonus !== null"
                    variant="subtle"
                    fill="muted"
                    size="md"
                    class="shrink-0"
                    :tooltip="action.shown.title"
                    v-roll-mode="(mode: RollMode | null) => rollEntryAttack(action, mode)"
                  >
                    <IconSword class="h-3 w-3 text-muted-foreground" />
                    <span class="text-label-lg text-foreground">Attack</span>
                    <span class="text-label-lg " :class="action.shown.total >= 0 ? 'text-elven-green' : 'text-destructive'">
                      {{ signedNum(action.shown.total) }}
                    </span>
                    <span v-if="action.shown.badge" class="text-label text-ink-caution">{{ action.shown.badge }}</span>
                  </AppButton>
                  <AppButton
                    v-if="beastDamage(action.structured)"
                    variant="subtle"
                    fill="muted"
                    size="md"
                    class="shrink-0"
                    :label="`Damage ${beastDamage(action.structured)?.label}`"
                    @click="rollBeastDamage(action.name, action.structured)"
                  />
                </div>
              </div>
              <div v-if="structuredOptionEntries(action.structured).length" class="flex flex-col gap-1.5 mb-1.5">
                <div
                  v-for="opt in structuredOptionEntries(action.structured)"
                  :key="opt.name"
                  class="flex items-center justify-between gap-2"
                >
                  <span class="text-caption text-foreground">{{ opt.name }}</span>
                  <div class="flex items-center gap-1.5 flex-wrap justify-end">
                    <span v-if="structuredSaveLabel(opt.structure)" class="text-label text-muted-foreground">
                      {{ structuredSaveLabel(opt.structure) }}
                    </span>
                    <AppButton
                      v-if="beastDamage(opt.structure)"
                      variant="subtle"
                      fill="muted"
                      size="md"
                      class="shrink-0"
                      :label="`Damage ${beastDamage(opt.structure)?.label}`"
                      @click="rollBeastDamage(`${action.name}: ${opt.name}`, opt.structure)"
                    />
                  </div>
                </div>
              </div>
              <p class="text-caption text-muted-foreground leading-relaxed">{{ action.description }}</p>
            </div>
          </div>
        </div>
      </template>
    </template>

    <!-- ── Normal character combat (hidden while wildshaped) ─────────────────── -->
    <template v-else>
      <!-- Loadout shortcut -->
      <PlayerLoadout :member-id="member.id" />

      <!-- Feature actions: Rage, Cunning Action, Second Wind… (#976) -->
      <FeatureActionsCard :member="member" :features="features" :rolls="rolls" @roll="emit('roll', $event)" />

      <!-- Equipped weapon list: the rows the DM's runner and the fight server list (usePcAttackRows), one card per held weapon -->
      <div v-if="weaponCards.length" class="rounded-lg border border-border bg-card overflow-hidden divide-y divide-border">
        <div v-for="card in weaponCards" :key="card.inv.id" class="px-4 py-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-body text-foreground font-semibold">{{ card.inv.name }}</span>
            <span v-if="card.item?.subtype" class="text-label text-muted-foreground">{{ card.item.subtype }}</span>
            <span v-else-if="!card.item" class="text-label text-muted-foreground">Custom</span>
          </div>
          <!-- Weapon mastery — 2024 campaigns only; toggles whether this character has mastery with the weapon -->
          <button
            v-if="is2024 && card.item?.mastery"
            type="button"
            class="mb-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-label transition-colors"
            :class="hasMastery(card.item)
              ? 'border-primary/50 bg-primary/10 text-primary'
              : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'"
            :title="WEAPON_MASTERY_DEFINITIONS[card.item.mastery].description"
            @click="toggleMastery(card.item)"
          >
            Mastery: {{ WEAPON_MASTERY_DEFINITIONS[card.item.mastery].label }}
            <span v-if="hasMastery(card.item)">✓</span>
          </button>
          <div v-for="line in card.lines" :key="line.key" class="mt-2 first:mt-0">
            <p v-if="line.row.name !== card.inv.name" class="mb-1 text-label text-muted-foreground">
              {{ line.row.name }}<template v-if="line.row.bonusAction"> · Bonus action</template><template v-else-if="line.row.offHand"> · Part of the Attack action (Nick)</template>
            </p>
            <div class="flex flex-wrap gap-2 items-center">
              <AppButton
                v-if="line.row.kind !== 'thrown'"
                variant="subtle"
                fill="muted"
                size="md"
                class="group disabled:hover:border-border disabled:hover:bg-transparent"
                :disabled="line.ammo.needsAmmo && !line.ammo.hasAmmo"
                :tooltip="line.ammo.needsAmmo && !line.ammo.hasAmmo ? 'No ammunition available' : shown(line.row).title"
                v-roll-mode="(mode: RollMode | null) => rollLineAttack(line, mode)"
              >
                <IconSword class="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                <span class="text-label-lg text-foreground">Attack</span>
                <span class="text-label-lg " :class="shown(line.row).total >= 0 ? 'text-elven-green' : 'text-destructive'">
                  {{ signedNum(shown(line.row).total) }}
                </span>
                <span v-if="shown(line.row).badge" class="text-label text-ink-caution">{{ shown(line.row).badge }}</span>
              </AppButton>
              <AppButton
                v-if="line.thrown"
                variant="subtle"
                fill="muted"
                size="md"
                class="group"
                :tooltip="`Throw ${card.inv.name} · lands on the ground, recoverable from chat`"
                v-roll-mode="(mode: RollMode | null) => rollThrowAttack(line, mode)"
              >
                <IconSend class="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                <span class="text-label-lg text-foreground">Throw</span>
                <span class="text-label-lg " :class="shown(line.thrown).total >= 0 ? 'text-elven-green' : 'text-destructive'">
                  {{ signedNum(shown(line.thrown).total) }}
                </span>
                <span v-if="shown(line.thrown).badge" class="text-label text-ink-caution">{{ shown(line.thrown).badge }}</span>
                <span class="text-label-lg text-muted-foreground">× {{ card.inv.quantity }}</span>
              </AppButton>
              <AppButton
                variant="subtle"
                fill="muted"
                size="md"
                class="group hover:border-tone-caution/50"
                :active="damageOpenFor === line.key"
                @click="toggleDamage(line.key)"
              >
                <IconLightning class="h-3.5 w-3.5 text-muted-foreground group-hover:text-ink-caution transition-colors" />
                <span class="text-label-lg text-foreground">{{ damageText(line.row) }}</span>
                <span class="text-label-lg text-muted-foreground">{{ line.row.damageType }}</span>
              </AppButton>
              <span
                v-if="line.ammo.needsAmmo && line.ammo.hasAmmo"
                class="text-label-lg text-muted-foreground self-center"
              >🏹 × {{ line.ammo.remaining }}</span>
              <span
                v-else-if="line.ammo.needsAmmo"
                class="text-label-lg text-destructive self-center"
              >no ammo</span>
            </div>
            <DamageRiderPicker
              v-if="damageOpenFor === line.key"
              class="mt-2"
              :member="member"
              :features="features"
              :attack="damageAttack(line)"
              :base="line.row.baseDice ?? '1d4'"
              :modifier="madeFor(line).modifier"
              :label="`${line.row.name} · Damage (${line.row.damageType})`"
              :default-critical="lastAttackCrit[line.key] === true"
              :extra="madeFor(line).magic.extra"
              :natural20="lastNatural20[line.key] === true"
              @rolled="onDamageRolled(line.key, $event)"
              @cancel="damageOpenFor = null"
            />
          </div>
        </div>
      </div>

      <!-- Custom attacks — player-defined attacks not derived from equipment (#568) -->
      <PlayerCustomAttacks
        :member="member"
        :rolls="rolls"
        @roll="emit('roll', $event)"
        @attacked="clearHidden"
      />

      <!-- Always-available melee attacks -->
      <div class="rounded-lg border border-border bg-card overflow-hidden divide-y divide-border">
        <div class="px-4 py-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-body text-foreground font-semibold">Unarmed Strike</span>
            <span class="text-label text-muted-foreground">Proficient</span>
          </div>
          <div class="flex flex-wrap gap-2 items-center">
            <AppButton
              variant="subtle"
              fill="muted"
              size="md"
              class="group"
              :tooltip="unarmedShown.title"
              v-roll-mode="(mode: RollMode | null) => rollUnarmedAttack(mode)"
            >
              <IconSword class="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
              <span class="text-label-lg text-foreground">Attack</span>
              <span class="text-label-lg " :class="unarmedShown.total >= 0 ? 'text-elven-green' : 'text-destructive'">
                {{ signedNum(unarmedShown.total) }}
              </span>
              <span v-if="unarmedShown.badge" class="text-label text-ink-caution">{{ unarmedShown.badge }}</span>
            </AppButton>
            <AppButton
              variant="subtle"
              fill="muted"
              size="md"
              class="group hover:border-tone-caution/50"
              :active="damageOpenFor === 'unarmed'"
              @click="toggleDamage('unarmed')"
            >
              <IconLightning class="h-3.5 w-3.5 text-muted-foreground group-hover:text-ink-caution transition-colors" />
              <span class="text-label-lg text-foreground">Damage</span>
              <UnarmedDamageLabel :member="member" :martial-arts-die="martialArtsDie" class="text-label-lg text-foreground" />
              <span class="text-label-lg text-muted-foreground">bludgeoning</span>
            </AppButton>
          </div>
          <DamageRiderPicker
            v-if="damageOpenFor === 'unarmed'"
            class="mt-2"
            :member="member"
            :features="features"
            :attack="{ kind: 'unarmed' }"
            label="Unarmed Strike · Damage (bludgeoning)"
            :default-critical="lastAttackCrit.unarmed === true"
            @rolled="onDamageRolled('unarmed', $event)"
            @cancel="damageOpenFor = null"
          />
        </div>
        <div class="px-4 py-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-body text-foreground font-semibold">Improvised Weapon</span>
            <span class="text-label text-muted-foreground">No proficiency</span>
          </div>
          <div class="flex flex-wrap gap-2">
            <AppButton
              variant="subtle"
              fill="muted"
              size="md"
              class="group"
              :tooltip="improvisedShown.title"
              v-roll-mode="(mode: RollMode | null) => rollImprovisedAttack(mode)"
            >
              <IconSword class="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
              <span class="text-label-lg text-foreground">Attack</span>
              <span class="text-label-lg " :class="improvisedShown.total >= 0 ? 'text-elven-green' : 'text-destructive'">
                {{ signedNum(improvisedShown.total) }}
              </span>
              <span v-if="improvisedShown.badge" class="text-label text-ink-caution">{{ improvisedShown.badge }}</span>
            </AppButton>
            <AppButton
              variant="subtle"
              fill="muted"
              size="md"
              class="group hover:border-tone-caution/50"
              @click="rollImprovisedDamage"
            >
              <IconLightning class="h-3.5 w-3.5 text-muted-foreground group-hover:text-ink-caution transition-colors" />
              <span class="text-label-lg text-foreground">1d4</span>
              <span class="text-label-lg text-muted-foreground">{{ signedNum(improvisedAttackMod) }}</span>
            </AppButton>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, toRef, watch } from "vue";
import { useCharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { martialArtsDieOf } from "@/rules/features/characterFeatures";
import { IconHide, IconLightning, IconReveal, IconSend, IconSword } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import { rollParsed } from "@/lib/dice/roller";
import { parsedToCounts } from "@/lib/dice/dice";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import type { ParsedExpression } from "@/lib/dice/dice";
import { hasWeaponMastery, withWeaponMastery } from "@/rules/items/weaponMastery";
import { usePcAttackRows } from "@/composables/encounters/usePcAttackRows";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { inventoryItemRef } from "@/lib/itemRef";
import { landedOn20 } from "@/systems/dnd5e/dice/d20Roll";
import { useAmmoConsumption } from "@/composables/encounters/useAmmoConsumption";
import { useThrownWeapon } from "@/composables/encounters/useThrownWeapon";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useRuleset } from "@/composables/rules/useRuleset";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { IMPROVISED_ATTACK, rollHint, UNARMED_ATTACK, weaponAttackFacts, weaponThrown, type AttackFacts, type CharacterRolls } from "@/composables/party/characterRolls";
import { WEAPON_MASTERY_DEFINITIONS } from "@/data/weaponMastery";
import { dmRulingsOf } from "@/rules/dmRulings";
import PlayerRollModeControl from "@/components/player/PlayerRollModeControl.vue";
import { hideOutcome, HIDE_DC_2024 } from "@/rules/hide";
import { hiddenCondition } from "@/rules/fight/stances";
import { useToast } from "@/composables/useToast";
import type { DisadvantageTarget } from "@/rules/rollModeNotes";
import PlayerLoadout from "@/components/player/PlayerLoadout.vue";
import PlayerCustomAttacks from "@/components/player/PlayerCustomAttacks.vue";
import FeatureActionsCard from "@/components/features/FeatureActionsCard.vue";
import UnarmedDamageLabel from "@/components/player/UnarmedDamageLabel.vue";
import DamageRiderPicker from "@/components/features/DamageRiderPicker.vue";
import type { PcAttackRow, PcMeleeAttackRow, PcRangedAttackRow, PcThrownAttackRow } from "@/types/pcAttack.types";
import type { RollResult } from "@/lib/dice/dice";
import type { PartyMember } from "@/types/party.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { PlayerVisibleMonster } from "@/types/monster.types";
import { hasCondition, withCondition, withoutCondition } from "@/rules/conditions";
import type { ActionStructure, StatBlockEntry } from "@/types/statBlock.types";
import { combineDamageParts, structuredAttackBonus, structuredDamageParts, structuredOptionEntries, structuredSaveLabel } from "@/lib/statBlock/structuredRolls";
import type { CombinedDamage } from "@/lib/statBlock/structuredRolls";
import { signedNum } from "@/rules/weaponAttack";

const props = defineProps<{
  member: PartyMember;
  /** The character's d20 answers: attacks and the Hide action's Stealth check ask it, conditions and features included. */
  rolls: CharacterRolls;
  wildshapeMonster?: PlayerVisibleMonster;
}>();
const dmRulings = computed(() => dmRulingsOf(props.member));
const emit = defineEmits<{ roll: [result: { label: string; dice: number; modifier: number; total: number }] }>();

// One feature graph for the whole tab: the action card, the rider pickers and the
// unarmed label read it instead of each building their own.
const features = useCharacterFeatures(toRef(() => props.member));
const martialArtsDie = computed(() => martialArtsDieOf(features.granted.value));

const { data: projection } = usePlayerItemProjection();
const { sendRoll } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();
const { promptRoll } = usePromptedRoll();
const toast = useToast();

/** What this tab rolls, so the roll mode control names only the conditions that matter here. */
const ROLL_TARGETS = ["attack rolls", "ability checks"] as const satisfies readonly DisadvantageTarget[];

/** What an attack row is, as the engine's filters read it: a throw is a ranged attack made with a weapon, a ranged weapon's shot likewise, the rest melee. */
function factsFor(row: PcAttackRow): AttackFacts {
  return row.kind === "thrown" ? weaponThrown(row.shape?.kind === "weapon" && row.shape.ranged) : weaponAttackFacts(row.kind === "ranged");
}
/** One attack button: the number it rolls (the sheet's modifier plus what the engine adds), "Adv" or "Dis", and why. */
function attackShown(modifier: number, facts: AttackFacts) {
  const answer = props.rolls.attack(facts);
  return { total: modifier + answer.bonus, ...rollHint(answer) };
}

// ── Hide action ───────────────────────────────────────────────────────────────
// The Hide action rolls Dexterity (Stealth) — an ability *check*, so it asks the
// engine for a check, not an attack. On a completed roll the
// character is marked with the "Hidden" condition (a shared, DM-visible chip);
// making any attack clears it again (see rollAttackWith).
const hideShown = computed(() => {
  const answer = props.rolls.check("dex", "stealth");
  return { total: answer.modifier, ...rollHint(answer) };
});
const isHidden = computed(() => hasCondition(props.member.conditions, "Hidden"));
const hiding = ref(false);
const characterRuleset = computed(() => props.member.ruleset);

// The Stealth total rides on the Hidden condition itself (#1021 row 13), so the DM's map, the AI table and a later search
// read it too; it is shown beside "Hidden" so a 2014 DM can set it against Perception.
const hiddenStealth = computed(() => props.member.conditions.find((c) => c.name === "Hidden")?.stealth ?? null);
const hiddenCaption = computed(() => {
  const unless = "Attacking or making noise reveals you.";
  return hiddenStealth.value === null ? `You are unseen. ${unless}` : `Stealth ${hiddenStealth.value}. ${unless}`;
});
const hideInstruction = computed(() =>
  characterRuleset.value === "2024"
    ? `Roll Dexterity (Stealth) against DC ${HIDE_DC_2024} to slip out of sight.`
    : "Roll Dexterity (Stealth). Your DM compares it with what others notice.",
);

async function markHidden(stealth: number) {
  const conditions = props.member.conditions;
  // withCondition replaces by name, so a second successful Hide swaps in the new total.
  await updateMember({ id: props.member.id, update: { conditions: withCondition(conditions, hiddenCondition(stealth)) } });
}

async function clearHidden() {
  const conditions = props.member.conditions;
  if (!hasCondition(conditions, "Hidden")) return;
  await updateMember({ id: props.member.id, update: { conditions: withoutCondition(conditions, "Hidden") } });
}

async function takeHideAction(override: RollMode | null = null) {
  if (hiding.value) return;
  hiding.value = true;
  try {
    // The class rows decide the features that join the roll; it waits for them rather than score short.
    await props.rolls.settled();
    // Every source of advantage or disadvantage and the player's pick go in undecided: the dice rules cancel them once.
    const answer = props.rolls.check("dex", "stealth");
    const args = props.rolls.args(answer, answer.base, override);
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

// The attacks come from the rows the DM's runner and the fight server list (`pcAttackRowsOf`), resolved in the player's own projection of the
// items (an unidentified one has no `mechanics`); this tab adds only what is the player's to press: ammunition, throwing, mastery, the roll.
const { melee, ranged, thrown, memberInventory: myInventory, vaultItemMap } = usePcAttackRows(() => props.member, { source: projection, features });

const { availableAmmoFor, ammoRemainingCount, consumeAmmo, weaponMaxCharges, weaponSelfChargesRemaining, consumeWeaponCharge } =
  useAmmoConsumption(myInventory, vaultItemMap);
const { throwWeapon } = useThrownWeapon();

/** One button line of a weapon's card: an attack row (its plain strike, two-handed grip or off-hand strike, or a shot), with the throw of the same weapon beside it. */
interface WeaponLine {
  /** Keys every per-attack state (the open damage panel, the last attack's critical and magic). */
  key: string;
  row: PcMeleeAttackRow | PcRangedAttackRow | PcThrownAttackRow;
  /** The weapon's throw, on the line of its plain attack (a weapon that is only thrown has it as its one line). */
  thrown: PcThrownAttackRow | null;
  ammo: WeaponAmmoInfo;
}
interface WeaponCard {
  inv: PartyInventoryItem;
  /** Null for a custom-named item with no item behind it. */
  item: Item | null;
  lines: WeaponLine[];
}

const weaponCards = computed<WeaponCard[]>(() => {
  const rows: (PcMeleeAttackRow | PcRangedAttackRow | PcThrownAttackRow)[] = [...melee.value, ...ranged.value, ...thrown.value];
  const cards: WeaponCard[] = [];
  for (const inv of myInventory.value) {
    const mine = rows.filter((r) => r.weaponInvId === inv.id);
    if (mine.length === 0) continue;
    const ref = inventoryItemRef(inv);
    const item = ref === null ? null : vaultItemMap.value.get(ref) ?? null;
    const strikes = mine.filter((r) => r.kind !== "thrown");
    const throwRow = mine.find((r): r is PcThrownAttackRow => r.kind === "thrown") ?? null;
    // The throw rides the plain strike; a weapon that is only thrown (a dart) has the throw as its one line.
    const lines: WeaponLine[] = strikes.length === 0 && throwRow !== null
      ? [{ key: throwRow.key, row: throwRow, thrown: throwRow, ammo: weaponAmmoInfo(inv, throwRow) }]
      : strikes.map((row, i) => ({ key: row.key, row, thrown: i === 0 ? throwRow : null, ammo: weaponAmmoInfo(inv, row) }));
    cards.push({ inv, item, lines });
  }
  return cards;
});

interface WeaponAmmoInfo {
  /** True for ranged weapons that draw from ammo or an internal charge. */
  needsAmmo: boolean;
  hasAmmo: boolean;
  remaining: number;
}

function weaponAmmoInfo(inv: PartyInventoryItem, row: PcAttackRow): WeaponAmmoInfo {
  if (row.kind !== "ranged") return { needsAmmo: false, hasAmmo: true, remaining: 0 };
  // A self-charged weapon (laser rifle, internal-magazine firearm) spends its own charges.
  if (row.ammoTag === null) {
    const remaining = weaponSelfChargesRemaining(inv.id, weaponMaxCharges(inv.id));
    return { needsAmmo: true, hasAmmo: remaining > 0, remaining };
  }
  const ammo = availableAmmoFor(row.ammoTag);
  return { needsAmmo: true, hasAmmo: !!ammo, remaining: ammoRemainingCount(ammo) };
}

// ── Weapon mastery (2024 only) ──────────────────────────────────────────────
const { is2024 } = useRuleset();
const { mutateAsync: updateMember } = useUpdatePartyMember();

// Local optimistic set — mirrors the local-ref-synced-via-watch pattern used
// in ItemDetailPanel.vue, avoiding a flash back to the stale value before refetch.
const localMasteries = ref<Set<string>>(new Set(props.member.weapon_masteries));
watch(() => [props.member.id, props.member.weapon_masteries] as const, () => {
  localMasteries.value = new Set(props.member.weapon_masteries);
}, { immediate: true });

function hasMastery(item: Item | null): boolean {
  return !!item && hasWeaponMastery(localMasteries.value, item.id);
}

const isTogglingMastery = ref(false);
async function toggleMastery(item: Item | null) {
  if (!item || isTogglingMastery.value) return;
  isTogglingMastery.value = true;
  try {
    // By kind of weapon: an entry on a base is chosen under its base, and giving it up removes whichever id is stored.
    const next = withWeaponMastery([...localMasteries.value], item.id, !hasWeaponMastery(localMasteries.value, item.id));
    localMasteries.value = new Set(next); // optimistic
    await updateMember({ id: props.member.id, update: { weapon_masteries: next } });
  } finally {
    isTogglingMastery.value = false;
  }
}

// Unarmed Strike and the Improvised Weapon are rows of the same list (`pcAttackRowsOf`), so their numbers are the runner's.
const unarmedAttackMod = computed(() => melee.value.find((r) => r.key === "unarmed")!.attackBonus);
const improvisedAttackMod = computed(() => melee.value.find((r) => r.key === "improvised")!.attackBonus);
const unarmedShown = computed(() => attackShown(unarmedAttackMod.value, UNARMED_ATTACK));
const improvisedShown = computed(() => attackShown(improvisedAttackMod.value, IMPROVISED_ATTACK));

// Beast action sections shown when wildshaped
const beastActionSections = computed(() => {
  const sb = props.wildshapeMonster?.stat_block;
  if (!sb) return [];
  // The bonus is read once per entry so the template's `v-if` narrows it to a number.
  const withBonus = (list: StatBlockEntry[] | undefined) =>
    (list ?? []).map((entry) => {
      const attackBonus = structuredAttackBonus(entry.structured);
      const delivery = entry.structured.attack?.delivery;
      // A beast attack that is melee or ranged is stated; one that can be either stays unstated, so it is offered.
      const facts: AttackFacts = { with: "weapon", ...(delivery === "melee" || delivery === "ranged" ? { delivery } : {}) };
      return { ...entry, attackBonus, facts, shown: attackShown(attackBonus === null ? 0 : attackBonus, facts) };
    });
  return [
    { label: "Actions",       entries: withBonus(sb.actions) },
    { label: "Bonus Actions", entries: withBonus(sb.bonus_actions) },
    { label: "Reactions",     entries: withBonus(sb.reactions) },
  ];
});

function beastDamage(structure: ActionStructure): CombinedDamage | null {
  return combineDamageParts(structuredDamageParts(structure));
}

function rollBeastDamage(name: string, structure: ActionStructure) {
  const damage = beastDamage(structure);
  if (!damage) return;
  return rollDamageLabelled(damage.parsed, 0, `${name} · Damage`);
}

/** The roll-mode callback is a closure, which the template's `v-if` does not narrow; check here. */
function rollEntryAttack(entry: { name: string; attackBonus: number | null; facts: AttackFacts }, mode: RollMode | null) {
  if (entry.attackBonus === null) return;
  void rollAttackWith(entry.attackBonus, entry.name, mode, entry.facts);
}

/** One attack button: the number it rolls and the engine's hint, for any weapon row. */
const shown = (row: PcAttackRow) => attackShown(row.attackBonus ?? 0, factsFor(row));
/** A weapon's damage on its button: the dice with the modifier folded in, bare when the modifier is nothing. */
const damageText = (row: PcAttackRow) => (row.modifier === 0 && row.baseDice !== null ? row.baseDice : row.damageDice ?? "");

/** Resolves an attack roll; returns the result, or null when the prompt was cancelled. */
async function rollAttackWith(mod: number, baseLabel: string, override: RollMode | null, facts: AttackFacts, weaponCritFrom?: number): Promise<RollResult | null> {
  // The features decide the roll; it waits for them rather than score on half of them.
  await props.rolls.settled();
  // The engine's answer (the character's conditions and features; the target is unknown from here, so what depends on it
  // is offered) with every mode undecided, so the player's pick and the sources cancel once in the dice rules.
  const args = props.rolls.args(props.rolls.attack(facts), mod, override);
  // The critical range: the character's (a Champion's 19 on a weapon attack) met with the weapon's own. A natural 20 always counts.
  const critFrom = props.rolls.critFrom(facts, weaponCritFrom);
  const result = await promptRoll({ counts: { 20: 1 }, label: `${baseLabel} · Attack`, ...args, critFrom });
  if (!result) return null;
  const kept = result.breakdown.find(d => !d.dropped)!;
  emit("roll", { label: result.label, dice: kept.val, modifier: result.modifier, total: result.total });
  // Attacking gives away your position (5e RAW) — drop Hidden if it was set.
  void clearHidden();
  return result;
}

async function rollUnarmedAttack(override: RollMode | null = null) {
  const rolled = await rollAttackWith(unarmedAttackMod.value, "Unarmed Strike", override, UNARMED_ATTACK);
  if (rolled) noteAttack("unarmed", rolled);
}
function rollImprovisedAttack(override: RollMode | null = null) { return rollAttackWith(improvisedAttackMod.value, "Improvised Weapon", override, IMPROVISED_ATTACK); }
async function rollLineAttack(line: WeaponLine, override: RollMode | null = null) {
  const row = line.row;
  const rolled = await rollAttackWith(row.attackBonus, row.name, override, factsFor(row), row.magic.critFrom);
  if (rolled) noteAttack(line.key, rolled, row);
  // Only deplete ammo once the attack has actually been made.
  if (!rolled || row.kind !== "ranged") return;
  if (row.ammoTag === null) consumeWeaponCharge(row.weaponInvId, weaponMaxCharges(row.weaponInvId));
  else consumeAmmo(row.ammoTag);
}

// Throwing a thrown weapon (javelin, dagger, …) at range: same to-hit math as
// the melee attack, then the weapon leaves the hand — one drops to the ground
// (recoverable in chat) and the equipped stack shrinks by one.
async function rollThrowAttack(line: WeaponLine, override: RollMode | null = null) {
  const row = line.thrown;
  const card = weaponCards.value.find((c) => c.lines.includes(line));
  if (row === null || card === undefined) return;
  const rolled = await rollAttackWith(row.attackBonus, `${card.inv.name} (Thrown)`, override, factsFor(row), row.magic.critFrom);
  if (!rolled) return; // cancelled physical-dice prompt spends nothing
  noteAttack(line.key, rolled, row);
  await throwWeapon(card.inv, card.item, props.member.name);
}

async function rollDamageLabelled(parsed: ParsedExpression, mod: number, label: string) {
  const counts = parsedToCounts(parsed.terms);
  if (Object.keys(counts).length === 0) {
    const { total: diceTotal, breakdown } = rollParsed(parsed);
    const total = diceTotal + mod;
    emit("roll", { label, dice: diceTotal, modifier: mod, total });
    sendRoll({ total, label, modifier: mod, breakdown, isCrit: false, isFumble: false }).catch((e) => reportChatFailure(e, "post the roll to the chat"));
    return;
  }
  const result = await promptRoll({ counts, modifier: mod + parsed.modifier, label });
  if (!result) return;
  const diceTotal = result.total - result.modifier;
  emit("roll", { label, dice: diceTotal, modifier: result.modifier, total: result.total });
}

function rollImprovisedDamage() {
  return rollDamageLabelled(
    { terms: [{ count: 1, sides: 4 }], modifier: 0 },
    improvisedAttackMod.value,
    "Improvised Weapon · Damage",
  );
}

// ── Weapon damage ─────────────────────────────────────────────────────────────
// Damage opens a small panel (riders from the character's features, a Critical
// hit box) rather than rolling at once, so Sneak Attack and Rage land in the same
// roll and a critical hit doubles every die, not just the weapon's.
const damageOpenFor = ref<string | null>(null);
/** Whether the last attack roll with each weapon was a natural 20, so the panel starts with Critical ticked. */
const lastAttackCrit = ref<Record<string, boolean>>({});
/** Whether the last attack roll's d20 fell on 20, which a weapon's extra damage that waits on one reads. */
const lastNatural20 = ref<Record<string, boolean>>({});
/** The attack the last roll was made with, until its damage is rolled: its modifier, magic and grip. The arrow that gave a +1 is already spent by then. */
const lastMade = ref<Record<string, PcAttackRow>>({});
/** The attack a line's damage is worked out with: the one just made, else the next one. */
function madeFor(line: WeaponLine): PcAttackRow {
  const last = lastMade.value[line.key];
  return last === undefined ? line.row : last;
}
/** What the riders need to know of the attack the damage is for. */
function damageAttack(line: WeaponLine) {
  return madeFor(line).shape!;
}

/** Remembers how an attack landed for its damage panel: critical if it hits (the weapon's or the character's range), and whether the d20 was a 20. */
function noteAttack(key: string, rolled: RollResult, made?: PcAttackRow) {
  lastAttackCrit.value = { ...lastAttackCrit.value, [key]: rolled.isCrit };
  lastNatural20.value = { ...lastNatural20.value, [key]: landedOn20(rolled) };
  if (made !== undefined) lastMade.value = { ...lastMade.value, [key]: made };
}

function toggleDamage(invId: string) {
  damageOpenFor.value = damageOpenFor.value === invId ? null : invId;
}

function onDamageRolled(invId: string, result: RollResult) {
  emit("roll", { label: result.label, dice: result.total - result.modifier, modifier: result.modifier, total: result.total });
  // The next attack decides the next crit.
  lastAttackCrit.value = { ...lastAttackCrit.value, [invId]: false };
  lastNatural20.value = { ...lastNatural20.value, [invId]: false };
  const { [invId]: _rolled, ...others } = lastMade.value;
  lastMade.value = others;
  damageOpenFor.value = null;
}
</script>

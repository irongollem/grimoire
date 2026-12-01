<template>
  <div class="space-y-3">
    <PlayerRollModeControl :creature="rolls.creature()" :shown="ROLL_TARGETS" />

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

      <!-- Equipped weapon list -->
      <div v-if="equippedWeapons.length" class="rounded-lg border border-border bg-card overflow-hidden divide-y divide-border">
        <div v-for="{ inv, item } in equippedWeapons" :key="inv.id" class="px-4 py-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-body text-foreground font-semibold">{{ inv.name }}</span>
            <span v-if="item?.subtype" class="text-label text-muted-foreground">{{ item.subtype }}</span>
            <span v-else-if="!item" class="text-label text-muted-foreground">Custom</span>
          </div>
          <!-- Weapon mastery — 2024 campaigns only; toggles whether this character has mastery with the weapon -->
          <button
            v-if="is2024 && item?.mastery"
            type="button"
            class="mb-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-label transition-colors"
            :class="hasMastery(item)
              ? 'border-primary/50 bg-primary/10 text-primary'
              : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'"
            :title="WEAPON_MASTERY_DEFINITIONS[item.mastery].description"
            @click="toggleMastery(item)"
          >
            Mastery: {{ WEAPON_MASTERY_DEFINITIONS[item.mastery].label }}
            <span v-if="hasMastery(item)">✓</span>
          </button>
          <div class="flex flex-wrap gap-2 items-center">
            <AppButton
              variant="subtle"
              fill="muted"
              size="md"
              class="group disabled:hover:border-border disabled:hover:bg-transparent"
              :disabled="weaponAmmoById[inv.id]?.needsAmmo && !weaponAmmoById[inv.id]?.hasAmmo"
              :tooltip="weaponAmmoById[inv.id]?.needsAmmo && !weaponAmmoById[inv.id]?.hasAmmo ? 'No ammunition available' : weaponShown[inv.id]?.title"
              v-roll-mode="(mode: RollMode | null) => rollWeaponAttack(inv, item, mode)"
            >
              <IconSword class="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
              <span class="text-label-lg text-foreground">Attack</span>
              <span class="text-label-lg " :class="weaponShown[inv.id].total >= 0 ? 'text-elven-green' : 'text-destructive'">
                {{ signedNum(weaponShown[inv.id].total) }}
              </span>
              <span v-if="weaponShown[inv.id].badge" class="text-label text-ink-caution">{{ weaponShown[inv.id].badge }}</span>
            </AppButton>
            <AppButton
              v-if="weaponIsThrowable(inv, item)"
              variant="subtle"
              fill="muted"
              size="md"
              class="group"
              :tooltip="`Throw ${inv.name} · lands on the ground, recoverable from chat`"
              v-roll-mode="(mode: RollMode | null) => rollThrowAttack(inv, item, mode)"
            >
              <IconSend class="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
              <span class="text-label-lg text-foreground">Throw</span>
              <span class="text-label-lg " :class="throwShown[inv.id].total >= 0 ? 'text-elven-green' : 'text-destructive'">
                {{ signedNum(throwShown[inv.id].total) }}
              </span>
              <span v-if="throwShown[inv.id].badge" class="text-label text-ink-caution">{{ throwShown[inv.id].badge }}</span>
              <span class="text-label-lg text-muted-foreground">× {{ inv.quantity }}</span>
            </AppButton>
            <AppButton
              variant="subtle"
              fill="muted"
              size="md"
              class="group hover:border-tone-caution/50"
              :active="damageOpenFor === inv.id"
              @click="toggleDamage(inv.id)"
            >
              <IconLightning class="h-3.5 w-3.5 text-muted-foreground group-hover:text-ink-caution transition-colors" />
              <span class="text-label-lg text-foreground">{{ weaponDamageExpr(inv, item) }}</span>
              <span class="text-label-lg text-muted-foreground">{{ item?.damage_rolls?.[0]?.type ?? 'bludgeoning' }}</span>
            </AppButton>
            <span
              v-if="weaponAmmoById[inv.id]?.needsAmmo && weaponAmmoById[inv.id]?.hasAmmo"
              class="text-label-lg text-muted-foreground self-center"
            >🏹 × {{ weaponAmmoById[inv.id].remaining }}</span>
            <span
              v-else-if="weaponAmmoById[inv.id]?.needsAmmo"
              class="text-label-lg text-destructive self-center"
            >no ammo</span>
          </div>
          <DamageRiderPicker
            v-if="damageOpenFor === inv.id"
            class="mt-2"
            :member="member"
            :features="features"
            :attack="attackShapeFor(item)"
            :base="weaponBaseDice(item)"
            :modifier="weaponDamageModFor(inv, item)"
            :label="`${inv.name} · Damage (${libWeaponDamageType(item)})`"
            :default-critical="lastAttackCrit[inv.id] === true"
            :extra="damageMagic(inv).extra"
            :natural20="lastNatural20[inv.id] === true"
            @rolled="onDamageRolled(inv.id, $event)"
            @cancel="damageOpenFor = null"
          />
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
import { usePartyInventory } from "@/composables/items/usePartyInventory";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { inventoryItemRef } from "@/lib/itemRef";
import { useEquippedWeaponMagic } from "@/composables/items/useEquippedWeaponMagic";
import { landedOn20 } from "@/systems/dnd5e/dice/d20Roll";
import type { WeaponBonuses } from "@/rules/items/weaponMagic";
import { useAmmoConsumption } from "@/composables/encounters/useAmmoConsumption";
import { useThrownWeapon } from "@/composables/encounters/useThrownWeapon";
import { weaponAmmoTag, weaponUsesChargesAsAmmo } from "@/rules/ammunition";
import { isThrownWeapon } from "@/rules/thrownWeapon";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useRuleset } from "@/composables/rules/useRuleset";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { IMPROVISED_ATTACK, rollHint, THROWN_ATTACK, UNARMED_ATTACK, weaponAttackFacts, type AttackFacts, type CharacterRolls } from "@/composables/party/characterRolls";
import { WEAPON_MASTERY_DEFINITIONS } from "@/data/weaponMastery";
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
import type { AttackShape } from "@/rules/features/resolve";
import { isRangedWeaponItem } from "@/rules/ammunition";
import { abilityMod as libAbilityMod } from "@/rules/weaponAttack";
import type { RollResult } from "@/lib/dice/dice";
import type { PartyMember } from "@/types/party.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { PlayerVisibleMonster } from "@/types/monster.types";
import { hasCondition, withCondition, withoutCondition } from "@/rules/conditions";
import type { ActionStructure, StatBlockEntry } from "@/types/statBlock.types";
import { combineDamageParts, structuredAttackBonus, structuredDamageParts, structuredOptionEntries, structuredSaveLabel } from "@/lib/statBlock/structuredRolls";
import type { CombinedDamage } from "@/lib/statBlock/structuredRolls";
import {
  signedNum,
  weaponAttackMod as libWeaponAttackMod,
  weaponDamageExpr as libWeaponDamageExpr,
  weaponDamageMod as libWeaponDamageMod,
  weaponDamageType as libWeaponDamageType,
  unarmedAttackMod as libUnarmedAttackMod,
  improvisedAttackMod as libImprovisedAttackMod,
} from "@/rules/weaponAttack";

const props = defineProps<{
  member: PartyMember;
  /** The character's d20 answers: attacks and the Hide action's Stealth check ask it, conditions and features included. */
  rolls: CharacterRolls;
  wildshapeMonster?: PlayerVisibleMonster;
}>();
const emit = defineEmits<{ roll: [result: { label: string; dice: number; modifier: number; total: number }] }>();

// One feature graph for the whole tab: the action card, the rider pickers and the
// unarmed label read it instead of each building their own.
const features = useCharacterFeatures(toRef(() => props.member));
const martialArtsDie = computed(() => martialArtsDieOf(features.granted.value));

const { data: inventory } = usePartyInventory();
const { data: projection } = usePlayerItemProjection();
const { sendRoll } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();
const { promptRoll } = usePromptedRoll();
const toast = useToast();

/** What this tab rolls, so the roll mode control names only the conditions that matter here. */
const ROLL_TARGETS = ["attack rolls", "ability checks"] as const satisfies readonly DisadvantageTarget[];

function weaponFacts(item: Item | null): AttackFacts {
  return weaponAttackFacts(item !== null && isRangedWeaponItem(item));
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

const myInventory = computed(() =>
  (inventory.value ?? []).filter((i) => i.carried_by === props.member.id),
);
// Carried rows resolve in the player projection, plus library ids read by id (#961, #972).
const { items: allItems } = useStoredItemRefs(() => myInventory.value.map(inventoryItemRef), projection);

// Weapon-hand slots — an item-less (custom-named) item equipped here is treated
// as a weapon (rendered with improvised 1d4 stats), so it still gets an attack row.
const WEAPON_SLOTS = new Set<string>(["main_hand", "off_hand"]);

const equippedWeapons = computed<{ inv: PartyInventoryItem; item: Item | null }[]>(() =>
  myInventory.value
    .filter((i) => i.is_equipped)
    .flatMap((inv): { inv: PartyInventoryItem; item: Item | null }[] => {
      const ref = inventoryItemRef(inv);
      const item = ref ? allItems.value.find((it) => it.id === ref) ?? null : null;
      if (item) return item.item_type === "weapon" ? [{ inv, item }] : [];
      // No vault item: a custom weapon only if equipped in a weapon hand.
      return inv.slot && WEAPON_SLOTS.has(inv.slot) ? [{ inv, item: null }] : [];
    }),
);

// ── Ammunition ────────────────────────────────────────────────────────────────
// Firing a ranged weapon from the player's own sheet must deplete their quiver,
// matching the DM encounter runner (see RunnerPcAttacks.vue).
const vaultItemMap = computed<Map<string, Item>>(() => {
  const map = new Map<string, Item>();
  for (const item of allItems.value) map.set(item.id, item);
  return map;
});
const { availableAmmoFor, ammoRemainingCount, consumeAmmo, weaponSelfChargesRemaining, consumeWeaponCharge } =
  useAmmoConsumption(myInventory, vaultItemMap);
const { throwWeapon } = useThrownWeapon();

// Each equipped weapon's magic, once: what its buttons show and what its rolls use (#1359). A weapon that fires ammunition
// adds the magic of the piece it will draw, which is what `consumeAmmo` takes after the shot.
const magicOf = useEquippedWeaponMagic(equippedWeapons, availableAmmoFor, (inv) => {
  const ref = inventoryItemRef(inv);
  return ref === null ? undefined : vaultItemMap.value.get(ref);
});

interface WeaponAmmoInfo {
  /** True for ranged weapons that draw from ammo or an internal charge. */
  needsAmmo: boolean;
  hasAmmo: boolean;
  remaining: number;
}

function weaponAmmoInfo(inv: PartyInventoryItem, item: Item | null): WeaponAmmoInfo {
  if (!item) return { needsAmmo: false, hasAmmo: true, remaining: 0 };
  // A self-charged weapon (laser rifle, internal-magazine firearm) spends its own charges.
  if (weaponUsesChargesAsAmmo(item)) {
    const remaining = weaponSelfChargesRemaining(inv.id, item.charges!);
    return { needsAmmo: true, hasAmmo: remaining > 0, remaining };
  }
  const tag = weaponAmmoTag(item);
  if (!tag) return { needsAmmo: false, hasAmmo: true, remaining: 0 };
  const ammo = availableAmmoFor(tag);
  return { needsAmmo: true, hasAmmo: !!ammo, remaining: ammoRemainingCount(ammo) };
}

const weaponAmmoById = computed<Record<string, WeaponAmmoInfo>>(() => {
  const map: Record<string, WeaponAmmoInfo> = {};
  for (const { inv, item } of equippedWeapons.value) map[inv.id] = weaponAmmoInfo(inv, item);
  return map;
});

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
  return !!item && localMasteries.value.has(item.id);
}

const isTogglingMastery = ref(false);
async function toggleMastery(item: Item | null) {
  if (!item || isTogglingMastery.value) return;
  isTogglingMastery.value = true;
  try {
    const next = new Set(localMasteries.value);
    if (next.has(item.id)) next.delete(item.id);
    else next.add(item.id);
    localMasteries.value = next; // optimistic
    await updateMember({ id: props.member.id, update: { weapon_masteries: [...next] } });
  } finally {
    isTogglingMastery.value = false;
  }
}

const unarmedAttackMod = computed(() => libUnarmedAttackMod(props.member.str, props.member.proficiency_bonus));
const improvisedAttackMod = computed(() => libImprovisedAttackMod(props.member.str, props.member.dex));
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

// Thin wrappers over src/rules/weaponAttack.ts, binding in this member's scores —
// keeps the template's existing call sites (`weaponAttackMod(item)`, etc.) unchanged.
function memberScores() {
  return { str: props.member.str, dex: props.member.dex, proficiencyBonus: props.member.proficiency_bonus };
}
function weaponDamageModFor(inv: PartyInventoryItem, item: Item | null): number {
  return libWeaponDamageMod(item, memberScores(), damageMagic(inv));
}
function weaponDamageExpr(inv: PartyInventoryItem, item: Item | null): string {
  return libWeaponDamageExpr(item, memberScores(), damageMagic(inv));
}
/** The to-hit of a weapon's attack: a shot adds the piece it fires, a thrown weapon only its own magic. */
function weaponAttackMod(item: Item | null, magic: WeaponBonuses): number {
  return libWeaponAttackMod(item, memberScores(), magic);
}
const weaponShown = computed(() => Object.fromEntries(equippedWeapons.value.map(({ inv, item }) => [inv.id, attackShown(weaponAttackMod(item, magicOf.value[inv.id].fired), weaponFacts(item))])));
const throwShown = computed(() => Object.fromEntries(equippedWeapons.value.map(({ inv, item }) => [inv.id, attackShown(weaponAttackMod(item, magicOf.value[inv.id].held), THROWN_ATTACK)])));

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
async function rollWeaponAttack(inv: PartyInventoryItem, item: Item | null, override: RollMode | null = null) {
  const magic = magicOf.value[inv.id].fired;
  const rolled = await rollAttackWith(weaponAttackMod(item, magic), inv.name, override, weaponFacts(item), magic.critFrom);
  if (rolled) noteAttack(inv.id, rolled, magic);
  // Only deplete ammo once the attack has actually been made.
  if (!rolled || !item) return;
  if (weaponUsesChargesAsAmmo(item)) {
    consumeWeaponCharge(inv.id, item.charges!);
  } else {
    const tag = weaponAmmoTag(item);
    if (tag) consumeAmmo(tag);
  }
}

// Throwing a thrown weapon (javelin, dagger, …) at range: same to-hit math as
// the melee attack, then the weapon leaves the hand — one drops to the ground
// (recoverable in chat) and the equipped stack shrinks by one.
function weaponIsThrowable(inv: PartyInventoryItem, item: Item | null): boolean {
  return isThrownWeapon(inv.name, item);
}
async function rollThrowAttack(inv: PartyInventoryItem, item: Item | null, override: RollMode | null = null) {
  const magic = magicOf.value[inv.id].held;
  const rolled = await rollAttackWith(weaponAttackMod(item, magic), `${inv.name} (Thrown)`, override, THROWN_ATTACK, magic.critFrom);
  if (!rolled) return; // cancelled physical-dice prompt spends nothing
  noteAttack(inv.id, rolled, magic);
  await throwWeapon(inv, item, props.member.name);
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
/** The magic the last attack was made with, until its damage is rolled: the arrow that gave a +1 is already spent by then. */
const lastMagic = ref<Record<string, WeaponBonuses>>({});
/** What the weapon's damage is worked out with: the attack just made, else the next one. */
function damageMagic(inv: PartyInventoryItem): WeaponBonuses {
  const last = lastMagic.value[inv.id];
  return last === undefined ? magicOf.value[inv.id].fired : last;
}

/** Remembers how an attack landed for its damage panel: critical if it hits (the weapon's or the character's range), and whether the d20 was a 20. */
function noteAttack(key: string, rolled: RollResult, magic?: WeaponBonuses) {
  lastAttackCrit.value = { ...lastAttackCrit.value, [key]: rolled.isCrit };
  lastNatural20.value = { ...lastNatural20.value, [key]: landedOn20(rolled) };
  if (magic !== undefined) lastMagic.value = { ...lastMagic.value, [key]: magic };
}

function toggleDamage(invId: string) {
  damageOpenFor.value = damageOpenFor.value === invId ? null : invId;
}

function onDamageRolled(invId: string, result: RollResult) {
  emit("roll", { label: result.label, dice: result.total - result.modifier, modifier: result.modifier, total: result.total });
  // The next attack decides the next crit.
  lastAttackCrit.value = { ...lastAttackCrit.value, [invId]: false };
  lastNatural20.value = { ...lastNatural20.value, [invId]: false };
  const { [invId]: _rolled, ...others } = lastMagic.value;
  lastMagic.value = others;
  damageOpenFor.value = null;
}

/** The weapon's own damage dice; a custom weapon with no vault stats rolls as an improvised 1d4. */
function weaponBaseDice(item: Item | null): string {
  return item?.damage_rolls?.[0]?.dice ?? "1d4";
}

/** What the features' riders need to know about the attack. */
function attackShapeFor(item: Item | null): AttackShape {
  const ranged = item !== null && isRangedWeaponItem(item);
  const properties = item?.properties ?? [];
  const finesse = properties.includes("finesse");
  const strMod = libAbilityMod(props.member.str);
  const dexMod = libAbilityMod(props.member.dex);
  // Mirrors weaponAbilityMod: ammunition is Dexterity, finesse takes the better, a custom weapon the better.
  const usesStrength = item === null ? strMod >= dexMod
    : properties.includes("ammunition") ? false
    : finesse ? strMod >= dexMod
    : true;
  return { kind: "weapon", melee: !ranged, finesse, ranged, usesStrength };
}
</script>

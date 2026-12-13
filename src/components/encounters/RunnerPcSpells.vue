<template>
  <div class="detail-divider" />
  <p class="detail-section-label">Spells</p>
  <div v-for="entry in spells" :key="entry.id" class="detail-spell">
    <div class="spell-info">
      <span class="spell-level-badge">{{ entry.spell.level === 0 ? 'C' : entry.spell.level }}</span>
      <LookupName :subject="{ kind: 'spell', id: entry.spell.id, name: entry.spell.name }" class="text-caption text-foreground">{{ entry.spell.name }}</LookupName>
    </div>
    <div class="spell-rolls">
      <button
        type="button"
        class="trait-roll-btn spell-cast-btn"
        :disabled="castingId === entry.id || !castSlot(entry)"
        :title="castTitle(entry)"
        @click.stop="cast(entry)"
      >{{ castingId === entry.id ? 'Casting…' : 'Cast' }}</button>
      <button
        v-if="(entry.spell.attack_type === 'ranged_spell' || entry.spell.attack_type === 'melee_spell') && attackBonusFor(entry) !== null"
        type="button"
        class="trait-roll-btn trait-atk-btn"
        title="Roll spell attack (d20 + attack bonus)"
        @click.stop="emit('roll-d20', attackAsk(entry.spell.name, attackBonusFor(entry)!, { delivery: entry.spell.attack_type === 'melee_spell' ? 'melee' : 'ranged', with: 'spell' }))"
      >🎲 Atk {{ signedNum(attackBonusFor(entry)!) }}</button>
      <button
        v-if="entry.spell.damage_rolls?.length && entry.spell.mechanics_reviewed !== false"
        type="button"
        class="trait-roll-btn trait-dmg-btn"
        @click.stop="entry.spell.effects?.length ? openEffectResolution(entry) : rollDamage(entry)"
      >🎲 {{ entry.spell.effects?.length ? "Resolve" : entry.spell.damage_rolls[0].dice }}</button>
      <span v-if="entry.spell.mechanics_reviewed === false" class="text-2xs text-ink-caution" :title="ROLL_BY_HAND_HINT">Roll by hand</span>
      <button
        v-if="entry.spell.attack_type === 'save' && saveDcFor(entry)"
        type="button"
        class="trait-roll-btn spell-save-btn"
        title="Announce saving throw to the table"
        @click.stop="emit('roll-spell-save', entry.spell, saveDcFor(entry)!)"
      >DC {{ saveDcFor(entry) }} {{ entry.spell.save_attribute }}</button>
    </div>
    <!-- A feature rider for a spell (Potent Spellcasting): the DM ticks it for the PC before the dice are thrown (#1409) -->
    <SpellDamagePicker
      v-if="pendingDamage?.entryId === entry.id"
      class="w-full"
      :member="member"
      :features="features"
      :spell-level="entry.spell.level"
      :lines="pendingDamage.lines"
      :label="entry.spell.name"
      :can-crit="makesAttackRoll(entry.spell)"
      :sender-name="senderName"
      :silent="silent"
      @rolled="onPickerRolled($event)"
      @cancel="pendingDamage = null"
    />
  </div>
  <SpellEffectResolver
    :member="member"
    :features="features"
    :spell="pendingResolution?.spell ?? null"
    :cast-level="pendingResolution?.castLevel ?? 0"
    :character-level="levelsSpentByMember"
    :spellcasting-modifier="pendingResolution?.modifier ?? 0"
    @close="pendingResolution = null"
  />
  <PutItOnDialog v-bind="putOnDialog" @confirm="confirmPutOn" @close="dismissPutOn" />
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useTestRun } from "@/composables/encounters/useTestRun";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { levelsSpent } from "@/lib/party/classLabel";
import type { CharacterSpellEntry, Spell } from "@/types/spell.types";
import type { PartyMember } from "@/types/party.types";
import { pickSpellcastingStats, type SpellcastingClassStats } from "@/types/multiclass.types";
import { signedNum } from "@/lib/utils";
import { castDamageRolls } from "@/rules/spellDamageScaling";
import { availableSlotsForSpell } from "@/rules/spellSlots";
import { grantAttackBonus, grantSaveDc } from "@/rules/spellGrantStats";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { useCastCharacterSpell } from "@/composables/party/useParty";
import { useConcentration } from "@/composables/party/useConcentration";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { useToast } from "@/composables/useToast";
import { ROLL_BY_HAND_HINT, ROLL_BY_HAND_NOTICE } from "@/rules/spellcastingPolicy";
import LookupName from "@/components/common/entity/LookupName.vue";
import SpellEffectResolver from "@/components/spells/SpellEffectResolver.vue";
import PutItOnDialog from "@/components/spells/PutItOnDialog.vue";
import { useSpellEffectOffer } from "@/composables/party/useSpellEffectOffer";
import SpellDamagePicker from "@/components/features/SpellDamagePicker.vue";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { RollResult } from "@/lib/dice/dice";
import type { SpellDamageLine } from "@/composables/spells/useSpellDamageRoll";
import { spellShape } from "@/rules/features/resolve";
import { attackAsk, type RunnerD20Ask } from "@/composables/encounters/runnerD20";

const props = defineProps<{
  member: PartyMember;
  spells: CharacterSpellEntry[];
  casterType: string;
  spellSaveDc: number | null;
  spellAttackBonus: number | null;
  spellcastingByClass?: SpellcastingClassStats[];
  /** The member's resolved features, built once by the panel: they offer the riders a spell's damage can take. */
  features: CharacterFeatures;
  /** Who the damage roll is posted as in the chat, and whether it is posted at all. */
  senderName?: string;
  silent?: boolean;
}>();

// Cantrip scaling follows the levels spent on classes, not the character's level (which counts unspent ones too).
const { data: memberClasses } = useCharacterClasses(computed(() => props.member.id));
const levelsSpentByMember = computed(() => levelsSpent(memberClasses.value));
const { mutateAsync: commitCast } = useCastCharacterSpell();
const { afterCast: putOnAfterCast, confirm: confirmPutOn, dismiss: dismissPutOn, dialog: putOnDialog } = useSpellEffectOffer();
const { prepareConcentration } = useConcentration();
const { sendFlavorMessage } = useCampaignMessages();
const { reportChatFailure } = useChatSendFailure();
const testRun = useTestRun();
const toast = useToast();
const castingId = ref<string | null>(null);
const lastCastLevels = ref<Record<string, number>>({});
const pendingResolution = ref<{ spell: Spell; castLevel: number; modifier: number } | null>(null);
// The scores in effect (gear and features over the stored ones): an innate spell casts off the ability the character has, not the one written.
const { castingOf } = useMemberScores();
function statsFor(entry: CharacterSpellEntry) {
  return pickSpellcastingStats(props.spellcastingByClass ?? [], entry.source_class_id);
}
function attackBonusFor(entry: CharacterSpellEntry): number | null {
  return grantAttackBonus(entry, castingOf(props.member), statsFor(entry), props.spellAttackBonus);
}
function saveDcFor(entry: CharacterSpellEntry): number | null {
  return grantSaveDc(entry, castingOf(props.member), statsFor(entry), props.spellSaveDc);
}
function openEffectResolution(entry: CharacterSpellEntry, castLevel = lastCastLevels.value[entry.id] ?? entry.spell.level) {
  pendingResolution.value = {
    spell: entry.spell,
    castLevel,
    modifier: (attackBonusFor(entry) ?? 0) - props.member.proficiency_bonus,
  };
}

/** The spell whose damage waits on the rider picker, with the lines it will roll. */
const pendingDamage = ref<{ entryId: string; lines: SpellDamageLine[] } | null>(null);

/** The picker posts its own roll, so the DM's last-roll banner is told from its results, as the roll-spell path sets it; the last line stays shown. */
function onPickerRolled(results: RollResult[]) {
  pendingDamage.value = null;
  for (const result of results) emit("damage-rolled", result);
}

function makesAttackRoll(spell: Spell): boolean {
  return spell.attack_type === "melee_spell" || spell.attack_type === "ranged_spell";
}

/** A spell a feature offers a rider for (by its own level, never the slot) waits for the ticks; any other rolls at once as before. */
function rollDamage(entry: CharacterSpellEntry) {
  if (props.features.riders(spellShape(entry.spell.level)).length > 0) {
    pendingDamage.value = { entryId: entry.id, lines: castDamageRolls(entry.spell, lastCastLevels.value[entry.id] ?? entry.spell.level, levelsSpentByMember.value) };
    return;
  }
  emit("roll-spell", spellForLastCast(entry));
}

function spellForLastCast(entry: CharacterSpellEntry): Spell {
  const spell = entry.spell;
  const castLevel = lastCastLevels.value[entry.id] ?? spell.level;
  return { ...spell, damage_rolls: castDamageRolls(spell, castLevel, levelsSpentByMember.value), higher_level_damage: null };
}

function castSlot(entry: CharacterSpellEntry) {
  if (entry.source_type !== "class") {
    return entry.uses_per_day !== null && !entry.uses_remaining
      ? null
      : { level: 0, max: 0, used: 0, pool: "spellcasting" as const, recovery: "none" as const };
  }
  const spell = entry.spell;
  if (spell.level === 0) return { level: 0, max: 0, used: 0, pool: "spellcasting" as const, recovery: "none" as const };
  return availableSlotsForSpell(spell.level, props.member.spell_slots)[0] ?? null;
}

function castTitle(entry: CharacterSpellEntry): string {
  const slot = castSlot(entry);
  if (!slot) return entry.source_type === "class" ? "No suitable spell slot remaining" : "No uses remaining";
  if (entry.source_type !== "class") return `Cast from ${entry.source_label ?? entry.source_type}`;
  const spell = entry.spell;
  return spell.level === 0 ? "Cast cantrip" : `Cast using a level ${slot.level} ${slot.pool} slot`;
}

async function cast(entry: CharacterSpellEntry) {
  if (castingId.value) return;
  const slot = castSlot(entry);
  if (!slot) return;
  castingId.value = entry.id;
  try {
    const resolvedCastLevel = entry.source_type === "class" ? slot.level : entry.spell.level;
    const concentrationState = entry.spell.concentration
      ? await prepareConcentration(props.member, entry.spell, { castAtLevel: resolvedCastLevel })
      : null;
    if (entry.spell.concentration && !concentrationState) return;
    await commitCast({
      partyMemberId: props.member.id,
      slotLevel: slot.level,
      pool: slot.pool,
      concentrationState,
      characterSpellId: entry.id,
    });
    lastCastLevels.value = { ...lastCastLevels.value, [entry.id]: resolvedCastLevel };
    const attackBonus = attackBonusFor(entry);
    const saveDc = saveDcFor(entry);
    let castText = `casts ${entry.spell.name}${resolvedCastLevel > entry.spell.level ? ` at level ${resolvedCastLevel}` : ""}`;
    if (entry.spell.level > 0 && attackBonus !== null
      && (entry.spell.attack_type === "ranged_spell" || entry.spell.attack_type === "melee_spell")) {
      castText += ` (Atk ${signedNum(attackBonus)})`;
    } else if (entry.spell.level > 0 && saveDc !== null && entry.spell.attack_type === "save") {
      castText += entry.spell.save_attribute ? ` (DC ${saveDc} ${entry.spell.save_attribute})` : ` (DC ${saveDc})`;
    }
    if (entry.source_type !== "class" && entry.source_label) castText += ` [${entry.source_label}]`;
    await sendFlavorMessage(castText, "spell").catch((e) => reportChatFailure(e, "announce the cast in the chat"));
    if (concentrationState) await sendFlavorMessage(`begins concentrating on ${entry.spell.name}`, entry.spell.name).catch((e) => reportChatFailure(e, "announce the cast in the chat"));
    // What the spell does while it lasts goes on somebody once the cast has set the concentration it asks for.
    if (!testRun.active()) await putOnAfterCast(entry.spell, props.member.id);
    if (entry.spell.mechanics_reviewed !== false && entry.spell.effects?.length) {
      openEffectResolution(entry, resolvedCastLevel);
    } else if (entry.spell.mechanics_reviewed === false) {
      toast.info(ROLL_BY_HAND_NOTICE);
    }
  } catch (error) {
    toast.error(toast.fromError(error));
  } finally {
    castingId.value = null;
  }
}

const emit = defineEmits<{
  "roll-spell": [spell: Spell];
  "damage-rolled": [result: RollResult];
  "roll-d20": [ask: RunnerD20Ask];
  "roll-spell-save": [spell: Spell, dc: number];
}>();
</script>

<style scoped>
@reference "@/assets/main.css";

.detail-divider {
  @apply border-t border-border/60 my-1;
}

.detail-section-label {
  @apply text-eyebrow font-bold text-muted-foreground mt-1;
}

.detail-spell {
  @apply flex flex-wrap items-center justify-between gap-2 py-1 border-b border-border/30 last:border-b-0;
}

.spell-info {
  @apply flex items-center gap-1.5 min-w-0 flex-1;
}

.spell-level-badge {
  @apply text-label font-bold text-muted-foreground bg-muted rounded px-1 shrink-0;
}

.spell-rolls {
  @apply flex items-center gap-1 shrink-0;
}

.trait-roll-btn {
  @apply inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-label font-semibold cursor-pointer transition-colors whitespace-nowrap;
}

.trait-dmg-btn {
  @apply bg-destructive/15 text-destructive border border-destructive/30 hover:bg-destructive/25;
}

.trait-atk-btn {
  @apply bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20;
}

.spell-save-btn {
  @apply text-ink-caution  bg-tone-caution/10 border border-tone-caution/30 hover:bg-tone-caution/20;
}

.spell-cast-btn {
  @apply bg-tone-arcane/10 text-ink-arcane border border-tone-arcane/30 hover:bg-tone-arcane/20 disabled:opacity-40 disabled:cursor-not-allowed;
}
</style>

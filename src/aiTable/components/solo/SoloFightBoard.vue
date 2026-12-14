<template>
  <!-- The fight at the table (Solo Table canvas, frames 12 to 16). It has no place of its own on the page: its three
       parts go where the table screen keeps room for them. The map sits above the story, the turn's controls take
       the top of the sheet column, and the scene column becomes the fight's own. Nothing here is the Dungeon
       Master's: no fog brush, no stat blocks, no "End fight". -->
  <Teleport defer :to="`#${slots.map}`">
    <div class="relative size-full">
      <div v-if="!host.opened.value || !played" class="flex size-full items-center justify-center" role="status">
        <BannerLoader class="h-8" />
      </div>
      <template v-else>
        <SoloFightMap
          :encounter-id="encounterId"
          :played-instance-id="played.instance_id"
          :can-move="host.yourTurn.value && !busy"
          :speed-feet="speedFeet"
          :moved-feet="movedFeet"
          :dash-feet="dashFeet"
          :before-leaving="host.leaveReach"
          :arming="attack.state.value.step === 'aiming'"
          @moved="onMoved"
          @target="onTarget"
          @sight="(cells) => (sightNow = cells)"
        />
        <!-- "The initiative card lies over the map so it cannot be missed, and it is the same card as any other roll
             of yours." (frame 12) -->
        <div v-if="host.asksInitiative.value && host.initiative.value" class="absolute inset-0 flex items-center justify-center bg-background/40 p-4">
          <SoloRollAsk
            class="w-full max-w-md shadow-lg"
            :ask="{ label: 'Roll for initiative', kind: 'check', ability: 'dex', skill: null }"
            :bonus="host.initiative.value.bonus"
            :modes="host.initiative.value.modes"
            :reasons="host.initiative.value.reasons"
            :one-shots="host.initiative.value.oneShots"
            :offers="host.initiative.value.offers"
            :dice="host.initiative.value.dice"
            :floor="host.initiative.value.floor"
            :busy="host.rollingInitiative.value"
            @roll="onInitiative"
          />
        </div>
      </template>
    </div>
  </Teleport>

  <Teleport defer :to="`#${slots.turn}`">
    <SoloDeathSave
      v-if="host.yourTurn.value && played && played.hp <= 0"
      :round="host.round.value"
      :successes="member.death_save_successes"
      :failures="member.death_save_failures"
      :check="deathCheck"
      :busy="resolving"
      @rolled="onDeathSave"
    />
    <SoloTurn
      v-else-if="host.yourTurn.value && played && host.budget.value"
      :member="member"
      :round="host.round.value"
      :hp="playedHp(played)"
      :speed-feet="speedFeet"
      :moved-feet="movedFeet"
      :budget="host.budget.value"
      :armed-key="armedKey"
      :busy="busy"
      @attack="(row) => attack.aim(row)"
      @cancel-attack="attack.cancel()"
      @act="onAct"
      @draw="onDraw"
      @end="host.endTurn()"
    />
  </Teleport>

  <Teleport defer :to="`#${slots.roster}`">
    <SoloFightRoster
      :name="host.encounterName.value"
      :started="host.started.value"
      :round="host.round.value"
      :seen="host.seen.value"
      :active-instance-id="host.activeInstanceId.value"
    />
  </Teleport>

  <!-- Your attack's dice, asked where every roll of yours is asked: above the composer (frame 13). -->
  <Teleport defer :to="`#${slots.roll}`">
    <!-- A creature is walking out of your reach: the fight waits while you strike it with your Reaction or let it
         go (the maintainer: "a reaction button which briefly pauses the game ... without the game steamrolling
         forward", Space to take it). -->
    <section v-if="provoked && attack.state.value.step === 'idle'" class="mx-auto mb-2 flex w-full max-w-176 flex-col gap-2 rounded-md border border-primary bg-card px-3.5 py-3" aria-label="Your reaction" data-testid="solo-react">
      <span class="text-eyebrow text-primary">Your reaction</span>
      <p class="text-body text-foreground">{{ provoked.name }} is leaving your reach. Strike as it goes?</p>
      <div class="flex flex-wrap items-center gap-2">
        <AppButton variant="primary" size="md" :aria-label="`Opportunity attack with ${provoked.row.name}`" @click="takeReaction()">
          <span>Opportunity attack: {{ provoked.row.name }}</span><span class="ml-1.5 hidden sm:inline-flex"><KeyCap>Space</KeyCap></span>
        </AppButton>
        <AppButton variant="outline" size="md" label="Let it go" @click="letItGo()" />
      </div>
    </section>
    <!-- Shield or Counterspell: the turn is paused at the moment and the fight waits for the answer. A second offer in the same turn is a new card. -->
    <SoloReactCard v-if="reacting" :key="reacting.key" :offer="reacting.offer" :name-of="nameOf" @answer="answerReaction" />
    <!-- Hide is a Dexterity (Stealth) check: asked like any roll of yours, with a way back out before it is made. -->
    <div v-if="hideAsk && attack.state.value.step === 'idle'" class="mx-auto flex w-full max-w-176 flex-col gap-1" data-testid="solo-hide-ask">
      <SoloRollAsk :ask="hideAsk" :bonus="hideCheck ? hideCheck.bonus : null" :modes="hideCheck?.modes" :reasons="hideCheck?.reasons" :one-shots="hideCheck?.oneShots" :offers="hideCheck?.offers" :dice="hideCheck?.dice" :floor="hideCheck?.floor" :busy="resolving" @roll="onHide" />
      <AppButton variant="ghost" size="sm" label="Not now" class="self-end" @click="hideAsk = null" />
    </div>
    <!-- Search is the same kind of ask: a Wisdom (Perception) check, with a way back out before it is made. -->
    <div v-else-if="searchAsk && attack.state.value.step === 'idle'" class="mx-auto flex w-full max-w-176 flex-col gap-1" data-testid="solo-search-ask">
      <SoloRollAsk :ask="searchAsk" :bonus="searchCheck ? searchCheck.bonus : null" :modes="searchCheck?.modes" :reasons="searchCheck?.reasons" :one-shots="searchCheck?.oneShots" :offers="searchCheck?.offers" :dice="searchCheck?.dice" :floor="searchCheck?.floor" :busy="resolving" @roll="onSearch" />
      <AppButton variant="ghost" size="sm" label="Not now" class="self-end" @click="searchAsk = null" />
    </div>
    <SoloRollAsk
      v-else-if="attack.state.value.step === 'to_hit'"
      :ask="{ label: `${attack.state.value.row.name}: to hit`, kind: 'check', ability: 'str', skill: null }"
      :bonus="attack.toHitCard.value ? attack.toHitCard.value.bonus : null"
      :modes="attack.toHitCard.value?.modes"
      :reasons="attack.toHitCard.value?.reasons"
      :one-shots="attack.toHitCard.value?.oneShots"
      :offers="attack.toHitCard.value?.offers"
      engine-scored
      :busy="resolving"
      @roll="onToHit"
    />
    <section v-else-if="attack.state.value.step === 'damage'" class="mx-auto mb-2 flex w-full max-w-176 flex-col gap-2 rounded-md border border-border bg-card px-3.5 py-3" aria-label="Your damage" data-testid="solo-damage-ask">
      <span class="text-eyebrow text-primary">{{ attack.state.value.critical ? "A critical hit: your damage" : "A hit: your damage" }}</span>
      <!-- Extra damage the wielder decides on (a Flame Tongue's command word): ticked before the dice, so the dice asked for match what is rolled. -->
      <div v-if="attack.state.value.choices.length > 0" class="flex flex-wrap gap-x-4 gap-y-1" data-testid="solo-damage-choices">
        <AppCheckbox v-for="(choice, i) in attack.state.value.choices" :key="i" v-model="ticked" :value="String(i)" :label="`${choice.label} (${choice.part.dice}${choice.part.type ? ` ${choice.part.type}` : ''})`" :disabled="resolving" />
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <AppButton variant="primary" size="md" label="Roll it here" :disabled="resolving" @click="onDamage(null)" />
        <template v-if="damagePlan.length > 0">
          <span class="text-caption text-muted-foreground">or I rolled</span>
          <label v-for="(sides, i) in damagePlan" :key="i" class="flex items-center gap-1 text-caption text-muted-foreground">
            <span>d{{ sides }}</span>
            <AppInput v-model.number="typedDamage[i]" type="number" size="md" class="w-14" :aria-label="`The face of die ${i + 1}, a d${sides}`" :disabled="resolving" />
          </label>
          <AppButton variant="outline" size="md" label="Use my roll" :disabled="resolving || !typedDamageOk" @click="onDamage(typedDamage)" />
        </template>
      </div>
      <p v-for="note in damageNotes" :key="note" class="text-caption text-muted-foreground" data-testid="solo-damage-note">{{ note }}</p>
      <p v-if="attackError" class="text-caption text-destructive" role="alert">{{ attackError }}</p>
    </section>
  </Teleport>
</template>

<script setup lang="ts">
import type { FoeMoment } from "@/aiTable/public/foeLine";
import { computed, ref, watch } from "vue";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useCombatantHpMax } from "@/composables/party/useHpMax";
import { useDrawWeapon } from "@/aiTable/composables/useDrawWeapon";
import { useCharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { dieRuleNotes } from "@/rules/features/damageRoll";
import { weaponDiceFor } from "@/rules/features/resolve";
import { usePcAttackRows } from "@/composables/encounters/usePcAttackRows";
import type { PcAttackRow } from "@/types/pcAttack.types";
import { useHotkeys } from "@/composables/useHotkeys";
import SoloReactCard from "@/aiTable/components/solo/SoloReactCard.vue";
import type { ReactionAnswer, ReactionOffer } from "@/rules/fight/reactionOffer";
import KeyCap from "@/components/common/controls/KeyCap.vue";
import { actOutcome, hideAction, searchOutcome, type ActKind } from "@/aiTable/lib/fight/acts";
import type { FogCellKey } from "@/lib/battlemap/fogMask";
import { statBlockPassive } from "@/rules/skillCheck";
import { useTableCheck } from "@/aiTable/composables/useTableCheck";
import { turnFeet } from "@/aiTable/lib/fight/turnFeet";
import { characterSpeeds } from "@/rules/fight/creatureSpeed";
import { useWildshapeForm } from "@/composables/party/useWildshapeForm";
import { useTableD20Extras } from "@/aiTable/composables/useTableD20Extras";
import { useSoloAttack } from "@/aiTable/composables/useSoloAttack";
import { useSoloFightHost, type SoloFightEnd } from "@/aiTable/composables/useSoloFightHost";
import { useToast } from "@/composables/useToast";
import type { BoardLine } from "@/aiTable/lib/fight/boardLines";
import { useTableHelpers } from "@/aiTable/composables/useTableHelpers";
import { useTableFoes } from "@/aiTable/composables/useTableFoes";
import type { FightChange, FightTurn } from "@/aiTable/lib/fight/fightChange";
import { damageDicePlan } from "@/rules/fight/pcAttacks/entry";
import type { RollAnswer, RollAsk, RollPick } from "@/aiTable/lib/soloTypes";
import { answerTotal } from "@/aiTable/lib/tableRoll";
import { DEATH_SAVE } from "@/aiTable/lib/checkBonus";
import { HIDDEN } from "@/rules/fight/stances";
import type { RunCombatant } from "@/types/encounter.types";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { PartyMember } from "@/types/party.types";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { deathSaveRollOutcome, dyingStatus } from "@/rules/dying";
import { deathSaveBoonBonus } from "@/rules/fight/boons";
import { rollDie } from "@/lib/dice/dice";
import SoloDeathSave from "./SoloDeathSave.vue";
import SoloFightMap from "./SoloFightMap.vue";
import SoloFightRoster from "./SoloFightRoster.vue";
import SoloRollAsk from "./SoloRollAsk.vue";
import SoloTurn from "./SoloTurn.vue";

// Mounted by `SoloFightStage` once the fight is open on the server: everything here may send the fight commands.
const { encounterId, member, slots, helperTurn, foeLine } = defineProps<{
  encounterId: string;
  /** Asks the story for the turn of someone with the party whom the rules cannot play; settles when it has been told. */
  helperTurn: (name: string) => Promise<void>;
  /** A foe that can speak says a line: the story's to tell, like a helper's turn. */
  foeLine: (name: string, moment: FoeMoment) => Promise<void>;
  /** The character the player plays. */
  member: PartyMember;
  /** The ids of the four places on the table screen the fight's parts go to. */
  slots: { map: string; turn: string; roster: string; roll: string };
}>();
const emit = defineEmits<{
  /** What happened on the board, for the story. `byServer` is true for what the rules rolled, false for the player's own dice. */
  lines: [lines: BoardLine[], byServer: boolean];
  /** The fight ended by itself. */
  over: [how: SoloFightEnd];
  /** The fight is gone (ended elsewhere, or refused by the server). */
  lost: [];
  /** Whose turn it is and what the player's turn still holds: the composer and the Narrator go by it. */
  turn: [state: FightTurn];
}>();

const store = useEncounterRunStore();
const toast = useToast();
const { mutateAsync: updateMember } = useUpdatePartyMember();
const { ruleset } = useTableRuleset();
// The played character's hit points: the maximum it was seeded with (its features in it) with its own conditions on it, and never above it.
const { hpOf } = useCombatantHpMax();
const playedHp = (c: RunCombatant) => {
  const { hp, max } = hpOf(c);
  return { hp, maxHp: max };
};

const d20Extras = useTableD20Extras(() => member);
const { quiet: helpersQuiet } = useTableHelpers();
const { talk: foesTalk } = useTableFoes();
const host = useSoloFightHost({
  encounterId: computed(() => encounterId),
  memberId: () => member.id,
  extras: () => d20Extras.value,
  onLines: (lines) => emit("lines", lines, true),
  onOver: (how) => emit("over", how),
  onLost: () => emit("lost"),
  onHelperTurn: (name) => helperTurn(name),
  helpersQuiet: () => helpersQuiet.value,
  onFoeLine: (name, moment) => foeLine(name, moment),
  foesTalk: () => foesTalk.value,
  onProvoked: (moverId) => offerReaction(moverId),
  onReaction: (offer) => askReaction(offer),
  onReactionAnswered: () => (reacting.value = null),
});
const played = host.played;

// A Dash lasts the turn (`turnFeet`).
const dashed = ref(false);
watch(() => `${host.round.value}:${host.activeInstanceId.value}`, () => (dashed.value = false));
// The speed is the rules' answer (`characterSpeeds`): features, worn gear and the conditions the fight has put on the character are in
// it, and a Wild Shape form's walk replaces its own. Until a shaped form's speed is read nothing says it, so the token does not move.
const { activeWildshape, beastMonster } = useWildshapeForm(() => member);
const walkFeet = computed(() => {
  const speeds = characterSpeeds({
    member,
    form: activeWildshape.value ? { speed: beastMonster.value?.stat_block?.speed } : null,
    creature: { ...(d20Extras.value === null ? {} : d20Extras.value), conditions: played.value ? played.value.conditions : member.conditions },
    ruleset: ruleset.value,
  });
  return speeds === null ? 0 : speeds.speeds.walk;
});
const feet = computed(() => turnFeet({ walkFeet: walkFeet.value, dashed: dashed.value, actionUsed: !played.value || played.value.action_used === true }));
const speedFeet = computed(() => feet.value.speedFeet);
const dashFeet = computed(() => feet.value.dashFeet);
const movedFeet = computed(() => (played.value?.movement_used === undefined ? 0 : played.value.movement_used));

// What the character's features do to a hit's dice (Great Weapon Fighting). Dice thrown at the table are rerolled by hand, so the card says so.
const { granted } = useCharacterFeatures(computed(() => member));
const weaponDice = (row: PcAttackRow) => (row.shape === null ? null : weaponDiceFor(granted.value, row.shape));
const damageNotes = computed(() => {
  const rules = attack.damageDiceRules.value;
  return rules === null ? [] : dieRuleNotes(rules);
});
const attack = useSoloAttack({ attackerId: () => (played.value ? played.value.instance_id : ""), ruleset: () => ruleset.value, extras: () => d20Extras.value, weaponDice });
const resolving = ref(false);
const attackError = ref<string | null>(null);
const busy = computed(() => resolving.value || attack.state.value.step === "to_hit" || attack.state.value.step === "damage");
const armedKey = computed(() => (attack.state.value.step === "aiming" ? attack.state.value.row.key : null));

// The dice the damage asks for, so a player who rolled at the table has one field per die.
// The extras the player ticked (by place in the step's choices): their dice are asked for with the rest, and rolled with them.
const ticked = ref<string[]>([]);
const chosenParts = computed(() => {
  const s = attack.state.value;
  return s.step === "damage" ? s.choices.filter((_, i) => ticked.value.includes(String(i))).map((c) => c.part) : [];
});
const damagePlan = computed(() => {
  const s = attack.state.value;
  if (s.step !== "damage") return [];
  return damageDicePlan([...s.parts, ...chosenParts.value], s.critical);
});
const typedDamage = ref<number[]>([]);
watch(damagePlan, (plan) => (typedDamage.value = plan.map(() => Number.NaN)));
watch(() => attack.state.value.step, () => (ticked.value = []));
const typedDamageOk = computed(() =>
  damagePlan.value.length > 0 && damagePlan.value.every((sides, i) => Number.isInteger(typedDamage.value[i]) && typedDamage.value[i] >= 1 && typedDamage.value[i] <= sides),
);

function onInitiative(answer: RollAnswer): void {
  host.rollInitiative(answerTotal(answer));
}

function onMoved(feet: number): void {
  if (played.value) emit("lines", [{ kind: "margin", text: `${played.value.name} moves ${feet} feet` }], false);
}

function onTarget(instanceId: string): void {
  try {
    attack.pickTarget(instanceId);
  } catch (error) {
    toast.error(toast.fromError(error, "That cannot be attacked."));
  }
}

async function settle(run: () => Promise<BoardLine[]>): Promise<void> {
  resolving.value = true;
  attackError.value = null;
  try {
    const lines = await run();
    if (lines.length > 0) emit("lines", lines, false);
  } catch (error) {
    attackError.value = toast.fromError(error, "That roll could not be used.");
  } finally {
    resolving.value = false;
  }
}

// The engine composes every source once, with the player's pick: the card's combined mode only counted the dice.
const onToHit = (answer: RollAnswer, pick: RollPick) => settle(() => attack.rollToHit({ faces: answer.faces, atTable: answer.atTable, mode: pick.chosen, accepted: pick.accepted, won: pick.won }));
const onDamage = (faces: number[] | null) => settle(() => attack.rollDamage(faces === null ? { roll: true } : { faces: [...faces], atTable: true }, chosenParts.value));

// What the turn holds, told to the page whenever it changes: sent to the Narrator with every message, and
// what the composer opens and closes on.
watch(
  () => {
    const b = host.budget.value;
    return { yours: host.yourTurn.value, action: b?.action === true, bonus: b?.bonus === true, reaction: b?.reaction === true, words: b?.words === true };
  },
  (state) => emit("turn", state),
  { immediate: true, deep: true },
);

/**
 * Carries out what the Narrator's ruling does to the fight (frame 15): what it cost the turn, a condition or
 * damage on a creature, the fight's end. The server checked it against the fight; a name the board no longer has
 * (the creature left meanwhile) is passed over.
 */
function apply(change: FightChange): void {
  const me = played.value;
  if (!me) return;
  const named = (name: string) => store.combatants.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  const lines: BoardLine[] = [];
  if (change.costs === "action") store.setActionUsed(me.instance_id, true);
  if (change.costs === "bonus") store.setBonusUsed(me.instance_id, true);
  if (change.costs === "reaction" && me.reactionUsed !== true) store.toggleReaction(me.instance_id);
  if (change.costs !== "nothing") lines.push({ kind: "margin", text: `Your ${{ action: "Action", bonus: "Bonus Action", reaction: "Reaction" }[change.costs]} is spent` });
  if (change.condition) {
    const target = named(change.condition.target);
    if (target) {
      store.applyCondition(target.instance_id, { name: change.condition.name, ends: { kind: "rounds", remaining: change.condition.rounds } });
      lines.push({ kind: "margin", text: `${target.name} is ${change.condition.name} for ${change.condition.rounds === 1 ? "a round" : `${change.condition.rounds} rounds`}` });
    }
  }
  if (change.damage) {
    const target = named(change.damage.target);
    if (target) {
      store.adjustHp(target.instance_id, -change.damage.amount);
      // Drawn as a roll, like every other number that changes the fight: a quiet line was easy to miss, and the
      // narration alone ("it staggers but remains upright") did not say the creature was hurt.
      lines.push({
        kind: "roll",
        die: change.damage.amount,
        label: `${target.name} takes ${change.damage.amount}${change.damage.type ? ` ${change.damage.type}` : ""} damage`,
        detail: "The Narrator's ruling",
        critical: false,
      });
    }
  }
  if (lines.length > 0) emit("lines", lines, true);
  if (change.ends) void host.finish(change.ends);
}

defineExpose({ apply, spendWords: () => host.spendWords() });

/**
 * The death save (SRD 5.1 "Death Saving Throws", through `deathSaveRollOutcome`). The pips are the character's own
 * and live on their sheet, as at any table: the sheet is written and the fight takes it from there. Then the turn
 * is over, unless the die put them back on their feet; three failures or three successes end the fight for them.
 */
async function onDeathSave(face: number, atTable: boolean): Promise<void> {
  const me = played.value;
  if (!me || resolving.value) return;
  resolving.value = true;
  try {
    // PHB "Bless": a death save is a saving throw, so a boon the fight gave the character adds its die, rolled by the app (the player
    // was asked for the d20 only). The natural 1 and 20 decide on the d20 alone.
    const bonus = deathSaveBoonBonus(face, me.conditions, rollDie);
    const out = deathSaveRollOutcome({ successes: member.death_save_successes, failures: member.death_save_failures }, member.conditions, face, bonus);
    await updateMember({
      id: member.id,
      update: {
        death_save_successes: out.saves.successes,
        death_save_failures: out.saves.failures,
        conditions: out.conditions,
        ...(out.current_hp === null ? {} : { current_hp: out.current_hp }),
      },
    });
    emit("lines", [{ kind: "roll", die: face, label: `${me.name}'s death save: ${out.label}`, detail: `d20 (${face})${atTable ? " · rolled at the table" : ""}`, critical: face === 20 }], false);
    const status = dyingStatus(out.current_hp === null ? 0 : out.current_hp, out.saves);
    if (status === "dead" || status === "stable") {
      emit("lines", [{ kind: "margin", text: status === "dead" ? `${me.name} dies` : `${me.name} is stable, and out of the fight`, tone: "end" }], false);
      void host.finish("you_fell");
    } else if (status === "dying") host.endTurn();
    // Back up at 1 hit point: the turn goes on, and the controls return once the fight has read the sheet.
  } catch (error) {
    toast.error(toast.fromError(error, "The death save could not be kept. Roll it again."));
  } finally {
    resolving.value = false;
  }
}

const { draw: drawWeapon } = useDrawWeapon(() => member);

/** Drawing a carried weapon spends the turn's one small thing, and only once the inventory has really changed. */
async function onDraw(rowId: string): Promise<void> {
  if (resolving.value || host.budget.value?.smallThing !== true) return;
  resolving.value = true;
  try {
    const line = await drawWeapon(rowId);
    host.spendSmallThing();
    emit("lines", [{ kind: "margin", text: line }], false);
  } catch (error) {
    toast.error(toast.fromError(error, "That weapon could not be drawn."));
  } finally {
    resolving.value = false;
  }
}

// ── Your Reaction: Shield or Counterspell, asked while the server holds the creature's turn ─────────────────────────
const nameOf = (instanceId: string): string => store.combatants.find((c) => c.instance_id === instanceId)?.name ?? "Someone";
const reacting = ref<{ key: number; offer: ReactionOffer; done: (answer: ReactionAnswer) => void } | null>(null);
let reactionAsks = 0;
function askReaction(offer: ReactionOffer): Promise<ReactionAnswer> {
  return new Promise((resolve) => {
    reacting.value = { key: ++reactionAsks, offer, done: resolve };
  });
}
// The card stays, its buttons off, until the server has answered (`onReactionAnswered`).
function answerReaction(answer: ReactionAnswer): void {
  reacting.value?.done(answer);
}

// ── Your Reaction: an opportunity attack on a creature that walks out of your reach ────────────────────────────────
const { all: attackRows } = usePcAttackRows(() => member);
const provoked = ref<{ moverId: string; name: string; row: PcAttackRow; done: () => void } | null>(null);

/** Offers the strike and settles when it has been made or let go. Nothing to strike with, nothing offered. */
function offerReaction(moverId: string): Promise<void> {
  // PHB 2014 "Opportunity Attacks": one melee attack. The first melee row is the weapon in hand, else the unarmed strike.
  const row = attackRows.value.find((r) => r.kind === "melee" && r.offHand !== true);
  const mover = store.combatants.find((c) => c.instance_id === moverId);
  if (!row || !mover) return Promise.resolve();
  return new Promise((resolve) => {
    provoked.value = { moverId, name: mover.name, row, done: resolve };
  });
}
function letItGo(): void {
  const offered = provoked.value;
  provoked.value = null;
  offered?.done();
}
function takeReaction(): void {
  const offered = provoked.value;
  if (!offered) return;
  struck = true;
  if (played.value) emit("lines", [{ kind: "margin", text: `${played.value.name} strikes at ${offered.name} as it leaves` }], false);
  attack.strike(offered.row, offered.moverId);
}
// The strike is the ordinary attack flow; the fight goes on once it has come back to rest.
let struck = false;
watch(
  () => attack.state.value.step,
  (step) => {
    if (step === "idle" && struck && provoked.value) {
      struck = false;
      letItGo();
    }
  },
);
useHotkeys(() => (provoked.value && attack.state.value.step === "idle" ? [{ combo: "space", description: "Take your opportunity attack", handler: () => takeReaction() }] : []));

// Hiding: the roll is asked first and the Action is spent when it is made, so backing out costs nothing.
const hideAsk = ref<RollAsk | null>(null);
const hideCheck = useTableCheck(() => member, hideAsk);
// Searching asks a Wisdom (Perception) check the same way and spends the Action when it is made.
const searchAsk = ref<RollAsk | null>(null);
const searchCheck = useTableCheck(() => member, searchAsk);
const deathCheck = useTableCheck(() => member, () => DEATH_SAVE);
watch(() => host.yourTurn.value, (yours) => {
  if (!yours) {
    hideAsk.value = null;
    searchAsk.value = null;
  }
});

// The squares the character sees now (the map reports them): a 2014 Hide is weighed against the foes standing in them.
const sightNow = ref<ReadonlySet<FogCellKey>>(new Set());
/** A foe's passive Perception from its stat block; null for a creature with no block here (an NPC, a stranger). */
function passiveOf(c: RunCombatant): number | null {
  const monster = c.monster_id === undefined ? undefined : store.availableMonsters.find((m) => m.id === c.monster_id);
  return monster === undefined ? null : statBlockPassive(monster.stat_block, "perception");
}

function onHide(answer: RollAnswer): void {
  const me = played.value;
  if (!me || me.action_used === true) return;
  const { outcome, condition } = hideAction({
    total: answerTotal(answer),
    ruleset: ruleset.value,
    hider: me,
    combatants: store.combatants,
    factions: store.factions,
    sight: sightNow.value,
    passiveOf,
  });
  hideAsk.value = null;
  store.setActionUsed(me.instance_id, true);
  // The condition carries the Stealth total, so a later search and the DM's map can read it.
  if (condition !== null) store.applyCondition(me.instance_id, condition);
  emit("lines", [{ kind: "margin", text: `${me.name} takes the Hide action. ${outcome.message}` }], false);
}

function onSearch(answer: RollAnswer): void {
  const me = played.value;
  if (!me || me.action_used === true) return;
  const { found, line } = searchOutcome({ total: answerTotal(answer), name: me.name, searcher: me, combatants: store.combatants, ruleset: ruleset.value });
  searchAsk.value = null;
  store.setActionUsed(me.instance_id, true);
  for (const c of found) store.removeCondition(c.instance_id, HIDDEN);
  emit("lines", [{ kind: "margin", text: `${me.name} takes the Search action. ${line}` }], false);
}

/** The four actions the rules name. They spend the Action; what each does besides is `actOutcome`'s. */
function onAct(kind: ActKind): void {
  const me = played.value;
  if (!me || me.action_used === true) return;
  if (kind === "hide") {
    hideAsk.value = { label: "Hide: Dexterity (Stealth)", kind: "check", ability: "dex", skill: "stealth" };
    return;
  }
  if (kind === "search") {
    searchAsk.value = { label: "Search: Wisdom (Perception)", kind: "check", ability: "wis", skill: "perception" };
    return;
  }
  store.setActionUsed(me.instance_id, true);
  const outcome = actOutcome(kind, me.name);
  if (outcome.dashes) dashed.value = true;
  // Dodge and Disengage are conditions the shared rules read: the creatures' attacks and their opportunity attacks.
  if (outcome.stance !== null) store.applyCondition(me.instance_id, outcome.stance);
  emit("lines", [{ kind: "margin", text: outcome.line }], false);
}
</script>

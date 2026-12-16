import { computed, ref, watch } from "vue";
import { martialArtsDieOf } from "@/rules/features/characterFeatures";
import { rollParsed } from "@/lib/dice/roller";
import { parsedToCounts } from "@/lib/dice/dice";
import type { ParsedExpression, RollResult } from "@/lib/dice/dice";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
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
import { useHiddenCondition } from "@/composables/player/useHiddenCondition";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { IMPROVISED_ATTACK, rollHint, UNARMED_ATTACK, weaponAttackFacts, weaponThrown, type AttackFacts, type CharacterRolls } from "@/composables/party/characterRolls";
import type { PcAttackRow, PcMeleeAttackRow, PcRangedAttackRow, PcThrownAttackRow } from "@/types/pcAttack.types";
import type { PartyMember } from "@/types/party.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";

/** A finished roll as the page's result toast reads it. */
export interface AttackRollEvent {
  label: string;
  dice: number;
  modifier: number;
  total: number;
}

/** One button line of a weapon's card: an attack row (its plain strike, two-handed grip or off-hand strike, or a shot), with the throw of the same weapon beside it. */
export interface WeaponLine {
  /** Keys every per-attack state (the open damage panel, the last attack's critical and magic). */
  key: string;
  row: PcMeleeAttackRow | PcRangedAttackRow | PcThrownAttackRow;
  /** The weapon's throw, on the line of its plain attack (a weapon that is only thrown has it as its one line). */
  thrown: PcThrownAttackRow | null;
  ammo: WeaponAmmoInfo;
}
export interface WeaponCard {
  inv: PartyInventoryItem;
  /** Null for a custom-named item with no item behind it. */
  item: Item | null;
  lines: WeaponLine[];
}
export interface WeaponAmmoInfo {
  /** True for ranged weapons that draw from ammo or an internal charge. */
  needsAmmo: boolean;
  hasAmmo: boolean;
  remaining: number;
}

export type PlayerAttacks = ReturnType<typeof usePlayerAttacks>;

/**
 * The state and rolls behind the player's attack rows, shared by the Combat tab and the Hearth (#1437 y2). One per
 * mounted list: the memory of how the last attack landed (crit, natural 20, the arrow it used) need not cross pages.
 */
export function usePlayerAttacks({ member, rolls, features, onRoll }: {
  member: () => PartyMember;
  rolls: () => CharacterRolls;
  /** The caller's feature graph, so a page builds it once. */
  features: CharacterFeatures;
  onRoll: (result: AttackRollEvent) => void;
}) {
  const martialArtsDie = computed(() => martialArtsDieOf(features.granted.value));
  const { data: projection } = usePlayerItemProjection();
  const { sendRoll } = useCampaignMessages();
  const { reportChatFailure } = useChatSendFailure();
  const { promptRoll } = usePromptedRoll();
  const { clearHidden } = useHiddenCondition(member);

  /** What an attack row is, as the engine's filters read it: a throw is a ranged attack made with a weapon, a ranged weapon's shot likewise, the rest melee. */
  function factsFor(row: PcAttackRow): AttackFacts {
    return row.kind === "thrown" ? weaponThrown(row.shape?.kind === "weapon" && row.shape.ranged) : weaponAttackFacts(row.kind === "ranged");
  }
  /** One attack button: the number it rolls (the sheet's modifier plus what the engine adds), "Adv" or "Dis", and why. */
  function attackShown(modifier: number, facts: AttackFacts) {
    const answer = rolls().attack(facts);
    return { total: modifier + answer.bonus, ...rollHint(answer) };
  }

  // The attacks come from the rows the DM's runner and the fight server list (`pcAttackRowsOf`), resolved in the player's own projection of the
  // items (an unidentified one has no `mechanics`); this tab adds only what is the player's to press: ammunition, throwing, mastery, the roll.
  const { melee, ranged, thrown, memberInventory: myInventory, vaultItemMap } = usePcAttackRows(member, { source: projection, features });

  const { availableAmmoFor, ammoRemainingCount, consumeAmmo, weaponMaxCharges, weaponSelfChargesRemaining, consumeWeaponCharge } =
    useAmmoConsumption(myInventory, vaultItemMap);
  const { throwWeapon } = useThrownWeapon();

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
  const localMasteries = ref<Set<string>>(new Set(member().weapon_masteries));
  watch(() => [member().id, member().weapon_masteries] as const, () => {
    localMasteries.value = new Set(member().weapon_masteries);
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
      await updateMember({ id: member().id, update: { weapon_masteries: next } });
    } finally {
      isTogglingMastery.value = false;
    }
  }

  // Unarmed Strike and the Improvised Weapon are rows of the same list (`pcAttackRowsOf`), so their numbers are the runner's.
  const unarmedAttackMod = computed(() => melee.value.find((r) => r.key === "unarmed")!.attackBonus);
  const improvisedAttackMod = computed(() => melee.value.find((r) => r.key === "improvised")!.attackBonus);
  const unarmedShown = computed(() => attackShown(unarmedAttackMod.value, UNARMED_ATTACK));
  const improvisedShown = computed(() => attackShown(improvisedAttackMod.value, IMPROVISED_ATTACK));

  /** One attack button: the number it rolls and the engine's hint, for any weapon row. */
  const shown = (row: PcAttackRow) => attackShown(row.attackBonus ?? 0, factsFor(row));
  /** A weapon's damage on its button: the dice with the modifier folded in, bare when the modifier is nothing. */
  const damageText = (row: PcAttackRow) => (row.modifier === 0 && row.baseDice !== null ? row.baseDice : row.damageDice ?? "");

  /** Resolves an attack roll; returns the result, or null when the prompt was cancelled. */
  async function rollAttackWith(mod: number, baseLabel: string, override: RollMode | null, facts: AttackFacts, weaponCritFrom?: number): Promise<RollResult | null> {
    // The features decide the roll; it waits for them rather than score on half of them.
    await rolls().settled();
    // The engine's answer (the character's conditions and features; the target is unknown from here, so what depends on it
    // is offered) with every mode undecided, so the player's pick and the sources cancel once in the dice rules.
    const args = rolls().args(rolls().attack(facts), mod, override);
    // The critical range: the character's (a Champion's 19 on a weapon attack) met with the weapon's own. A natural 20 always counts.
    const critFrom = rolls().critFrom(facts, weaponCritFrom);
    const result = await promptRoll({ counts: { 20: 1 }, label: `${baseLabel} · Attack`, ...args, critFrom });
    if (!result) return null;
    const kept = result.breakdown.find(d => !d.dropped)!;
    onRoll({ label: result.label, dice: kept.val, modifier: result.modifier, total: result.total });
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
    await throwWeapon(card.inv, card.item, member().name);
  }

  async function rollDamageLabelled(parsed: ParsedExpression, mod: number, label: string) {
    const counts = parsedToCounts(parsed.terms);
    if (Object.keys(counts).length === 0) {
      const { total: diceTotal, breakdown } = rollParsed(parsed);
      const total = diceTotal + mod;
      onRoll({ label, dice: diceTotal, modifier: mod, total });
      sendRoll({ total, label, modifier: mod, breakdown, isCrit: false, isFumble: false }).catch((e) => reportChatFailure(e, "post the roll to the chat"));
      return;
    }
    const result = await promptRoll({ counts, modifier: mod + parsed.modifier, label });
    if (!result) return;
    const diceTotal = result.total - result.modifier;
    onRoll({ label, dice: diceTotal, modifier: result.modifier, total: result.total });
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

  const damageOpen = (key: string) => damageOpenFor.value === key;
  function toggleDamage(key: string) {
    damageOpenFor.value = damageOpen(key) ? null : key;
  }
  function closeDamage() {
    damageOpenFor.value = null;
  }
  const lastCritical = (key: string) => lastAttackCrit.value[key] === true;
  const lastWasTwenty = (key: string) => lastNatural20.value[key] === true;

  function onDamageRolled(invId: string, result: RollResult) {
    onRoll({ label: result.label, dice: result.total - result.modifier, modifier: result.modifier, total: result.total });
    // The next attack decides the next crit.
    lastAttackCrit.value = { ...lastAttackCrit.value, [invId]: false };
    lastNatural20.value = { ...lastNatural20.value, [invId]: false };
    const { [invId]: _rolled, ...others } = lastMade.value;
    lastMade.value = others;
    damageOpenFor.value = null;
  }

  return {
    martialArtsDie,
    is2024,
    weaponCards,
    clearHidden,
    attackShown,
    shown,
    damageText,
    hasMastery,
    toggleMastery,
    unarmedShown,
    improvisedShown,
    improvisedAttackMod,
    rollAttackWith,
    rollDamageLabelled,
    rollUnarmedAttack,
    rollImprovisedAttack,
    rollImprovisedDamage,
    rollLineAttack,
    rollThrowAttack,
    madeFor,
    damageAttack,
    damageOpen,
    toggleDamage,
    closeDamage,
    lastCritical,
    lastWasTwenty,
    onDamageRolled,
  };
}

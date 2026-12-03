import { getCurrentScope, onScopeDispose, ref, type Ref } from "vue";
import { useParty } from "@/composables/party/useParty";
import { useConcentration } from "@/composables/party/useConcentration";
import { useSpellEffectOffer } from "@/composables/party/useSpellEffectOffer";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useConfirm } from "@/composables/useConfirm";
import { parseExpression, parsedToCounts, scaleExpression } from "@/lib/dice/dice";
import { rollParsed } from "@/lib/dice/roller";
import { ordinal } from "@/lib/ordinal";
import { castDamageRolls } from "@/rules/spellDamageScaling";
import { spellShape } from "@/rules/features/resolve";
import type { CharacterFeatures } from "@/composables/features/useCharacterFeatures";
import type { SpellDamageLine } from "@/composables/spells/useSpellDamageRoll";
import type { PartyMember } from "@/types/party.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { ItemSpell } from "@/types/itemRules.types";
import type { Spell } from "@/types/spell.types";

export type CastFromItemArgs = {
  inventoryRow: PartyInventoryItem;
  item: Item;
  spell: Spell;
  entry: ItemSpell;
  /** Charges spent beyond the entry's cost, each raising the level by one (only for an entry that upcasts). */
  extra?: number;
};

/** What a panel hands the cast: the charge count it shows, how it saves an inventory edit, how it spends charges, and how a spent scroll or crumbled item leaves the inventory. */
export type CastFromItemHooks = {
  charges: Ref<number>;
  /**
   * Spend charges as a compare-and-set: `from` is the stored count (null is full) and `to` the new one. True when it was written, false
   * when the charges had moved elsewhere (the hook has already told the user and re-read the row). A failed write throws.
   */
  spend: (args: { id: string; from: number | null; to: number }) => Promise<boolean>;
  save: (args: { id: string; update: { current_charges?: number; quantity?: number } }) => Promise<void>;
  remove: (inventoryId: string) => void;
  /**
   * The carrier's resolved features, built by the panel for whoever carries the item. With them, a damaging spell whose riders the carrier
   * holds (Potent Spellcasting, #1409) waits for the carrier's ticks instead of rolling at once.
   */
  features?: () => CharacterFeatures;
};

/** A cast whose damage waits on the rider picker; the cast carries on once `settle` is called (rolled or cancelled). */
export type PendingCastDamage = {
  member: PartyMember;
  /** The spell's OWN level, never the level it was cast at. */
  spellLevel: number;
  lines: SpellDamageLine[];
  label: string;
  canCrit: boolean;
  settle: () => void;
};

/** "1 charge", "3 charges". */
export function chargesText(n: number): string {
  return `${n} ${n === 1 ? "charge" : "charges"}`;
}

/** The charges a casting spends: a scroll spends itself, an item without charges is free, otherwise the entry's cost. */
export function castCost(item: Item, entry: ItemSpell, extra = 0): number {
  if (item.item_type === "scroll" || !item.charges) return 0;
  return entry.cost + extra;
}

/** The level a casting is made at: the entry's, else the spell's own, raised by the extra charges. */
export function castLevelFor(spell: Spell, entry: ItemSpell, extra = 0): number {
  return (entry.level ?? spell.level) + extra;
}

/** How many charges beyond the cost an upcasting entry can still take: what is left, and no higher than 9th level. 0 when it does not upcast. */
export function maxExtraCharges(item: Item, entry: ItemSpell, spell: Spell, charges: number): number {
  if (!entry.upcast || castCost(item, entry) === 0) return 0;
  return Math.max(0, Math.min(charges - entry.cost, 9 - (entry.level ?? spell.level)));
}

/** Why this cast cannot be made, or null when it can. */
export function castBlockedReason({ inventoryRow, item, entry }: Omit<CastFromItemArgs, "spell">, charges: number): string | null {
  if (!inventoryRow.carried_by) return "No carrier assigned";
  if (item.item_type === "scroll") return inventoryRow.quantity > 0 ? null : "Scroll consumed";
  const cost = castCost(item, entry);
  if (cost > 0 && charges < cost) return `Needs ${chargesText(cost)}, ${charges} left`;
  return null;
}

/**
 * Casting a spell from a magic item (#1403): the concentration, the chat line, the rolls, what the spell does while it lasts, and
 * the charges it spends (the entry's cost, not always one). The panel keeps the charge count it shows and hands it in.
 */
export function useCastFromItem(hooks: CastFromItemHooks) {
  const { sendFlavorMessage, sendRoll } = useCampaignMessages();
  const { reportChatFailure } = useChatSendFailure();
  const { promptRoll } = usePromptedRoll();
  const { confirm } = useConfirm();
  const { data: party } = useParty();
  const { startConcentration } = useConcentration();
  const { afterCast: putOnAfterCast, confirm: confirmPutOn, dismiss: dismissPutOn, dialog: putOnDialog } = useSpellEffectOffer();
  /** One at a time: a cast and a plain "spend a charge" both write the count, and must not race each other. */
  const isCasting = ref(false);
  /** The damage waiting on the rider picker. The cast is suspended on it, so a scroll is only used up after the damage is rolled or cancelled. */
  const pendingDamage = ref<PendingCastDamage | null>(null);

  /** Rolled or cancelled, the cast carries on: the charge or scroll is spent because the spell was cast (as a slot is on the Spells tab), and a cancel only skips the damage roll. */
  function settleDamage() {
    const pending = pendingDamage.value;
    pendingDamage.value = null;
    pending?.settle();
  }
  // A panel that goes away with the picker open would leave the cast suspended for good (isCasting stuck, scroll never used up), so closing it settles it like a cancel.
  if (getCurrentScope()) onScopeDispose(settleDamage);

  async function rollLine(dice: string, label: string, isDamage: boolean) {
    const parsed = parseExpression(dice);
    if (!parsed) return;
    const counts = parsedToCounts(parsed.terms);
    if (Object.keys(counts).length === 0) {
      const { total, breakdown } = rollParsed(parsed);
      sendRoll({ total, label, modifier: parsed.modifier, breakdown, isCrit: false, isFumble: false, isDamage }).catch((e) => reportChatFailure(e, "post the roll to the chat"));
    } else {
      await promptRoll({ counts, modifier: parsed.modifier, label, isDamage });
    }
  }

  /**
   * Take charges off an item, as a compare-and-set against what is stored. False when the charges had moved on another screen
   * (the count is put back; the hook has told the user), and nothing is spent.
   */
  async function takeCharges(inventoryRow: PartyInventoryItem, n: number): Promise<boolean> {
    const before = hooks.charges.value;
    const next = Math.max(0, before - n);
    hooks.charges.value = next; // optimistic
    try {
      if (await hooks.spend({ id: inventoryRow.id, from: inventoryRow.current_charges ?? null, to: next })) return true;
    } catch (e) {
      hooks.charges.value = before;
      throw e;
    }
    hooks.charges.value = before;
    return false;
  }

  /** The one that took the last charge of an item that may be destroyed on it asks the dice (a d20, a 1 destroys it); a 1 only asks whether to remove it. */
  async function askIfItCrumbles(inventoryRow: PartyInventoryItem, item: Item, before: number, n: number) {
    if (n <= 0 || before < 1 || before - n > 0 || !item.recharge?.destroy_on_last) return;
    const roll = await promptRoll({ counts: { 20: 1 }, modifier: 0, label: `${item.name}: last charge, d20` });
    if (roll === null || roll.total !== 1) return;
    if (await confirm(`The ${item.name} crumbles. Remove it from the inventory?`, { title: "The last charge", confirmLabel: "Remove" })) hooks.remove(inventoryRow.id);
  }

  /** Spend charges without casting ("Spend a charge"). False when nothing was spent. */
  async function spendCharges(inventoryRow: PartyInventoryItem, item: Item, n: number): Promise<boolean> {
    if (isCasting.value) return false;
    isCasting.value = true;
    try {
      const before = hooks.charges.value;
      if (!(await takeCharges(inventoryRow, n))) return false;
      await askIfItCrumbles(inventoryRow, item, before, n);
      return true;
    } finally {
      isCasting.value = false;
    }
  }

  async function cast({ inventoryRow, item, spell, entry, extra = 0 }: CastFromItemArgs) {
    if (isCasting.value || castBlockedReason({ inventoryRow, item, entry }, hooks.charges.value) !== null) return;
    if (!Number.isInteger(extra) || extra < 0 || extra > maxExtraCharges(item, entry, spell, hooks.charges.value)) return;
    isCasting.value = true;
    try {
      // Charges go first: a cast that fails midway has still cost what it cost, and a spend another screen got to first casts nothing.
      const cost = castCost(item, entry, extra);
      const before = hooks.charges.value;
      if (cost > 0 && !(await takeCharges(inventoryRow, cost))) return;
      // The level the item casts it at (raised by extra charges), else the spell's own: it scales the dice and is the level concentration is held at.
      const castLevel = castLevelFor(spell, entry, extra);
      // A concentration spell is concentrated on whether the caster or an item casts it (DMG "Spells Cast from Items").
      const caster = inventoryRow.carried_by === null || party.value === undefined ? undefined : party.value.find((m) => m.id === inventoryRow.carried_by);
      if (spell.concentration && caster !== undefined && !(await startConcentration(caster, spell, { castAtLevel: castLevel }))) {
        // Declining to drop the spell already held is no cast: the charges go back (as a compare-and-set from what was just written).
        if (cost > 0 && (await hooks.spend({ id: inventoryRow.id, from: before - cost < 0 ? 0 : before - cost, to: before }))) hooks.charges.value = before;
        return;
      }
      const atLevel = castLevel > spell.level ? ` at ${ordinal(castLevel)} level` : "";
      await sendFlavorMessage(`casts ${spell.name}${atLevel} from ${inventoryRow.name}`, "spell").catch((e) => reportChatFailure(e, "announce the cast in the chat"));

      const damage = castDamageRolls(spell, castLevel, 1);
      // Riders are offered by the spell's own level, never the slot or charges it was cast with.
      if (damage.length > 0 && caster !== undefined && hooks.features?.().riders(spellShape(spell.level)).length) {
        await new Promise<void>((settle) => {
          pendingDamage.value = {
            member: caster,
            spellLevel: spell.level,
            lines: damage,
            label: spell.name,
            canCrit: spell.attack_type === "melee_spell" || spell.attack_type === "ranged_spell",
            settle,
          };
        });
      } else {
        for (const dmg of damage) {
          await rollLine(dmg.dice, `${spell.name} · ${dmg.dice}${dmg.type ? ` ${dmg.type}` : ""} damage`, true);
        }
      }
      if (spell.healing_dice) {
        const extra = castLevel - spell.level;
        const dice = spell.higher_level_healing ? scaleExpression(spell.healing_dice, extra, spell.higher_level_healing) : spell.healing_dice;
        await rollLine(dice, `${spell.name} · ${dice} healing`, false);
      }

      // What the spell does while it lasts goes on somebody before a scroll is used up, which closes the panel and the question with it.
      if (inventoryRow.carried_by !== null) await putOnAfterCast(spell, inventoryRow.carried_by);

      if (item.item_type === "scroll") {
        if (inventoryRow.quantity <= 1) hooks.remove(inventoryRow.id);
        else await hooks.save({ id: inventoryRow.id, update: { quantity: inventoryRow.quantity - 1 } });
      } else if (cost > 0) {
        await askIfItCrumbles(inventoryRow, item, before, cost);
      }
    } finally {
      isCasting.value = false;
    }
  }

  return { cast, spendCharges, isCasting, pendingDamage, settleDamage, putOn: { confirm: confirmPutOn, dismiss: dismissPutOn, dialog: putOnDialog } };
}

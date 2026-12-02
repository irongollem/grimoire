import { ref, type Ref } from "vue";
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
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { ItemSpell } from "@/types/itemRules.types";
import type { Spell } from "@/types/spell.types";

export type CastFromItemArgs = { inventoryRow: PartyInventoryItem; item: Item; spell: Spell; entry: ItemSpell };

/** What a panel hands the cast: the charge count it shows, how it saves an inventory edit, and how a spent scroll or crumbled item leaves the inventory. */
export type CastFromItemHooks = {
  charges: Ref<number>;
  save: (args: { id: string; update: { current_charges?: number; quantity?: number } }) => Promise<void>;
  remove: (inventoryId: string) => void;
};

/** "1 charge", "3 charges". */
export function chargesText(n: number): string {
  return `${n} ${n === 1 ? "charge" : "charges"}`;
}

/** The charges a casting spends: a scroll spends itself, an item without charges is free, otherwise the entry's cost. */
export function castCost(item: Item, entry: ItemSpell): number {
  if (item.item_type === "scroll" || !item.charges) return 0;
  return entry.cost;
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
  const isCasting = ref(false);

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
   * Take charges off an item. The one that takes the last of an item that may be destroyed on it asks the dice (a d20, a 1 destroys it),
   * and a 1 only asks whether to remove it: nothing leaves the inventory without a yes.
   */
  async function spendCharges(inventoryRow: PartyInventoryItem, item: Item, n: number) {
    const before = hooks.charges.value;
    const next = Math.max(0, before - n);
    hooks.charges.value = next; // optimistic
    await hooks.save({ id: inventoryRow.id, update: { current_charges: next } });
    if (n <= 0 || before < 1 || next !== 0 || !item.recharge?.destroy_on_last) return;
    const roll = await promptRoll({ counts: { 20: 1 }, modifier: 0, label: `${item.name}: last charge, d20` });
    if (roll === null || roll.total !== 1) return;
    if (await confirm(`The ${item.name} crumbles. Remove it from the inventory?`, { title: "The last charge", confirmLabel: "Remove" })) hooks.remove(inventoryRow.id);
  }

  async function cast({ inventoryRow, item, spell, entry }: CastFromItemArgs) {
    if (isCasting.value || castBlockedReason({ inventoryRow, item, entry }, hooks.charges.value) !== null) return;
    isCasting.value = true;
    try {
      // The level the item casts it at, else the spell's own: it scales the dice and is the level concentration is held at.
      const castLevel = entry.level ?? spell.level;
      // A concentration spell is concentrated on whether the caster or an item casts it (DMG "Spells Cast from Items").
      const caster = inventoryRow.carried_by === null || party.value === undefined ? undefined : party.value.find((m) => m.id === inventoryRow.carried_by);
      if (spell.concentration && caster !== undefined && !(await startConcentration(caster, spell, { castAtLevel: castLevel }))) return;
      const atLevel = entry.level !== undefined && entry.level > spell.level ? ` at ${ordinal(entry.level)} level` : "";
      await sendFlavorMessage(`casts ${spell.name}${atLevel} from ${inventoryRow.name}`, "spell").catch((e) => reportChatFailure(e, "announce the cast in the chat"));

      for (const dmg of castDamageRolls(spell, castLevel, 1)) {
        await rollLine(dmg.dice, `${spell.name} · ${dmg.dice}${dmg.type ? ` ${dmg.type}` : ""} damage`, true);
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
      } else {
        const cost = castCost(item, entry);
        if (cost > 0) await spendCharges(inventoryRow, item, cost);
      }
    } finally {
      isCasting.value = false;
    }
  }

  return { cast, spendCharges, isCasting, putOn: { confirm: confirmPutOn, dismiss: dismissPutOn, dialog: putOnDialog } };
}

import type { ItemArmor, ItemMechanics } from "@/types/itemRules.types";
import { parseItemArmor } from "@/rules/items/itemRules";

/**
 * IMPORT TIME ONLY (#911 wave 5b). A document's armour class is printed prose ("14 + Dex modifier (max 2)", "+1 (12 + Dex
 * modifier)", a shield's "+2"); this reads it once, when the importer builds the row, into `armor` and a magic bonus effect,
 * and the text is not kept. Nothing at run time calls this: the rules read the structured fields.
 *
 * The category is worked out from how Dexterity applies, the only thing the printed text says: all of it is light armour,
 * a cap is medium armour, none is heavy. A form it cannot read gives no armour rather than a guess.
 */
export interface ImportedArmor {
  armor: ItemArmor | null;
  mechanics: ItemMechanics;
}

const NOTHING: ImportedArmor = { armor: null, mechanics: {} };

function magicBonus(bonus: number): ItemMechanics {
  return { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: bonus }] }] };
}

function bodyArmor(text: string): ItemArmor | null {
  const match = /^(\d+)(?:\s*\+\s*dex(?:terity)?(?:\s+modifier)?(?:\s*\(\s*max\.?\s*(\d+)\s*\))?)?$/.exec(text);
  if (!match) return null;
  const base = Number(match[1]);
  const hasDex = /dex/.test(text);
  const cap = match[2] === undefined ? null : Number(match[2]);
  const candidate = !hasDex
    ? { kind: "body", category: "heavy", base, dex: "none" }
    : cap === null
      ? { kind: "body", category: "light", base, dex: "full" }
      : { kind: "body", category: "medium", base, dex: cap };
  return parseItemArmor(candidate).value;
}

/** A shield's bonus: the trailing "+N" ("0 +2", "11 + Dex modifier +2", "+2"), else a bare number ("2"). Anything before the trailing bonus is the base the printer used and does not count. */
function shieldArmor(text: string): ItemArmor | null {
  const trailing = /(?:^|\s)\+\s*(\d+)$/.exec(text);
  const bare = /^(\d+)$/.exec(text);
  const found = trailing?.[1] ?? bare?.[1];
  if (found === undefined) return null;
  return parseItemArmor({ kind: "shield", bonus: Number(found) }).value;
}

/** `itemType` decides how the text is read: a shield's, body armour's, or (any other type) a bare "+N" as a magic bonus. */
export function armorFromImportedText(text: string | null | undefined, itemType: string): ImportedArmor {
  if (text === null || text === undefined) return NOTHING;
  let rest = text.toLowerCase().replace(/armou?r class|\bac\b/g, "").replace(/\s+/g, " ").trim();
  let mechanics: ItemMechanics = {};
  const wrapped = /^\+\s*(\d+)\s*\((.*)\)$/.exec(rest);
  if (wrapped?.[1] !== undefined && wrapped[2] !== undefined) {
    mechanics = magicBonus(Number(wrapped[1]));
    rest = wrapped[2].trim();
  }
  if (itemType === "shield") return { armor: shieldArmor(rest), mechanics };
  if (itemType === "armor") {
    const armor = bodyArmor(rest);
    if (armor) return { armor, mechanics };
    const bare = /^\+\s*(\d+)$/.exec(rest);
    return bare?.[1] === undefined ? { armor: null, mechanics } : { armor: null, mechanics: magicBonus(Number(bare[1])) };
  }
  const bare = /^\+\s*(\d+)$/.exec(rest);
  return bare?.[1] === undefined ? NOTHING : { armor: null, mechanics: magicBonus(Number(bare[1])) };
}

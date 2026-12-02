/**
 * Two superseded shapes of an item in an exported file: armor as a line of text, and the worn slot as a tag (below).
 *
 * An item of a file written before items carried their rules as data (#911 wave 5b, 30 Nov 2026): its armor is a line of text
 * ("14 + Dex modifier (max 2)", "+1 (16)") in `armor_class`. It becomes `armor`, and its bonus an effect, as migration 20261130162340
 * turned the stored rows; prose is read here, once, at import. A row without the old key is returned as it is.
 */
import { deriveWornSlot, isWornSlot, WORN_SLOTS } from "@/lib/inventory/wornSlot";

type Row = Record<string, unknown>;

const num = (match: RegExpMatchArray | null, group = 1): number | null => (match === null ? null : Number(match[group]));

/** "+1 (16)": the bonus first and the total armor in brackets. */
const PREFIXED = /^\s*\+(\d+)\s*\((.*)\)\s*$/;

function magicIn(name: string): number | null {
  return num(name.match(/\+\s*(\d)\b/));
}

function bodyArmor(text: string, name: string): { armor: Row; bonus: number } | null {
  const prefixed = text.match(PREFIXED);
  const body = prefixed === null ? text : prefixed[2]!;
  const head = num(body.match(/^\s*(\d+)/));
  if (head === null) return null;
  const inName = magicIn(name);
  const bonus = prefixed !== null ? Number(prefixed[1]) : inName === null ? 0 : inName;
  const cap = num(body.match(/max\s*(\d+)/i));
  const dex = /dex/i.test(body) ? (cap === null ? "full" : cap) : "none";
  const category = dex === "none" ? "heavy" : dex === "full" ? "light" : "medium";
  return { armor: { kind: "body", category, base: head - (prefixed === null ? bonus : 0), dex }, bonus };
}

function shieldArmor(text: string, name: string): Row {
  const trailing = num(text.match(/\+\s*(\d+)\s*$/));
  const written = trailing === null ? num(text.match(/^\s*(\d+)\s*$/)) : trailing;
  const inName = magicIn(name);
  return { kind: "shield", bonus: written === null ? 2 : Math.max(0, written - (inName === null ? 0 : inName)) };
}

export function upgradeItemArmor(item: Row): Row {
  if (!("armor_class" in item)) return item;
  const { armor_class: text, ...rest } = item;
  const name = typeof item.name === "string" ? item.name : "";
  if (typeof text !== "string" || "armor" in rest) return rest;
  if (item.item_type === "shield") return { ...rest, armor: shieldArmor(text, name) };
  if (item.item_type !== "armor") return rest;
  const read = bodyArmor(text, name);
  if (read === null) return rest;
  const mechanics = read.bonus > 0 ? { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: read.bonus }] }] } : {};
  return { ...rest, armor: read.armor, mechanics };
}

/**
 * An item of a file written before the worn slot was a column (#1305, 2 Dec 2026): the DM's word for where it is worn was a
 * tag equal to a slot id ("feet"). The first such tag in the doll's order becomes `worn_slot` and the slot tags are removed, as
 * migration 20261202090531 did to the stored rows. A file item with no tag and no `worn_slot` key at all is read from its words
 * once, here (`deriveWornSlot`), as that migration read the stored rows. A `worn_slot` the file already has, null included, wins.
 */
export function upgradeItemWornSlot(item: Row): Row {
  const tags = Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === "string") : [];
  const hasSlotTag = tags.some(isWornSlot);
  const kept = hasSlotTag ? tags.filter((t) => !isWornSlot(t)) : null;
  const rest = kept === null ? item : { ...item, tags: kept };
  if ("worn_slot" in item) return rest;
  const fromTag = WORN_SLOTS.find((slot) => tags.includes(slot)) ?? null;
  if (fromTag !== null) return { ...rest, worn_slot: fromTag };
  return {
    ...rest,
    worn_slot: deriveWornSlot({
      name: typeof item.name === "string" ? item.name : "",
      item_type: typeof item.item_type === "string" ? item.item_type : "",
      subtype: typeof item.subtype === "string" ? item.subtype : null,
      tags,
    }),
  };
}

/**
 * An item of a file written before rations were a column (#1305): the tag `ration` or a name starting "Rations" made it a day's
 * food. It becomes `is_ration` and the tag is removed, as migration 20261202090532 did to the stored rows. A file item with no
 * `is_ration` key and neither is not a ration. An `is_ration` the file already has wins.
 */
export function upgradeItemRation(item: Row): Row {
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const tagged = tags.includes("ration");
  const rest = tagged ? { ...item, tags: tags.filter((t) => t !== "ration") } : item;
  if ("is_ration" in item) return rest;
  const named = typeof item.name === "string" && /^\s*rations\b/i.test(item.name);
  return { ...rest, is_ration: tagged || named };
}

const RECHARGE_TIME = /\b(dawn|dusk|short rest|long rest)\b/i;
const RECHARGE_AMOUNT = /(\d+d\d+(?:\s*[+-]\s*\d+)?|\d+)\s*(?:expended\s+)?(?:charges?\s+)?(?:daily\s+)?at/i;

/** The words of an old `recharge`, read once as migration 20261202192839 read the stored rows; no time named is no recharge. */
function rechargeFromWords(text: string): Row | null {
  const time = text.match(RECHARGE_TIME);
  if (time === null) return null;
  const when = time[1]!.toLowerCase();
  const amount = text.match(RECHARGE_AMOUNT);
  return {
    when: when === "short rest" ? "short_rest" : when === "long rest" ? "long_rest" : when,
    regain: amount === null ? "all" : amount[1]!.replace(/\s+/g, ""),
    ...(/destroy/i.test(text) ? { destroy_on_last: true } : {}),
  };
}

/**
 * An item of a file written before charges were data (#1403, 2 Dec 2026): `recharge` was a line of text ("3 charges at dawn")
 * and the spells it cast were `spell_ids`, one charge each. The text becomes `{ when, regain, destroy_on_last? }` and the ids
 * become `mechanics.spells` at cost 1, as migration 20261202192839 did to the stored rows. A `recharge` that is already data is
 * kept, and so are `mechanics.spells` a file already has.
 */
export function upgradeItemCharges(item: Row): Row {
  const { spell_ids: spellIds, ...rest } = item;
  let out: Row = rest;
  if (typeof item.recharge === "string") out = { ...out, recharge: rechargeFromWords(item.recharge) };
  const ids = Array.isArray(spellIds) ? spellIds.filter((id): id is string => typeof id === "string") : [];
  if (ids.length === 0) return out;
  const mechanics = typeof out.mechanics === "object" && out.mechanics !== null && !Array.isArray(out.mechanics) ? (out.mechanics as Row) : {};
  if ("spells" in mechanics) return out;
  return { ...out, mechanics: { ...mechanics, spells: ids.map((spell_id) => ({ spell_id, cost: 1 })) } };
}

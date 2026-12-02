/**
 * Two superseded shapes of an item in an exported file: armor as a line of text, and the worn slot as a tag (below).
 *
 * An item of a file written before items carried their rules as data (#911 wave 5b, 30 Nov 2026): its armor is a line of text
 * ("14 + Dex modifier (max 2)", "+1 (16)") in `armor_class`. It becomes `armor`, and its bonus an effect, as migration 20261130162340
 * turned the stored rows; prose is read here, once, at import. A row without the old key is returned as it is.
 */
import { isWornSlot, WORN_SLOTS } from "@/lib/inventory/wornSlot";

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
 * migration 20261202005112 did to the stored rows. A `worn_slot` the file already has wins. The words in a name are not read here:
 * a file that never said where an item is worn keeps saying so.
 */
export function upgradeItemWornSlot(item: Row): Row {
  const tags = item.tags;
  if (!Array.isArray(tags) || !tags.some((t) => typeof t === "string" && isWornSlot(t))) return item;
  const fromTag = WORN_SLOTS.find((slot) => tags.includes(slot)) ?? null;
  const kept = tags.filter((t) => !(typeof t === "string" && isWornSlot(t)));
  return { ...item, tags: kept, worn_slot: item.worn_slot ?? fromTag };
}

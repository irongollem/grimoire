/**
 * An item of a file written before items carried their rules as data (#911 wave 5b, 30 Nov 2026): its armor is a line of text
 * ("14 + Dex modifier (max 2)", "+1 (16)") in `armor_class`. It becomes `armor`, and its bonus an effect, as migration 20261130162340
 * turned the stored rows; prose is read here, once, at import. A row without the old key is returned as it is.
 */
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

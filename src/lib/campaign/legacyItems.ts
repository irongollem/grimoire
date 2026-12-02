/**
 * Two superseded shapes of an item in an exported file: armor as a line of text, and the worn slot as a tag (below).
 *
 * An item of a file written before items carried their rules as data (#911 wave 5b, 30 Nov 2026): its armor is a line of text
 * ("14 + Dex modifier (max 2)", "+1 (16)") in `armor_class`. It becomes `armor`, and its bonus an effect, as migration 20261130162340
 * turned the stored rows; prose is read here, once, at import. A row without the old key is returned as it is.
 */
import { deriveWornSlot, isWornSlot, WORN_SLOTS } from "@/lib/inventory/wornSlot";
import { appendParagraph } from "@/lib/sessions/sessionLog";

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

const RECHARGE_TIMES: readonly [RegExp, string][] = [
  [/\bdusk\b|\bsunset\b/i, "dusk"],
  [/\bshort rest\b/i, "short_rest"],
  [/\blong rest\b/i, "long_rest"],
  [/\bdawn\b|\bsunrise\b|\bdaily\b|\beach day\b|\bper day\b|\ba day\b/i, "dawn"],
];
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NO_RECHARGE = /^\s*(no|none|never|-)?\s*$/i;

/** How many charges come back: the first dice anywhere ("regains 1d6 + 1 charges"), else a count of charges ("1 charge per day"), else all. */
function rechargeAmount(text: string): string {
  const dice = text.match(/(\d+d\d+(?:\s*[+-]\s*\d+)?)/i);
  if (dice !== null) return dice[1]!.replace(/\s+/g, "");
  const count = text.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:expended\s+)?charges?\b/i)
    ?? text.match(/\b(\d+)\s+(?:daily\s+)?at\b/i);
  if (count === null) return "all";
  const word = count[1]!.toLowerCase();
  return String(NUMBER_WORDS[word] ?? Number(word));
}

/**
 * The words of an old `recharge`, read once as migration 20261202192839 read the stored rows: when (dawn, dusk, a short or long rest;
 * "daily" is dawn) and how many. Words that name no such time are not guessed at: null, and `upgradeItemCharges` keeps them.
 */
function rechargeFromWords(text: string): Row | null {
  // A time the shape cannot hold wins over "each day" around it: "each day at midnight" is not dawn.
  if (/\b(midnight|noon|moonrise|moonset|full moon|new moon)\b/i.test(text)) return null;
  const when = RECHARGE_TIMES.find(([pattern]) => pattern.test(text))?.[1];
  if (when === undefined) return null;
  return { when, regain: rechargeAmount(text), ...(/destroy/i.test(text) ? { destroy_on_last: true } : {}) };
}

/** The DM's notes with one more line: a paragraph of a rich-text note, a line of a plain one. */
function withNote(notes: unknown, line: string): string {
  const text = typeof notes === "string" ? notes : "";
  return appendParagraph(text, line) ?? `${text}\n\n${line}`;
}

/**
 * An item of a file written before charges were data (#1403, 2 Dec 2026): `recharge` was a line of text ("3 charges at dawn")
 * and the spells it cast were `spell_ids`, one charge each. The text becomes `{ when, regain, destroy_on_last? }` and the ids
 * become `mechanics.spells` at cost 1, as migration 20261202192839 did to the stored rows. Words that name no time a recharge
 * can hold become no recharge, and are added to the item's `dm_notes` so the DM still has them. A `recharge` that is already
 * data is kept, and so are `mechanics.spells` a file already has.
 */
export function upgradeItemCharges(item: Row): Row {
  const { spell_ids: spellIds, ...rest } = item;
  let out: Row = rest;
  if (typeof item.recharge === "string") {
    const recharge = rechargeFromWords(item.recharge);
    out = { ...out, recharge };
    // Words the reader cannot turn into a time ("at midnight", "1d3") are the DM's, so they stay with the item, in its notes.
    if (recharge === null && !NO_RECHARGE.test(item.recharge)) {
      out = { ...out, dm_notes: withNote(item.dm_notes, `Recharge (from an older file): ${item.recharge.trim()}`) };
    }
  }
  const ids = Array.isArray(spellIds) ? spellIds.filter((id): id is string => typeof id === "string") : [];
  if (ids.length === 0) return out;
  const mechanics = typeof out.mechanics === "object" && out.mechanics !== null && !Array.isArray(out.mechanics) ? (out.mechanics as Row) : {};
  if ("spells" in mechanics) return out;
  return { ...out, mechanics: { ...mechanics, spells: ids.map((spell_id) => ({ spell_id, cost: 1 })) } };
}

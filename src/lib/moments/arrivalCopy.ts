/** The words of the quiet card, the level moment and the Hearth's lists (#1299, frames Main, Several, Level, Return). Pure, so each rule has a test. */
import type { UnreadKind } from "@/composables/player/useMyUnread";

/** What the card's eyebrow says, one plain verb per kind. */
export const ARRIVAL_EYEBROW: Record<UnreadKind, string> = {
  npc: "You met",
  location: "You found",
  handout: "You were given",
  note: "From your DM",
  puzzle: "You found",
  quest: "You heard of",
  notice_board: "You came upon",
  discovery: "You discovered",
  canon_told: "You were told",
  canon_lore: "You learned",
  canon_backstory: "Your story grew",
};

/** The short noun a list row carries beneath the name ("Person, Thursday"), and the nouns the summary counts. */
export const ARRIVAL_NOUN: Record<UnreadKind, { one: string; many: string }> = {
  npc: { one: "person", many: "people" },
  location: { one: "place", many: "places" },
  handout: { one: "handout", many: "handouts" },
  note: { one: "note", many: "notes" },
  puzzle: { one: "puzzle", many: "puzzles" },
  quest: { one: "quest", many: "quests" },
  notice_board: { one: "notice board", many: "notice boards" },
  discovery: { one: "creature", many: "creatures" },
  canon_told: { one: "truth", many: "truths" },
  canon_lore: { one: "story", many: "stories" },
  canon_backstory: { one: "page of your story", many: "pages of your story" },
};

const ARTICLE = /^(the|a|an)\s/i;

/** "Read about Mira" for Mira Vance; a name that opens with an article stays whole, so no one is read about as "The". */
export function linkLabel(kind: UnreadKind, name: string): string {
  switch (kind) {
    case "npc": {
      const first = ARTICLE.test(name) ? name : (name.split(/\s+/)[0] ?? name);
      return `Read about ${first}`;
    }
    case "location":
      return "Open in the Atlas";
    case "handout":
    case "note":
      return "Read it";
    case "quest":
      return "Open the quest";
    case "puzzle":
      return "Open the puzzle";
    case "notice_board":
      return "Open the board";
    case "discovery":
      return "Open the Bestiary";
    case "canon_told":
    case "canon_lore":
    case "canon_backstory":
      return "Read it in your journal";
  }
}

/** "3 people, 1 place", in the order the kinds first appear. */
export function arrivalSummary(kinds: readonly UnreadKind[]): string {
  const counts = new Map<UnreadKind, number>();
  for (const k of kinds) {
    const n = counts.get(k);
    counts.set(k, n === undefined ? 1 : n + 1);
  }
  return [...counts].map(([k, n]) => `${n} ${n === 1 ? ARRIVAL_NOUN[k].one : ARRIVAL_NOUN[k].many}`).join(", ");
}

const ORDINALS = [
  "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
  "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth",
];

/** "fifth" for 5, in words from 1 to 20 (a character never holds more); outside that, the numeral with its suffix. */
export function ordinalWord(n: number): string {
  const word = ORDINALS[n - 1];
  if (word !== undefined) return word;
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}

/** "A fifth level is yours to spend." and, because the article follows the sound, "An eighth level is yours to spend." */
export function levelSentence(level: number): string {
  const word = ordinalWord(level);
  const article = /^(eight|eleven|eighteen|8|11|18)/.test(word) ? "An" : "A";
  return `${article} ${word} level is yours to spend.`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEK_MS = 6 * 24 * 60 * 60 * 1000;

/** "Thursday" for a reveal in the last six days, else the date ("12 Nov"), so a weekday never names two different days. */
export function revealedWhen(iso: string, now: Date): string {
  const at = new Date(iso);
  if (now.getTime() - at.getTime() < WEEK_MS) return WEEKDAYS[at.getDay()] ?? iso;
  return at.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

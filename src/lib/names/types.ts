/** Which end of a compound a part belongs to: it opens a word ("start") or closes one ("end"). */
export type NameSlot = "start" | "end";

/** What a name is for: a given name, a family name, or a full name of both. */
export type NameKind = "given" | "family" | "both";

/** The fixed vocabulary of name shapes a culture may build; the same ids everywhere. */
export type NamePatternId =
  | "family"
  | "given_short"
  | "given_compound"
  | "given_family"
  | "compound_given_family"
  | "compound_given_house";

/** One entry of a culture's roll table: the syllable or word, which end it fits, and what it means. */
export interface NamePart {
  text: string;
  slot: NameSlot;
  concept: string;
}

/** A naming culture: its patterns and the parts of its roll table. */
export interface NameCulture {
  id: string;
  name: string;
  patterns: readonly NamePatternId[];
  parts: readonly NamePart[];
}

/** One word of a built name, kept as the parts it was assembled from so a part can be swapped. */
export interface BuiltWord {
  parts: NamePart[];
}

/** A name built from a culture's meaningful parts. */
export interface PartsName {
  engine: "parts";
  text: string;
  pattern: NamePatternId;
  words: BuiltWord[];
}

/** A name invented by the Markov chain: it has no meaning and no parts. */
export interface InventedName {
  engine: "invented";
  text: string;
  words: string[];
}

/** Either kind of built name. */
export type BuiltName = PartsName | InventedName;

// Who knows whose name at the AI-run table (#1419 story 3). A character knows a party member's name only once it
// has heard it said in its hearing, or the DM marked it in prep (`character_acquaintances`). Until then a call names
// that party member by how they look, never by name. Pure: the table is read and written by the caller.

/** A party member as a stranger sees them: the only things a name-less description may be built from. */
export interface PartyFace {
  id: string;
  name: string;
  pronouns: string | null;
  /** The species or subrace as a person would say it; null when the sheet has none. */
  species: string | null;
}

/** One character that knows one party member's name. */
export interface Acquaintance {
  npcId: string;
  partyMemberId: string;
}

export const acquaintanceKey = (npcId: string, partyMemberId: string): string => `${npcId}:${partyMemberId}`;

/** "a halfling woman", "an elf man", "a gnome person"; "a stranger" when the sheet names no species. */
export function appearanceOf(face: Pick<PartyFace, "pronouns" | "species">): string {
  const species = face.species?.trim().toLowerCase() ?? "";
  if (species === "") return "a stranger";
  const first = (face.pronouns ?? "").toLowerCase().split(/[^a-z]+/).find((w) => w !== "");
  const noun = first === "she" ? "woman" : first === "he" ? "man" : "person";
  return `${/^[aeiou]/.test(species) ? "an" : "a"} ${species} ${noun}`;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The whole name, and its first word when there are several: either, as a whole word, in any case. */
function patternsOf(name: string): RegExp[] {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];
  const forms = parts.length > 1 ? [parts.join(" "), parts[0]] : [parts[0]];
  return forms.map((form) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(form).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "giu"));
}

/** Whether `text` says this name: the whole of it or its first word, as a whole word, in any case. */
export function mentionsName(text: string, name: string): boolean {
  return patternsOf(name).some((re) => re.test(text));
}

/** `text` with every way of saying these party members' names put by how they look. Never throws, never leaves one. */
export function maskNames(text: string, faces: readonly PartyFace[]): string {
  let out = text;
  for (const face of faces) {
    const phrase = appearanceOf(face);
    for (const re of patternsOf(face.name)) out = out.replace(re, phrase);
  }
  return out;
}

/** Whether a TO: the character wrote means this party member by how they look. */
export function isAppearanceOf(raw: string, face: PartyFace): boolean {
  const clean = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return clean(raw) === clean(appearanceOf(face));
}

// The user-turn instruction of an import extraction, kept pure so a test can
// hold it. The system prompt (ai_system_prompts) tells the model to put scene
// prose in other words; a DM's own writing is the exception (#1194).

export const OWN_WRITING_GUIDANCE =
  "The DM wrote this source themselves, so the rule about putting scenes in other words does not apply. " +
  "Copy their descriptive and narrative text into the fields word for word (a beat's and the quest's dm_content, " +
  "NPC notes, descriptions), still splitting it into the right fields and still putting read-aloud text only in read_aloud.";

// The quest page's paste door (#839): the DM has said this page is a quest. Without this the model sorts it on its
// own, and a chapter that reads like a keyed site comes back as rooms and loot with no quest at all.
export const FOR_QUEST_GUIDANCE =
  "The DM pasted this page to start a quest from it. Return it as exactly one quest, alongside every other entity " +
  "on the page as usual. A page that describes a place the party goes to and explores (a dungeon, a ruin, a lair, " +
  "a keyed site) is still a quest here: its beats are what happens to the party there, in order (how they come to " +
  "the place, the challenges, puzzles and fights it holds, any betrayal or arrival, what meets them as they leave), " +
  "with the place's keyed areas returned as locations as usual. Title the quest after the place or the adventure " +
  "the page names. Return no quest only when the page holds nothing for the party to do (a bestiary entry, a spell " +
  "list, a table of names).";

export interface InstructionInput {
  sourceKind: string;
  sourceText?: string | null;
  pageCount: number;
  ownWriting: boolean;
  forQuest: boolean;
  textGuidance: string;
}

export function buildInstruction(input: InstructionInput): string {
  const base = input.sourceKind === "text"
    ? `Extract every entity you can find from the following source text and return them as JSON matching the provided schema. ${input.textGuidance}`
    : `Extract every entity you can find from the attached ${input.sourceKind === "pdf" ? "PDF document" : "page photographs"} ` +
      `and return them as JSON matching the provided schema. There ${input.pageCount === 1 ? "is 1 page" : `are ${input.pageCount} pages`}.`;
  const own = input.ownWriting ? `\n\n${OWN_WRITING_GUIDANCE}` : "";
  const quest = input.forQuest ? `\n\n${FOR_QUEST_GUIDANCE}` : "";
  return input.sourceKind === "text" ? `${base}${own}${quest}\n\n---\n${input.sourceText}` : `${base}${own}${quest}`;
}

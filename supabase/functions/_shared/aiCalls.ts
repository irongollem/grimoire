// Which AI choice each model call needs (#1449; context/compliance/ai-act.md §4).
//
// A campaign's owner picks one of three stops, `campaigns.ai_level`: No AI, Smart search only, Everything. Every Edge
// Function that reaches a model provider is listed here under exactly one tier, and gates on it server-side by naming
// itself (`loadAiCampaign({ call })` or `allowsCall`). `aiCalls.test.ts` walks every function's imports and fails on
// one that reaches a provider and is not listed, or is listed and never gates. Edge and browser code both read this
// (`@edge-shared/aiCalls.ts`), so it imports nothing.

/** The three stops, lowest first. Stored as `campaigns.ai_level`; null is "not chosen yet". */
export const AI_LEVELS = ["none", "search", "everything"] as const;
export type AiLevel = (typeof AI_LEVELS)[number];

/**
 * The least stop that allows a call: "search" finds, ranks, reads and checks text the DM wrote and writes nothing new
 * of its own (allowed at Smart search only and Everything); "everything" makes something: writes, paints, composes,
 * speaks or answers (allowed at Everything only). A making call may use retrieval inside itself.
 */
export type AiTier = "search" | "everything";

export type AiCall =
  | { tier: AiTier; what: string }
  /** No campaign's choice applies; `why` says why. */
  | { tier: "outside"; why: string };

const make = (what: string) => ({ tier: "everything", what }) as const;
const find = (what: string) => ({ tier: "search", what }) as const;
const outside = (why: string) => ({ tier: "outside", why }) as const;

export const AI_CALLS = {
  // ── Smart search only allows these ─────────────────────────────────────
  "embed-content": find("Indexes saved records by meaning."),
  "embed-monsters": find("Indexes saved monsters by meaning."),
  "search-campaign": find("Look up by meaning, and the judged ranking of what it finds."),
  "search-manual": find("Picks the manual pages that answer a question."),
  "import-extract": find("Reads the DM's own document into records for them to confirm."),
  "import-match": find("Finds records an import would duplicate."),
  "encounter-command": find("Checks a fight note against what the table may hear."),

  // ── Only Everything allows these ───────────────────────────────────────
  "agent-turn": make("The AI table's turn."),
  "agent-recap": make("The AI table's recap."),
  "agent-leave": make("The AI table's closing summary of a sitting."),
  "campaign-prep": make("Prepares a campaign for the AI table."),
  "character-reply": make("A played character answers in chat."),
  "ask-turn": make("Ask in words (the Familiar)."),
  "describe-look": make("Writes a look from pictures."),
  "draft-scriptorium-document": make("Drafts a Scriptorium document."),
  "forge-mini": make("A 3D miniature."),
  "generate-character-doll": make("A character's paper doll."),
  "generate-chronicle-image": make("A chronicle illustration."),
  "generate-chronicle-text": make("A chronicle."),
  "generate-complication": make("A complication."),
  "generate-cutout": make("A cut-out picture."),
  "generate-downtime": make("A downtime outcome."),
  "generate-encounter": make("An encounter."),
  "generate-entity-image": make("A picture for a record."),
  "generate-entity-text": make("Text for a record."),
  "generate-location": make("A location."),
  "generate-loot": make("A loot table."),
  "generate-music": make("A piece of music."),
  "generate-nook-part": make("A Book Nook part."),
  "generate-npc-voice": make("Lines for an NPC (the Voice Coach)."),
  "generate-npc": make("An NPC."),
  "generate-quest": make("A quest."),
  "generate-roll-table": make("A roll table."),
  "generate-trap": make("A trap."),
  "illuminate-picture": make("Paints over a picture."),
  "invent-recipe": make("A crafting recipe."),
  "note-reading": make("Reads a note aloud."),
  "paint-brush-tips": make("Paint brush tips."),
  "quest-designer-turn": make("The quest designer."),
  "refine-picture": make("Changes a picture."),
  "style-map": make("Restyles a map."),
  "suggest-canon": make("Suggests canon."),
  "suggest-connections": make("Suggests ties between records, with its reasons."),
  "table-voice": make("Speaks lines at the table."),
  "tile-pack-generator": make("Draws a tile pack."),

  // ── No campaign's choice applies ───────────────────────────────────────
  "poll-meshy-jobs": outside("Finishes a 3D job `forge-mini` started (which was gated); sends no campaign text."),
  "voice-studio": outside("The admin's voice casting; no campaign."),
  "list-provider-models": outside("Lists a provider's model names for the admin; sends no content."),
  "create-bug-report": outside("Reads a platform key for filing the report; calls no model."),
} as const satisfies Record<string, AiCall>;

export type AiCallName = keyof typeof AI_CALLS;
export type GatedCallName = {
  [K in AiCallName]: (typeof AI_CALLS)[K]["tier"] extends "outside" ? never : K;
}[AiCallName];

/** The stop a campaign behaves as. Unchosen (null) is Smart search only; anything unrecognised is No AI. */
export function effectiveAiLevel(stored: unknown): AiLevel {
  if (stored === null) return "search";
  return (AI_LEVELS as readonly unknown[]).includes(stored) ? (stored as AiLevel) : "none";
}

export function levelAllows(stored: unknown, tier: AiTier): boolean {
  const level = effectiveAiLevel(stored);
  return level === "everything" || level === tier;
}

/** Whether a campaign storing `stored` allows this function's call. */
export function allowsCall(stored: unknown, call: GatedCallName): boolean {
  return levelAllows(stored, AI_CALLS[call].tier);
}

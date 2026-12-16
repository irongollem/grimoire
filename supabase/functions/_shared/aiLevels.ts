// The AI slider's three stops and what each allows (#1449; context/compliance/ai-act.md §4). Its own module, apart from
// the call registry in `aiCalls.ts`, because the browser reads these at boot (the router, the campaign store) and the
// registry's table of every model call has no business in the boot bundle. Edge and browser code both read this, so
// it imports nothing.

/** The three stops, lowest first. Stored as `campaigns.ai_level`; null is "not chosen yet". */
export const AI_LEVELS = ["none", "search", "everything"] as const;
export type AiLevel = (typeof AI_LEVELS)[number];

/**
 * The least stop that allows a call: "search" finds, ranks, reads and checks text the DM wrote and writes nothing new
 * of its own (allowed at Smart search only and Everything); "everything" makes something: writes, paints, composes,
 * speaks or answers (allowed at Everything only). A making call may use retrieval inside itself.
 */
export type AiTier = "search" | "everything";

/** The stop a campaign behaves as. Unchosen (null) is Smart search only; anything unrecognised is No AI. */
export function effectiveAiLevel(stored: unknown): AiLevel {
  if (stored === null) return "search";
  return (AI_LEVELS as readonly unknown[]).includes(stored) ? (stored as AiLevel) : "none";
}

export function levelAllows(stored: unknown, tier: AiTier): boolean {
  const level = effectiveAiLevel(stored);
  return level === "everything" || level === tier;
}
